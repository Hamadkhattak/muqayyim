# Copied from AIServices/backend/app/services/llm/client.py (2026-12-04); keep in sync manually.
# Local changes: key-missing rule for the single "interview" profile; Module 8 named checks (marked below);
# Phase 6: failures go to the Admin Panel error log (code, provider status, check names only — report_failure).
"""
The one shared LLM client of the project (12). Features call:

    result = await get_llm_client().generate_text(feature, prompt_name, user_id=…, values={…})
    result = await get_llm_client().generate_json(feature, prompt_name, Schema, user_id=…, values={…})

`values` fill the prompt file's placeholders; untrusted data must be passed through
`prompts.data_block(...)` (minimised, delimited). The system instruction is always
prompts/system_base.txt.

Per call: enabled? → cache → per-user quota and global limits → provider (timeout LLM_TIMEOUT_S;
up to LLM_MAX_RETRIES retries with exponential backoff + jitter on 429 / 5xx only, honouring the
provider's retry delay) → for JSON: parse + validate with the pydantic schema, one corrective
retry, then LLMInvalidOutput → usage record → cache. Every failure is an LLMError with a safe
message; nothing else escapes. Logs: feature, a 12-character user hash, status, tokens, latency.

Rejected JSON answers are logged and recorded (usage reject_reason) by the NAMES of the failed checks only, never
their content: "not_json", a named check raised by the schema as a PydanticCustomError (NAMED_CHECKS), or "schema"
for any other shape problem. A schema can take a validation context (generate_json(validation_context=…)), e.g. the
modules an answer must cover. The corrective retry names the failed checks (names only).

Partial answers: with generate_json(salvage=LooseSchema), an answer that still fails the strict schema after the
corrective retry is parsed with the loose schema instead; the result has partial=True, the usage status is "partial"
(with reject_reason) and it is never cached — the feature validates the parts itself and keeps the valid ones.
count_user_quota=False (an automatic retry the user did not ask for) takes a global slot but not the user's quota.
use_cache=False (quiz question generation): no cache lookup and no cache write, so a retry always reaches the model
and gets a fresh answer. A cache hit never takes a limit slot or the user's quota (it is checked before acquire).
Key profiles (Module 7, key_profiles.py): each feature maps to a profile with its own key and provider instance; the
global limits are counted per profile and the usage record names the profile. A profile without a key raises
LLMKeyMissing (<PROFILE>_KEY_MISSING); it never falls back to the default key. The default profile is unchanged.
"""

import asyncio
import json
import logging
import random
import re
import time
from dataclasses import dataclass
from datetime import datetime, timezone
from typing import Any, Callable, List, Optional, Type

from pydantic import BaseModel, ValidationError

from app.config.database import get_database
from app.config.settings import settings
from app.services.llm import cache, limits, usage
from app.services.llm.errors import (
    LLMDisabled, LLMError, LLMInvalidOutput, LLMKeyMissing, LLMRateLimited, LLMTimeout, LLMUnavailable, ProviderError,
    ProviderTimeout,
)
from app.services.llm import key_profiles
from app.services.llm.key_profiles import DEFAULT
from app.services.llm.prompts import load
from app.services.llm.providers.base import LLMRequest, Provider

logger = logging.getLogger(__name__)
MAX_BACKOFF_S = 8.0
MAX_RETRY_WAIT_S = 20.0  # a provider asking to wait longer is reported as rate limited instead
NAMED_CHECKS = frozenset({"url_found", "hours_out_of_range", "module_set_mismatch",
                          # Module 7 (quizzes)
                          "too_long", "duplicate_subtopic", "correct_option_invalid", "options_not_distinct",
                          "subtopic_unknown", "slot_mismatch", "duplicate_stem",
                          "grade_ids_mismatch", "key_point_index_invalid",
                          # InterviewService additions (Module 8; not in AIServices)
                          "category_counts", "points_count", "duplicate_question", "points_not_from_expected",
                          "score_rules", "reveals_points", "followup_not_grounded", "plan_mismatch", "transition_reused",
                          "scaffold_reused", "followup_repeated", "reply_too_long", "strength_mentions_metrics",
                          "question_greeting"})
CHECK_HINTS = {  # what the corrective retry tells the model (no content of its answer)
    "not_json": "it was not valid JSON",
    "url_found": "it contained a web address or domain name (write channel and publisher names without .com, .org etc.)",
    "hours_out_of_range": "hours were outside the allowed range",
    "module_set_mismatch": "it did not cover exactly the modules in MODULES, once each, with the same skill text",
    "too_long": "a text was longer than its limit",
    "duplicate_subtopic": "it repeated a sub-topic",
    "correct_option_invalid": "a multiple-choice question did not have exactly one correct option (correct_index 0-3)",
    "options_not_distinct": "a multiple-choice question did not have 4 different options",
    "subtopic_unknown": "a question used a sub-topic that is not in SUBTOPICS",
    "slot_mismatch": "it did not answer exactly the slots in SLOTS, once each, with the same type, difficulty and sub-topic",
    "duplicate_stem": "two questions had the same question text",
    "grade_ids_mismatch": "it did not grade exactly the questions in QUESTIONS, once each, with the same question_id",
    "key_point_index_invalid": "a covered_key_points entry was not a valid key-point index, or was repeated",
    # InterviewService additions (Module 8; not in AIServices)
    "category_counts": "it did not have exactly the number of questions per category in PLAN",
    "points_count": "a question did not have 3 to 5 expectedPoints",
    "duplicate_question": "it repeated a question (within the set or from AVOID)",
    "points_not_from_expected": "coveredPoints / missedPoints must be items of EXPECTED_POINTS, each in only one list",
    "score_rules": "problemSolving must be a number only for problem_solving questions (else null), and confidence must be null for typed answers and a number for spoken ones",
    "reveals_points": "a follow-up or transition named or repeated an expected point; never say what a strong answer should contain",
    "followup_not_grounded": "a follow-up about the candidate's answer needs basedOn: an exact quote of 2 to 12 words copied from their answers",
    "plan_mismatch": "the plan did not have exactly the categories in ORDER, in that order, each with a different topic",
    "transition_reused": "the transition repeated one already used in this interview; write a different one",
    "followup_repeated": "the follow-up repeated one already asked on this question; probe something new the candidate has not addressed, or move on (followUp null)",
    "reply_too_long": "the reply to the candidate's question must be at most 2 sentences (then the question is asked again)",
    "strength_mentions_metrics": "a strength mentioned a score, metric or percentage; describe what the candidate said or did instead",
    "question_greeting": "question 1 greeted or welcomed the candidate; start directly with the question (the opening line comes from the software)",
    "scaffold_reused": "the scaffold question repeated one already used in this interview; ask a different, simpler question about this question's own topic",
    "schema": "it did not match the JSON Schema",
}


@dataclass
class LLMResult:
    text: str
    data: Any = None  # the validated schema instance for generate_json
    cached: bool = False
    partial: bool = False  # data is the salvage schema's instance (generate_json(salvage=…))
    reject_reason: Optional[List[str]] = None
    input_tokens: int = 0
    output_tokens: int = 0
    latency_ms: int = 0
    attempts: int = 0
    model: str = ""
    prompt_ref: str = ""


def _strip_fences(text: str) -> str:
    match = re.match(r"^\s*```(?:json)?\s*(.*?)\s*```\s*$", text, flags=re.S)
    return match.group(1) if match else text.strip()


def parse_json(text: str, schema: Type[BaseModel], context: Optional[dict] = None) -> BaseModel:
    """Raises ValueError (not JSON) or ValidationError (wrong shape)."""
    return schema.model_validate(json.loads(_strip_fences(text)), context=context)


def reject_reasons(exc: Exception) -> List[str]:
    """The names of the failed checks (never the content)."""
    if not isinstance(exc, ValidationError):
        return ["not_json"]
    return sorted({e["type"] if e["type"] in NAMED_CHECKS else "schema" for e in exc.errors()})


_PATH_PART = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,40}$")


def _safe_path(loc) -> str:
    """The error's field path: list positions and identifier-like field names only (an odd key the model invented is
    shown as "?"), so no answer text can reach the log."""
    return ".".join(str(p) if isinstance(p, int) or (isinstance(p, str) and _PATH_PART.match(p)) else "?" for p in loc)


def reject_locations(exc: Exception) -> List[str]:
    """Where each failed check was found, for the log. Named checks: "<check>@slot<n>" when the schema put the slot
    number in the error context, else "<check>@item<i>" (the position in the answer's list), else the bare name.
    Other schema errors: "schema:<pydantic error type>@<field path>" (e.g. schema:missing@questions.3.explanation).
    Never the error's input or message."""
    if not isinstance(exc, ValidationError):
        return ["not_json"]
    out = []
    for e in exc.errors():
        loc = e.get("loc", ())
        if e["type"] not in NAMED_CHECKS:
            path = _safe_path(loc)
            kind = e["type"] if _PATH_PART.match(str(e["type"])) else "?"
            out.append(f"schema:{kind}" + (f"@{path}" if path else ""))
            continue
        slot = (e.get("ctx") or {}).get("slot")
        index = next((p for p in loc if isinstance(p, int)), None)
        where = f"@slot{int(slot)}" if isinstance(slot, int) else (f"@item{index}" if index is not None else "")
        out.append(e["type"] + where)
    return sorted(set(out))


def build_provider(profile: str = DEFAULT) -> Optional[Provider]:
    """The configured provider for a key profile, or None when the LLM is off (disabled, or a real provider without
    that profile's key)."""
    if not settings.LLM_ENABLED:
        return None
    if settings.LLM_PROVIDER == "fake":
        from app.services.llm.providers.fake import FakeProvider

        return FakeProvider(model="fake-llm")
    key = key_profiles.api_key(profile)
    if settings.LLM_PROVIDER == "gemini" and key:
        from app.services.llm.providers.gemini import GeminiProvider

        return GeminiProvider(key, settings.LLM_MODEL, settings.LLM_BASE_URL)
    return None


def build_fallback() -> Optional[Provider]:
    """The LLM_FALLBACK_MODEL provider (same key), or None when not configured."""
    key = key_profiles.api_key(DEFAULT)
    if settings.LLM_ENABLED and settings.LLM_PROVIDER == "gemini" and key and settings.LLM_FALLBACK_MODEL:
        from app.services.llm.providers.gemini import GeminiProvider

        return GeminiProvider(key, settings.LLM_FALLBACK_MODEL, settings.LLM_BASE_URL)
    return None


# Module 8 Phase 6: LLM failures in the Admin Panel error log. Only the feature, prompt version, error code, the
# provider's HTTP status, attempts and the NAMES of failed checks — never the prompt, the answer or the user.
FAILURE_LEVEL = {"LLM_INVALID_OUTPUT": "warning", "LLM_RATE_LIMITED": "warning", "LLM_QUOTA_EXCEEDED": "warning",
                 "LLM_TIMEOUT": "warning", "LLM_UNAVAILABLE": "warning"}


def report_failure(feature: str, prompt_ref: str, exc: LLMError, state: dict) -> None:
    if exc.code == "LLM_DISABLED":
        return
    from app.services.error_logger import log_error

    parts = [f"feature={feature}", f"prompt={prompt_ref}", f"code={exc.code}"]
    if state.get("provider_status"):
        parts.append(f"providerStatus={state['provider_status']}")
    if state.get("attempts"):
        parts.append(f"attempts={state['attempts']}")
    if state.get("rejected"):
        parts.append("checks=" + ",".join(state["rejected"]))
    if state.get("fell_back"):
        parts.append("fallback=used")
    log_error(level=FAILURE_LEVEL.get(exc.code, "error"), module="llm", error_type=exc.code,
              message="LLM call failed: " + " ".join(parts), status_code=getattr(exc, "status", None),
              stack="")  # no stack: the failure is described by the fields above


class LLMClient:
    def __init__(self, provider: Optional[Provider] = None, db=None,
                 sleep: Callable[[float], Any] = asyncio.sleep, jitter: Callable[[], float] = random.random,
                 clock: Optional[Callable[[], datetime]] = None, providers: Optional[dict] = None,
                 fallback: Optional[Provider] = None):
        self.provider = provider  # the default profile's provider
        self.fallback = fallback  # Module 8: LLM_FALLBACK_MODEL, tried once when the primary is overloaded / times out
        self.providers = dict(providers or {})  # other key profiles: {profile: provider or None}
        self._db = db
        self._sleep = sleep
        self._jitter = jitter
        self._clock = clock or (lambda: datetime.now(timezone.utc))  # tests pin the minute / day

    @property
    def db(self):
        return self._db if self._db is not None else get_database()

    @property
    def enabled(self) -> bool:
        return self.provider is not None

    def status(self) -> dict:
        return {"enabled": self.enabled, "provider": getattr(self.provider, "name", settings.LLM_PROVIDER),
                "model": getattr(self.provider, "model", settings.LLM_MODEL),
                "configured": {"LLM_ENABLED": settings.LLM_ENABLED, "api_key_set": bool(key_profiles.api_key(DEFAULT))},
                "key_profiles": {p: {"key_variable": key_profiles.key_setting(p),
                                     "api_key_set": bool(key_profiles.api_key(p)),
                                     "enabled": self._provider_or_none(p) is not None}
                                 for p in key_profiles.profiles()}}

    def _provider_or_none(self, profile: str) -> Optional[Provider]:
        return self.provider if profile == DEFAULT else self.providers.get(profile)

    def provider_for(self, profile: str) -> Provider:
        """The provider of a key profile. No fallback between profiles: a non-default profile without a provider is
        LLMKeyMissing when the LLM is on (or its key is missing from the settings), else LLMDisabled."""
        provider = self._provider_or_none(profile)
        if provider is not None:
            return provider
        # InterviewService: the single "interview" profile IS the default one; a missing key is still
        # INTERVIEW_KEY_MISSING (never a fallback), the LLM switched off is LLM_DISABLED.
        if (profile != DEFAULT and self.provider is not None) or key_profiles.key_missing(profile):
            raise LLMKeyMissing(profile)
        raise LLMDisabled()

    # ── public API ────────────────────────────────────────────────────────────
    async def generate_text(self, feature: str, prompt_name: str, *, user_id: Optional[str],
                            values: Optional[dict] = None, max_output_tokens: Optional[int] = None,
                            temperature: float = 0.3) -> LLMResult:
        return await self._run(feature, prompt_name, user_id, values or {}, None, max_output_tokens, temperature)

    async def generate_json(self, feature: str, prompt_name: str, schema: Type[BaseModel], *, user_id: Optional[str],
                            values: Optional[dict] = None, max_output_tokens: Optional[int] = None,
                            temperature: float = 0.2, validation_context: Optional[dict] = None,
                            salvage: Optional[Type[BaseModel]] = None, count_user_quota: bool = True,
                            use_cache: bool = True) -> LLMResult:
        return await self._run(feature, prompt_name, user_id, values or {}, schema, max_output_tokens, temperature,
                               validation_context, salvage, count_user_quota, use_cache)

    # ── internals ─────────────────────────────────────────────────────────────
    async def _record(self, feature, user, prompt_ref, status, attempts=0, input_tokens=0, output_tokens=0, latency_ms=0,
                      reject_reason=None, provider_obj=None, profile=DEFAULT):
        provider_obj = provider_obj if provider_obj is not None else self._provider_or_none(profile)
        provider = getattr(provider_obj, "name", settings.LLM_PROVIDER)
        model = getattr(provider_obj, "model", settings.LLM_MODEL)
        try:
            await usage.record(self.db, feature=feature, user=user, provider=provider, model=model, prompt_ref=prompt_ref,
                               status=status, attempts=attempts, input_tokens=input_tokens, output_tokens=output_tokens,
                               latency_ms=latency_ms, reject_reason=reject_reason, key_profile=profile)
        except Exception:  # noqa: BLE001 — usage bookkeeping never breaks a feature
            logger.warning("llm usage record failed feature=%s", feature)
        logger.info("llm feature=%s profile=%s user=%s status=%s attempts=%d in=%d out=%d ms=%d", feature, profile,
                    user[:12], status, attempts, input_tokens, output_tokens, latency_ms)

    def _backoff(self, attempt: int, retry_after: Optional[float]) -> float:
        base = min(MAX_BACKOFF_S, 2.0 ** attempt) + self._jitter() * 0.5
        return max(base, retry_after or 0.0)

    async def _call(self, request: LLMRequest, feature: str, user: str, prompt_ref: str, state: dict):
        """One provider call with retries (429 / 5xx only). Every attempt takes a global request slot (of the
        profile in `state`)."""
        try:
            return await self._call_provider(state["provider"], request, state)
        except (LLMTimeout, LLMUnavailable):
            if self.fallback is None or state.get("fell_back"):
                raise
            state["fell_back"] = True  # the fallback model, once, within the same time budget
            state["provider"] = self.fallback
            taken = await limits.acquire(self.db, None, self._estimate(request), self._clock(), profile=state["profile"])
            state["taken"].append(taken)
            state["attempts"] += 1
            logger.warning("llm fallback model feature=%s model=%s", feature, getattr(self.fallback, "model", "?"))
            try:
                return await self.fallback.generate(request, settings.LLM_TIMEOUT_S)
            except ProviderTimeout:
                raise LLMTimeout()
            except ProviderError as exc:
                state["provider_status"] = exc.status
                if exc.status == 429:
                    raise LLMRateLimited(retry_after=int(exc.retry_after or 60))
                raise LLMUnavailable()

    async def _call_provider(self, provider, request: LLMRequest, state: dict):
        profile = state["profile"]
        for attempt in range(settings.LLM_MAX_RETRIES + 1):
            if state["attempts"] > 0:  # the first slot was taken with the user's quota
                taken = await limits.acquire(self.db, None, self._estimate(request), self._clock(), profile=profile)
                state["taken"].append(taken)
            state["attempts"] += 1
            try:
                return await provider.generate(request, settings.LLM_TIMEOUT_S)
            except ProviderTimeout:
                raise LLMTimeout()
            except ProviderError as exc:
                state["provider_status"] = exc.status
                last = attempt == settings.LLM_MAX_RETRIES
                if not exc.retryable or last:
                    if exc.status == 429:
                        raise LLMRateLimited(retry_after=int(exc.retry_after or 60))
                    raise LLMUnavailable()
                wait = self._backoff(attempt, exc.retry_after)
                if wait > MAX_RETRY_WAIT_S:
                    raise LLMRateLimited(retry_after=int(wait))
                await self._sleep(wait)

    @staticmethod
    def _estimate(request: LLMRequest) -> int:
        return (len(request.system) + len(request.prompt)) // 4 + request.max_output_tokens

    async def _run(self, feature, prompt_name, user_id, values, schema, max_output_tokens, temperature,
                   context=None, salvage=None, count_user_quota=True, use_cache=True) -> LLMResult:
        template = load(prompt_name)
        user = cache.user_ref(user_id)
        profile = key_profiles.profile_for(feature)
        try:
            provider = self.provider_for(profile)
        except LLMKeyMissing:
            logger.error("llm key missing feature=%s profile=%s variable=%s", feature, profile,
                         key_profiles.key_setting(profile))  # the variable NAME only
            report_failure(feature, template.ref, LLMKeyMissing(profile), {})
            await self._record(feature, user, template.ref, "key_missing", profile=profile)
            raise
        except LLMDisabled:
            await self._record(feature, user, template.ref, "disabled", profile=profile)
            raise
        system = load("system_base").template
        prompt = template.render(**values)
        if schema is not None:
            prompt += ("\nReturn only one JSON object that matches this JSON Schema (no prose, no code fences):\n"
                       + json.dumps(schema.model_json_schema(), ensure_ascii=False))
        model = getattr(provider, "model", "")
        key = cache.cache_key(user, feature, template.ref, model, system, prompt, "json" if schema else "text")
        hit = await cache.get(self.db, key) if use_cache else None
        if hit is not None:
            data = parse_json(hit, schema, context) if schema is not None else None
            await self._record(feature, user, template.ref, "cached", provider_obj=provider, profile=profile)
            return LLMResult(text=hit, data=data, cached=True, model=model, prompt_ref=template.ref)

        request = LLMRequest(system=system, prompt=prompt, json_output=schema is not None, temperature=temperature,
                             max_output_tokens=max_output_tokens or settings.LLM_MAX_OUTPUT_TOKENS)
        state = {"attempts": 0, "taken": [], "rejected": [], "provider": provider, "profile": profile}
        partial = False

        def rejected(exc: Exception) -> None:
            names = reject_reasons(exc)
            state["rejected"] = sorted(set(state["rejected"]) | set(names))
            logger.warning("llm output rejected feature=%s user=%s attempt=%d checks=%s where=%s", feature, user[:12],
                           state["attempts"], ",".join(names), ",".join(reject_locations(exc)))
        started = time.perf_counter()
        tokens_in = tokens_out = 0
        try:
            first = await limits.acquire(self.db, user if count_user_quota else None, self._estimate(request), self._clock(),
                                         profile=profile)
            state["taken"].append(first)
            response = await self._call(request, feature, user, template.ref, state)
            tokens_in, tokens_out = response.input_tokens, response.output_tokens
            text, data = response.text, None
            if schema is not None:
                try:
                    data = parse_json(text, schema, context)
                except (ValueError, ValidationError) as exc:
                    rejected(exc)
                    problem = "; ".join(CHECK_HINTS[n] for n in reject_reasons(exc))
                    retry = LLMRequest(system=system, json_output=True, temperature=temperature,
                                       max_output_tokens=request.max_output_tokens,
                                       prompt=prompt + f"\n\nYour previous answer was rejected: {problem}. "
                                                       "Return only the corrected JSON object.")
                    first_text = text
                    response = await self._call(retry, feature, user, template.ref, state)
                    tokens_in += response.input_tokens
                    tokens_out += response.output_tokens
                    text = response.text
                    try:
                        data = parse_json(text, schema, context)
                    except (ValueError, ValidationError) as again:
                        rejected(again)
                        data = self._salvage(salvage, (text, first_text), context)
                        if data is None:
                            raise LLMInvalidOutput()
                        partial = True
        except LLMError as exc:
            status = {"LLM_RATE_LIMITED": "rate_limited", "LLM_QUOTA_EXCEEDED": "quota_exceeded", "LLM_TIMEOUT": "timeout",
                      "LLM_INVALID_OUTPUT": "invalid_output"}.get(exc.code, "unavailable")
            await self._record(feature, user, template.ref, status, state["attempts"], tokens_in, tokens_out,
                               round((time.perf_counter() - started) * 1000), state["rejected"] or None,
                               provider_obj=state.get("provider", provider), profile=profile)
            report_failure(feature, template.ref, exc, state)
            raise
        latency = round((time.perf_counter() - started) * 1000)
        if state["taken"]:
            await limits.adjust_tokens(self.db, state["taken"][0], tokens_in + tokens_out)
        if not partial and use_cache:  # a partial answer is never cached (a cache hit is parsed with the strict schema)
            await cache.put(self.db, key, user, feature, text)
        await self._record(feature, user, template.ref, "partial" if partial else "ok", state["attempts"], tokens_in,
                           tokens_out, latency, state["rejected"] or None, provider_obj=state.get("provider", provider), profile=profile)
        return LLMResult(text=text, data=data, input_tokens=tokens_in, output_tokens=tokens_out, latency_ms=latency,
                         attempts=state["attempts"], model=response.model or model, prompt_ref=template.ref,
                         partial=partial, reject_reason=state["rejected"] or None)

    @staticmethod
    def _salvage(schema, texts, context):
        """The first of the answers (latest first) that parses with the loose salvage schema, or None."""
        if schema is None:
            return None
        for text in texts:
            try:
                return parse_json(text, schema, context)
            except (ValueError, ValidationError):
                continue
        return None


_client: Optional[LLMClient] = None


def get_llm_client() -> LLMClient:
    global _client
    if _client is None:
        _client = LLMClient(build_provider(), providers={p: build_provider(p) for p in key_profiles.profiles()
                                                          if p != DEFAULT}, fallback=build_fallback())
    return _client


def use_llm_client(client: Optional[LLMClient]) -> None:
    """Tests (and the service at startup) set the client; None rebuilds it from settings next time."""
    global _client
    _client = client


async def ensure_llm_indexes(db) -> None:
    await limits.ensure_limit_indexes(db)
    await cache.ensure_cache_indexes(db)
    await usage.ensure_usage_indexes(db)


async def delete_user_data(user_id: str, db=None) -> dict:
    """Consent withdrawn or account deleted: remove the user's cached LLM outputs. (Usage records
    hold no content and only a hash; quota counters are kept so a withdrawal cannot reset the quota.)"""
    db = db if db is not None else get_database()
    return {"cache_entries_deleted": await cache.delete_user(db, cache.user_ref(user_id))}
