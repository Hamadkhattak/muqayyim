"""Module 8: the mock interview backend with FakeProvider and interview_db_test.

Question generation (7 questions in interview order, validation, corrective retry, 503 not counted, avoid list per
role), the conversation (turns, adaptive follow-ups with per-category limits enforced in code, a follow-up naming an
expected point is rejected and retried, the combined evaluation replaces the earlier one, skipping a follow-up keeps
the latest evaluation, next-step responses), the evaluation schema, scoring formulas, the text and speech (video)
flows, limits (one in progress, 3 per day, failed generation not counted), lazy expiry, timing and grace, ownership,
expectedPoints and scores never in a public response before completion, evaluation failure → evalStatus failed → 409
on complete → retry, delete, internal routes, logs without answer text."""

import asyncio
import json
import logging
import re
import time
from datetime import datetime, timedelta, timezone

import httpx
from bson import ObjectId
import pytest
from pydantic import ValidationError

from app.config import interview as cfg
from app.config.settings import settings
from app.main import app
from app.services import admin_settings, core_client
from app.services.admin_settings import _fetch as REAL_FETCH  # before the autouse fixture replaces it
from app.services.llm.limits import user_daily_quota as REAL_USER_DAILY_QUOTA  # before fixtures replace it
from app.services.interview import schemas, scoring, sessions
from app.services.interview.schemas import AnswerEvaluation, TurnEvaluation
from app.services.interview import generation
from app.services.llm import client as llm_client
from app.services.llm import errors as llm_errors
from app.services.llm import prompts
from app.services.llm.client import LLMClient, reject_reasons
from app.services.llm.errors import ProviderError
from app.services.llm.providers.fake import FakeProvider
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture
from tests.test_skeleton import GOOD, USER, token

OTHER = "64b000000000000000000002"
WEB, CLOUD, NOT_SELECTED = "curated:web-developer", "curated:cloud-engineer", "curated:data-engineer"
ROLES = {WEB: {"roleId": WEB, "title": "Web Developer", "requirements": ["JavaScript", "React", "SQL"]},
         CLOUD: {"roleId": CLOUD, "title": "Cloud Engineer", "requirements": ["AWS", "Terraform"]}}
SECRET_ANSWER = "My secret answer mentions caching layers and indexes in detail"
_n = iter(range(1, 10_000))


def data_section(prompt: str, name: str):
    return json.loads(re.search(rf"<<<DATA {name}>>>\n(.*?)\n<<<END DATA {name}>>>", prompt, re.S).group(1))


def points(n):
    return [f"Point A{n}", f"Point B{n}", f"Point C{n}", f"Point D{n}"]


def a_question(n=None, text=None):
    n = n if n is not None else next(_n)
    return {"text": text or f"Question {n}: imagine how you would handle this situation in the role?", "expectedPoints": points(n)}


def plan_answer(request, repeat=None, drop_slot=False):
    """interview_questions: the plan (one slot per ORDER entry) and question 1."""
    order = data_section(request.prompt, "order")
    n = next(_n)
    plan = [{"category": c, "topic": f"Topic {i + 1} of plan {n}"} for i, c in enumerate(order)]
    return json.dumps({"plan": plan[:-1] if drop_slot else plan, "question": a_question(n, repeat)})


questions_answer = plan_answer


def answers_in(prompt):
    """The candidate's answers in an evaluation prompt (main: "answer"; combined: answer_1, answer_2, …)."""
    if "<<<DATA answer>>>" in prompt:
        return [data_section(prompt, "answer")["text"]]
    return [data_section(prompt, f"answer_{i}")["text"] for i in range(1, 12) if f"<<<DATA answer_{i}>>>" in prompt]


def quote_of(request):
    """An exact quote (the first three words) of the candidate's latest answer — the follow-up's basedOn."""
    return " ".join(answers_in(request.prompt)[-1].split()[:3])


def grounded(request):
    quote = quote_of(request)
    # each probe is new (a repeated follow-up on the same question is rejected)
    return f"You mentioned “{quote}” — how exactly would that hold up in situation {next(_n)}?", quote


def eval_answer(request, covered=2, tech=90, clarity=80, conf=70, follow=None, based_on=None, transition="auto",
                answer_type=None, note=None, next_question="auto", containsAnswer=False):
    q = data_section(request.prompt, "question")
    expected = data_section(request.prompt, "expected_points")
    typed = "The answers were typed" in request.prompt
    slot = data_section(request.prompt, "next_slot")
    if next_question == "auto":
        next_question = a_question() if slot else None
    if transition == "auto":  # transitions are never reused within an interview
        transition = f"Thanks — noted, part {next(_n)}."
    return json.dumps({"answerType": answer_type or ("partial" if follow else "good"),
                       "technicalAccuracy": tech, "problemSolving": 85 if q["category"] == "problem_solving" else None,
                       "clarity": clarity, "confidence": None if typed else conf,
                       "coveredPoints": expected[:covered], "missedPoints": expected[covered:],
                       "feedback": "Good structure; add an example.", "followUp": follow, "basedOn": based_on,
                       "containsAnswer": containsAnswer,
                       "transition": transition, "note": note, "nextQuestion": next_question})


def probing(**over):
    """An evaluation that always asks a grounded follow-up (with its basedOn quote)."""
    def respond(request):
        follow, quote = grounded(request)
        return eval_answer(request, follow=follow, based_on=quote, **over)
    return respond


def typed(answer_type, follow=None, **over):
    """An evaluation of the given answerType (e.g. clarify_request with the rephrased question)."""
    return lambda request: eval_answer(request, answer_type=answer_type, follow=follow, **over)


def is_probe(text):
    return text.startswith("You mentioned ")


def next_answer(_request, text=None):
    """interview_next_question."""
    return json.dumps(a_question(text=text))


def report_answer(_request):
    return json.dumps({"summary": "A solid interview overall.", "strengths": ["Clear", "Structured", "Relevant"],
                       "improvements": ["Add examples", "Be concise", "Cover trade-offs"]})


def smart(request):
    """One responder for every interview prompt."""
    if "<<<DATA expected_points>>>" in request.prompt:
        return eval_answer(request)
    if "<<<DATA order>>>" in request.prompt:
        return plan_answer(request)
    if "<<<DATA previous>>>" in request.prompt:
        return next_answer(request)
    return report_answer(request)


class Clock:
    def __init__(self):
        self.t = datetime(2026, 12, 4, 6, 0, tzinfo=timezone.utc)  # 11:00 in Karachi

    def __call__(self):
        return self.t

    def advance(self, seconds):
        self.t += timedelta(seconds=seconds)


def set_user_quota(monkeypatch, value):
    """The per-user daily AI quota for a test (normally interviews per day × 92: limits.user_daily_quota)."""
    from app.services.llm import limits

    async def quota():
        return value
    monkeypatch.setattr(limits, "user_daily_quota", quota)


@pytest.fixture
async def env(real_db, monkeypatch):  # noqa: F811
    for name, value in {"LLM_RPM": 1000, "LLM_TPM": 10_000_000, "LLM_RPD": 10_000}.items():
        monkeypatch.setattr(settings, name, value)
    set_user_quota(monkeypatch, 1000)
    await llm_client.ensure_llm_indexes(real_db)
    await sessions.ensure_indexes(real_db)
    clock = Clock()
    monkeypatch.setattr(sessions, "now", clock)
    fake = FakeProvider()
    llm_client.use_llm_client(LLMClient(fake, db=real_db, clock=clock))
    states = {USER: dict(GOOD), OTHER: dict(GOOD)}

    async def auth_state(user_id):
        return dict(states.get(user_id, {"exists": False}))
    monkeypatch.setattr(core_client, "get_auth_state", auth_state)
    role_calls = []

    async def interview_roles(user_id, role_id=None):  # Core: the user's selected careers still in their matches
        role_calls.append((user_id, role_id))
        if Env.core_down:
            raise core_client.CoreUnavailable("HTTP 503", code="EMBEDDINGS_PENDING")
        return [dict(r) for k, r in ROLES.items() if role_id in (None, k)]
    monkeypatch.setattr(core_client, "get_interview_roles", interview_roles)

    class Env:
        db, provider, now = real_db, fake, clock
        core_down = False
        roles_called = role_calls

        @staticmethod
        async def call(method, path, user=USER, body=None, headers=None):
            hdrs = {"Authorization": f"Bearer {token(user)}", **(headers or {})}
            async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
                return await c.request(method, path, json=body, headers=hdrs)
    return Env


async def new_interview(env, mode="text", user=USER, role=WEB):
    env.provider.push(smart)
    res = await env.call("POST", "/api/interview/sessions", user, {"roleId": role, "mode": mode})  # no difficulty (removed)
    assert res.status_code == 201, res.text
    return res.json()["data"]


async def answer(env, sid, idx, text=SECRET_ANSWER * 2, source="text", user=USER, turn=0, **extra):
    return await env.call("POST", f"/api/interview/sessions/{sid}/questions/{idx}/turns/{turn}/answer", user,
                          {"text": text, "source": source, **extra})


async def start(env, sid, idx, user=USER, turn=0):
    return await env.call("POST", f"/api/interview/sessions/{sid}/questions/{idx}/turns/{turn}/start", user)


# ── generation: the plan and question 1 ───────────────────────────────────────
async def test_the_plan_has_seven_slots_and_only_question_1_is_written(env):
    data = await new_interview(env)
    assert [q["category"] for q in data["questions"]] == cfg.STRUCTURE == [
        "behavioural", "technical", "technical", "technical", "problem_solving", "problem_solving", "behavioural"]
    assert data["questions"][0]["text"] and data["questions"][0]["turns"][0]["kind"] == "main"
    assert all(q["text"] is None and q["turns"] == [] for q in data["questions"][1:])  # written later, adaptively
    assert data["current"] == {"qIdx": 0, "turn": 0} and data["config"] == {"blockPaste": True, "cameraPresence": True}
    public = json.dumps(data)
    assert "expectedPoints" not in public and "Point A" not in public and "Topic 1" not in public and '"plan"' not in public
    assert "maxFollowUps" not in public and "FOLLOWUP_SAFETY_CAP" not in public  # no visible follow-up count
    stored = await env.db.interview_sessions.find_one({})
    assert [s["category"] for s in stored["plan"]] == cfg.STRUCTURE and len({s["topic"] for s in stored["plan"]}) == 7
    req = env.provider.requests[0]
    assert data_section(req.prompt, "order") == cfg.STRUCTURE and len(env.provider.requests) == 1
    assert stored["promptRefs"]["questions"] == "interview_questions@v8"


# ── one standard level: no difficulty choice ─────────────────────────────────────────────────────────────
async def test_create_without_difficulty_one_standard_level_and_no_difficulty_in_any_prompt(env):
    data = await new_interview(env)  # the request carries no difficulty
    assert "difficulty" not in data
    stored = await env.db.interview_sessions.find_one({})
    assert "difficulty" not in stored
    plan_prompt = env.provider.requests[0].prompt
    assert "job-ready candidate for this career" in plan_prompt and "<<<DATA interview>>>" not in plan_prompt
    assert "difficulty" not in plan_prompt.lower() and '"easy"' not in plan_prompt
    await start(env, data["id"], 0)
    env.provider.push(smart)
    assert (await answer(env, data["id"], 0)).status_code == 200
    for req in env.provider.requests[1:]:
        assert "difficulty" not in req.prompt.lower() and "<<<DATA interview>>>" not in req.prompt
    roles = (await env.call("GET", "/api/interview/roles")).json()["data"]
    assert "difficulties" not in roles


async def test_an_old_client_sending_difficulty_still_works_and_it_is_ignored(env):
    for value in ("hard", "anything"):
        env.provider.push(smart)
        res = await env.call("POST", "/api/interview/sessions", body={"roleId": WEB, "difficulty": value, "mode": "text"})
        assert res.status_code == 201, res.text
        assert "difficulty" not in res.json()["data"]
        stored = await env.db.interview_sessions.find_one({"_id": ObjectId(res.json()["data"]["id"])})
        assert "difficulty" not in stored and "difficulty" not in env.provider.requests[-1].prompt.lower()
        await env.call("POST", f"/api/interview/sessions/{res.json()['data']['id']}/abandon")
    unknown = await env.call("POST", "/api/interview/sessions", body={"roleId": WEB, "mode": "text", "level": "x"})
    assert unknown.status_code == 422  # other unknown fields are still refused


async def test_old_sessions_with_a_stored_difficulty_still_load_and_continue(env):
    done = await env.db.interview_sessions.insert_one({**_done(USER, WEB, "Web Developer", 70, 1), "createdAt": env.now(),
                                                       "plan": [], "questions": []})  # a completed pre-change session
    data = await new_interview(env)
    await env.db.interview_sessions.update_one({"_id": ObjectId(data["id"])}, {"$set": {"difficulty": "hard"}})  # pre-change
    listed = (await env.call("GET", "/api/interview/sessions")).json()["data"]
    assert len(listed) == 2 and all("difficulty" not in s for s in listed)
    old = await env.call("GET", f"/api/interview/sessions/{done.inserted_id}")
    assert old.status_code == 200 and "difficulty" not in old.json()["data"]
    await start(env, data["id"], 0)
    env.provider.push(smart)
    assert (await answer(env, data["id"], 0)).status_code == 200  # an in-progress old session continues
    assert "difficulty" not in env.provider.requests[-1].prompt.lower()
    kept = await env.db.interview_sessions.find_one({"_id": done.inserted_id})
    assert kept["difficulty"] == "medium"  # stored value untouched


async def test_an_invalid_plan_gets_one_retry_then_503_not_counted(env):
    env.provider.push(lambda r: plan_answer(r, drop_slot=True), smart)
    res = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
    assert res.status_code == 201
    assert "exactly the categories in ORDER" in env.provider.requests[1].prompt
    await env.call("POST", f"/api/interview/sessions/{res.json()['data']['id']}/abandon")
    env.provider.push(lambda r: plan_answer(r, drop_slot=True), lambda r: plan_answer(r, drop_slot=True))
    bad = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
    assert (bad.status_code, bad.json()["code"]) == (503, "INTERVIEW_GENERATION_FAILED")
    assert await env.db.interview_sessions.count_documents({}) == 1  # not created → not counted


async def test_the_avoid_list_holds_earlier_questions_of_the_role(env):
    first = await new_interview(env)
    await env.call("POST", f"/api/interview/sessions/{first['id']}/abandon")
    old = first["questions"][0]["text"]
    env.provider.push(lambda r: plan_answer(r, repeat=old), smart)
    res = await env.call("POST", "/api/interview/sessions", body={"roleId": WEB, "mode": "text"})
    assert res.status_code == 201
    req = env.provider.requests[-2]
    assert old in data_section(req.prompt, "avoid") and "repeated a question" in env.provider.requests[-1].prompt


# ── roles (selected careers) ─────────────────────────────────────────────────
async def test_roles_lists_the_selected_careers_from_core(env, monkeypatch):
    res = await env.call("GET", "/api/interview/roles")
    assert res.status_code == 200
    data = res.json()["data"]
    assert [r["roleId"] for r in data["roles"]] == [WEB, CLOUD] and data["roles"][0]["requirements"] == ["JavaScript", "React", "SQL"]
    assert data["questionCount"] == 7 and "maxFollowUps" not in data and data["limitsEnabled"] is settings.INTERVIEW_LIMITS_ENABLED
    assert data["followUpTimeLimitSec"] == 90 and data["config"] == {"blockPaste": True, "cameraPresence": True}
    monkeypatch.setattr(settings, "INTERVIEW_BLOCK_PASTE", False)
    assert (await env.call("GET", "/api/interview/roles")).json()["data"]["config"] == {"blockPaste": False, "cameraPresence": True}
    env.core_down = True
    down = await env.call("GET", "/api/interview/roles")
    assert (down.status_code, down.json()["code"]) == (503, "EMBEDDINGS_PENDING")


async def test_a_career_that_is_not_selected_is_refused_before_any_ai_call(env):
    res = await env.call("POST", "/api/interview/sessions", body={"roleId": NOT_SELECTED, "mode": "text"})
    assert (res.status_code, res.json()["code"]) == (403, "ROLE_NOT_SELECTED")
    bad = await env.call("POST", "/api/interview/sessions", body={"roleId": "Web Development", "mode": "text"})
    assert bad.status_code == 422  # not a profession id
    assert env.provider.requests == [] and await env.db.interview_sessions.count_documents({}) == 0


async def test_questions_are_for_the_role_and_avoid_is_per_role(env):
    web = await new_interview(env, role=WEB)
    assert (web["roleId"], web["roleTitle"]) == (WEB, "Web Developer")
    assert data_section(env.provider.requests[0].prompt, "role") == {"title": "Web Developer", "skills": ["JavaScript", "React", "SQL"]}
    await env.call("POST", f"/api/interview/sessions/{web['id']}/abandon")
    env.now.advance(60)
    await new_interview(env, role=CLOUD)
    assert data_section(env.provider.requests[-1].prompt, "avoid") == []
    listed = (await env.call("GET", "/api/interview/sessions")).json()["data"]
    assert [s["roleTitle"] for s in listed] == ["Cloud Engineer", "Web Developer"]


# ── limits flag ───────────────────────────────────────────────────────────────
async def test_with_limits_off_there_is_no_daily_limit_and_no_user_quota(env, monkeypatch):
    monkeypatch.setattr(settings, "INTERVIEW_LIMITS_ENABLED", False)
    first = await new_interview(env)
    busy = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
    assert (busy.status_code, busy.json()["code"]) == (409, "INTERVIEW_IN_PROGRESS")  # one in progress: always
    await env.call("POST", f"/api/interview/sessions/{first['id']}/abandon")
    for _ in range(4):  # more than MAX_INTERVIEWS_PER_DAY
        s = await new_interview(env, role=CLOUD)
        await env.call("POST", f"/api/interview/sessions/{s['id']}/abandon")
    ids = [d["_id"] async for d in env.db.llm_limits.find({}, {"_id": 1})]
    assert not any(str(i).startswith("user:") for i in ids)  # the per-user daily quota is not counted
    assert not any(":rpd:" in str(i) or str(i).startswith("rpd:") for i in ids)  # nor the local per-key daily counter
    assert any("rpm:" in str(i) for i in ids)  # the per-minute limiter is


async def test_with_limits_on_the_daily_limit_and_user_quota_apply(env, monkeypatch):
    monkeypatch.setattr(settings, "INTERVIEW_LIMITS_ENABLED", True)
    for _ in range(3):
        s = await new_interview(env, role=CLOUD)
        await env.call("POST", f"/api/interview/sessions/{s['id']}/abandon")
    limited = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
    assert (limited.status_code, limited.json()["code"]) == (429, "INTERVIEW_DAILY_LIMIT")
    ids = [str(d["_id"]) async for d in env.db.llm_limits.find({}, {"_id": 1})]
    assert any(i.startswith("user:") for i in ids)
    assert any("rpd:" in i for i in ids)  # the local per-key daily counter
    env.now.advance(14 * 3600)  # past midnight in Karachi
    assert (await new_interview(env, role=CLOUD))["status"] == "in_progress"



def test_limits_are_on_by_default_and_the_user_quota_is_3_times_the_worst_case_interview():
    from pathlib import Path as _Path
    from app.config import settings as settings_module
    assert cfg.MAX_INTERVIEWS_PER_DAY == 3 and cfg.TIMEZONE_OFFSET_HOURS == 5  # Asia/Karachi day
    assert cfg.worst_case_llm_calls() == 1 + 7 * (1 + 5 + 2 + 1 + 1 + 2) + 6 + 1 == 92
    assert settings_module.DEFAULT_USER_DAILY_QUOTA == 3 * 92 == 276
    source = _Path(settings_module.__file__).read_text(encoding="utf8")
    assert 'os.getenv("INTERVIEW_LIMITS_ENABLED", "true")' in source  # the code default (a local .env may override)
    assert "INTERVIEW_USER_DAILY_QUOTA" not in settings_module.Settings.model_fields  # follows the setting (batch 3)
    example = (_Path(settings_module.__file__).parents[2] / ".env.example").read_text(encoding="utf8")
    lines = example.splitlines()
    assert "INTERVIEW_LIMITS_ENABLED=true" in lines and not any(l.startswith("INTERVIEW_USER_DAILY_QUOTA") for l in lines)
    assert "AI_LIMITS_ENABLED=true" in lines
    assert 'os.getenv("AI_LIMITS_ENABLED", "true")' in source


def test_ai_limits_enabled_false_is_an_alias_and_logs_one_warning(monkeypatch, caplog):
    """AI_LIMITS_ENABLED=false (the AIServices variable) turns the interview limits off too; either one false wins."""
    from app import main
    from app.config import settings as settings_module
    cases = [({"INTERVIEW_LIMITS_ENABLED": "true", "AI_LIMITS_ENABLED": "true"}, True),
             ({"INTERVIEW_LIMITS_ENABLED": "true", "AI_LIMITS_ENABLED": "false"}, False),
             ({"INTERVIEW_LIMITS_ENABLED": "false", "AI_LIMITS_ENABLED": "true"}, False),
             ({"INTERVIEW_LIMITS_ENABLED": "false", "AI_LIMITS_ENABLED": "false"}, False)]
    for env_values, expected in cases:
        for name, value in env_values.items():
            monkeypatch.setenv(name, value)
        assert settings_module.Settings().INTERVIEW_LIMITS_ENABLED is expected, env_values
    caplog.set_level(logging.WARNING)
    monkeypatch.setattr(main.settings, "INTERVIEW_LIMITS_ENABLED", True)
    assert main.warn_if_ai_limits_disabled() is False and "AI limits disabled" not in caplog.text
    monkeypatch.setattr(main.settings, "INTERVIEW_LIMITS_ENABLED", False)
    assert main.warn_if_ai_limits_disabled() is True
    assert caplog.text.count("AI limits disabled — development only") == 1

# ── datetimes / remaining time ────────────────────────────────────────────────
async def test_api_datetimes_are_timezone_aware_and_remaining_sec_is_computed_on_the_server(env):
    s = await new_interview(env)
    sid = s["id"]
    assert s["createdAt"].endswith("+00:00") and s["serverTime"].endswith("+00:00")
    started = (await start(env, sid, 0)).json()["data"]
    assert started["turn"]["startedAt"].endswith("+00:00") and started["turn"]["remainingSec"] == 120
    env.now.advance(30.4)
    view = (await env.call("GET", f"/api/interview/sessions/{sid}")).json()["data"]
    assert view["questions"][0]["turns"][0]["remainingSec"] == 90
    assert datetime.fromisoformat(view["questions"][0]["turns"][0]["startedAt"]) == datetime(2026, 12, 4, 6, 0, tzinfo=timezone.utc)
    stored = await env.db.interview_sessions.find_one({})
    assert stored["questions"][0]["turns"][0]["startedAt"].tzinfo is not None
    env.now.advance(500)
    later = (await env.call("GET", f"/api/interview/sessions/{sid}")).json()["data"]
    assert later["questions"][0]["turns"][0]["remainingSec"] == 0
    env.provider.push(smart)
    await answer(env, sid, 0)
    turn = (await env.call("GET", f"/api/interview/sessions/{sid}")).json()["data"]["questions"][0]["turns"][0]
    assert turn["remainingSec"] is None and turn["answer"]["timeExceeded"] is True


# ── the remaining code checks (unit) ──────────────────────────────────────────
EXPECTED = ["Uses an index", "Explains caching", "Mentions trade-offs"]


def check(body, category="technical", source="text", schema=AnswerEvaluation, **ctx):
    try:
        schema.model_validate(body, context={"category": category, "source": source, "expected": EXPECTED, **ctx})
        return []
    except ValidationError as exc:
        return reject_reasons(exc)


def ev(**over):
    body = {"technicalAccuracy": 80, "problemSolving": None, "clarity": 70, "confidence": None,
            "coveredPoints": ["uses an index"], "missedPoints": ["Explains caching", "Mentions trade-offs"], "feedback": "Fine."}
    body.update(over)
    return body


def test_evaluation_schema_rules():
    assert check(ev()) == []
    assert check(ev(coveredPoints=["Something else"])) == ["points_not_from_expected"]
    assert check(ev(missedPoints=["Uses an index"])) == ["points_not_from_expected"]
    assert check(ev(problemSolving=50)) == ["score_rules"]
    assert check(ev(problemSolving=50), category="problem_solving") == []
    assert check(ev(confidence=60)) == ["score_rules"]
    assert check(ev(feedback="See https://example.com")) == ["url_found"]
    assert check(ev(feedback="x" * 601)) == ["too_long"]


@pytest.mark.parametrize("text, letters", [(".......", False), (",", False), (";.;.;.", False), ("?? !! 123 ...", False),
                                           ("yes", True), ("I used fs", True), ("ggjhgjhgukgjhg", True), ("é", True)])
def test_only_input_without_letters_is_treated_as_empty(text, letters):
    assert schemas.has_letters(text) is letters


def test_based_on_quotes_are_verified_case_and_whitespace_insensitively():
    answers = "In my booking project I added Redis   caching in front of the Search endpoint"
    assert schemas.quote_found("redis caching", answers)
    assert schemas.quote_found("Added Redis Caching in front of the search endpoint", answers)
    assert not schemas.quote_found("Redis", answers)  # at least 2 words
    assert not schemas.quote_found("a b c d e f g h i j k l m", answers)  # at most 12 words
    assert not schemas.quote_found("Memcached caching", answers)  # not what they said
    assert not schemas.quote_found(None, answers)


QCTX = {"answers_text": "In my booking project I added Redis caching in front of the search endpoint"}


def test_interviewer_line_guarantees():
    def t(follow, answer_type="partial", based_on=None, **over):
        return check(ev(answerType=answer_type, followUp=follow, basedOn=based_on, transition="Okay.", **over),
                     schema=TurnEvaluation, **QCTX)
    assert t("You added Redis caching — how did you keep it in sync with new bookings?", based_on="added Redis caching") == []
    assert t("How did you keep it in sync?") == ["followup_not_grounded"]  # a probe needs basedOn
    assert t("How did you keep it in sync?", based_on="Memcached in front") == ["followup_not_grounded"]  # not a real quote
    assert t("How did that search endpoint hold up?", "good", based_on="search endpoint") == []  # curiosity, grounded
    assert t("How does it scale?", "good") == ["followup_not_grounded"]
    assert t("I was asking how you would speed up a slow query — how would you approach it?", "off_topic") == []
    assert t("No problem — have you ever added a library to a project?", "dont_know") == []
    assert t("Sorry — let me ask it more simply: how would you make a slow page faster?", "clarify_request") == []
    assert t("Could you also cover the part that mentions trade-offs?", based_on="booking project") == ["reveals_points"]
    assert t("x" * 301, based_on="booking project") == ["too_long"]
    assert t("See https://example.com", based_on="booking project") == ["url_found"]
    out = TurnEvaluation.model_validate(ev(answerType="non_answer", followUp="anything?"), context=QCTX)
    assert out.followUp is None  # the software asks for a real answer itself
    # transitions: no expected point, never reused in the interview, length-limited
    assert check(ev(answerType="good", transition="Got it — so you mentions trade-offs."), schema=TurnEvaluation) == ["reveals_points"]
    assert check(ev(answerType="good", transition="Thanks, next one."), schema=TurnEvaluation,
                 used_transitions=[schemas.norm("Thanks, next one.")]) == ["transition_reused"]
    assert check(ev(answerType="good", transition="y" * 121), schema=TurnEvaluation) == ["too_long"]
    loose = schemas.LooseTurnEvaluation.model_validate(ev(answerType="partial", followUp="How?", transition="Thanks, next one."),
                                                       context={"used_transitions": [schemas.norm("Thanks, next one.")]})
    assert loose.followUp is None and loose.transition == ""  # dropped / blanked → the caller moves on with a neutral line


def test_neutral_transitions_never_repeat():
    doc = {"questions": [{"transition": t} for t in sessions.NEUTRAL_TRANSITIONS[:3]] + [{"transition": None}]}
    assert sessions.pick_transition(doc, sessions.NEUTRAL_TRANSITIONS[0]) == sessions.NEUTRAL_TRANSITIONS[3]
    assert sessions.pick_transition(doc, "Got it — so you used Redis.") == "Got it — so you used Redis."
    assert sessions.pick_transition(doc, None) == sessions.NEUTRAL_TRANSITIONS[3]


def test_topic_time_budget_counts_answer_time_but_not_clarification_requests():
    q = {"category": "behavioural", "turns": [
        {"kind": "main", "answer": {"durationSec": 100, "skipped": False, "clarifyRequest": True}},
        {"kind": "rephrase", "answer": {"durationSec": 150, "skipped": False}},
        {"kind": "followup", "answer": {"durationSec": 60, "skipped": False}}]}
    assert cfg.TOPIC_TIME_BUDGET_SEC == {"behavioural": 240, "technical": 360, "problem_solving": 360}
    assert sessions.topic_time_left(q) == 240 - 210
    assert sessions.topic_time_left({**q, "category": "technical"}) == 360 - 210


# ── scoring (pure) ────────────────────────────────────────────────────────────
def test_scoring_formulas():
    assert scoring.word_count("I'd use Node.js and C# here") == 6
    assert scoring.wpm("word " * 20, 10) == 120 and scoring.wpm("x", 0) is None
    # pace needs ≥ 10 words and ≥ 10 s; the shown value is capped to 40-250
    assert scoring.wpm("one two three four five six", 3) is None and scoring.wpm("word " * 9, 30) is None
    assert scoring.wpm("word " * 20, 9) is None
    assert scoring.wpm("word " * 100, 10) == 250 and scoring.raw_wpm("word " * 100, 10) == 600
    assert scoring.wpm("word " * 10, 60) == 40
    short = scoring.delivery([{"text": "yes I have", "durationSec": 3}])
    assert short["wpm"] is None and short["score"] is not None  # pace ignored, the rest still counts
    long = scoring.delivery([{"text": "word " * 100, "durationSec": 10}])
    assert long["wpm"] == 250  # displayed capped; the pace component used the real 600 wpm
    assert scoring.delivery([{"text": "word " * 100, "durationSec": 10}])["score"] < 100
    assert scoring.capped(90, 1, 4, 30) == 40 and scoring.capped(30, 4, 4, 30) == 30 and scoring.capped(90, 4, 4, 10) == 20


def test_overall_text_and_speech():
    qs = [{"idx": 0, "category": "technical"}, {"idx": 1, "category": "problem_solving"}, {"idx": 2, "category": "behavioural"}]
    text_answers = [
        {"qIdx": 0, "source": "text", "text": "a " * 40, "skipped": False, "scores": {"technical": 80, "clarity": 70}},
        {"qIdx": 1, "source": "text", "text": "a " * 40, "skipped": False, "scores": {"technical": 50, "problemSolving": 60, "clarity": 50}},
        {"qIdx": 2, "source": "text", "text": "", "skipped": True, "scores": {"technical": 0, "clarity": 0}},
    ]
    assert scoring.overall(qs, text_answers, "text") == {"technical": 80, "communication": 40, "problemSolving": 60,
                                                          "confidence": None, "total": 60}


# ── the conversation: each answerType path (FakeProvider) ────────────────────
async def test_full_text_flow_good_answers_move_on_with_distinct_transitions(env):
    data = await new_interview(env)
    sid = data["id"]
    transitions = []
    for i in range(len(data["questions"])):
        started = await start(env, sid, i)
        assert started.json()["data"]["question"]["text"]  # written from the previous evaluation's nextQuestion
        env.now.advance(60)
        env.provider.push(smart)
        res = await answer(env, sid, i)
        step = res.json()["data"]
        assert step["next"] == ("complete" if i == 6 else "question")
        transitions.append(step["transition"])
        assert "scores" not in res.text and "feedback" not in res.text
    assert len(set(transitions)) == 7
    prompt = env.provider.requests[-1].prompt  # the last evaluation saw the transitions already used
    assert data_section(prompt, "used_transitions") == transitions[:6]
    assert data_section(prompt, "state") == {"followUpsAsked": 0, "rephrasesSoFar": 0, "clarificationAsked": False,
                                             "scaffoldAsked": False, "curiosityAsked": False, "topicTimeLeftSec": 180,
                                             "alreadyAddressed": [], "askedOnThisQuestion": [],
                                             "recentTransitions": transitions[3:6],  # the last 3: vary how to start
                                             "candidateQuestionsSoFar": 0,
                                             "latestAnswerPauses": None}  # typed: no measured pauses
    env.provider.push(smart)
    done = (await env.call("POST", f"/api/interview/sessions/{sid}/complete")).json()["data"]
    assert done["overall"] == {"technical": 60, "communication": 80, "problemSolving": 60, "confidence": None, "total": 67}
    assert done["questions"][1]["evaluation"]["answerType"] == "good"
    assert SECRET_ANSWER not in env.provider.requests[-1].prompt


async def test_a_reused_transition_is_retried_then_replaced_by_an_unused_neutral_line(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(lambda r: eval_answer(r, transition="Got it, thanks."))
    assert (await answer(env, sid, 0)).json()["data"]["transition"] == "Got it, thanks."
    await start(env, sid, 1)
    env.provider.push(lambda r: eval_answer(r, transition="Got it, thanks."), lambda r: eval_answer(r, transition="Got it, thanks."))
    step = (await answer(env, sid, 1)).json()["data"]
    assert "repeated one already used" in env.provider.requests[-1].prompt
    assert step["transition"] == sessions.DEFAULT_TRANSITION != "Got it, thanks."


async def test_partial_gets_a_grounded_probe_and_an_unverifiable_quote_is_retried_then_dropped(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(lambda r: eval_answer(r, follow="How did that hold up?", based_on="something they never said"), probing())
    step = (await answer(env, sid, 0, "In my booking project I added Redis caching in front of the search")).json()["data"]
    assert step["next"] == "followup" and is_probe(step["prompt"])
    assert "exact quote of 2 to 12 words" in env.provider.requests[-1].prompt
    await start(env, sid, 0, turn=1)
    bad = lambda r: eval_answer(r, follow="And then what happened?", based_on="never said this")  # noqa: E731
    env.provider.push(bad, bad)
    step = (await answer(env, sid, 0, "We invalidated the cache when a booking changed", turn=1)).json()["data"]
    assert step["next"] == "question"  # dropped after the corrective retry → move on
    usage = [u async for u in env.db.llm_usage.find({"feature": "interview_followup_eval"})]
    assert usage[-1]["status"] == "partial" and usage[-1]["reject_reason"] == ["followup_not_grounded"]


async def test_off_topic_gets_a_redirect(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    redirect = "I was asking about a project you enjoyed — which one comes to mind?"
    env.provider.push(typed("off_topic", follow=redirect, covered=0))
    step = (await answer(env, sid, 0, "My favourite football team won the league again this season")).json()["data"]
    assert step == {"next": "followup", "prompt": redirect, "qIdx": 0, "turn": 1}
    await start(env, sid, 0, turn=1)
    env.provider.push(smart)
    await answer(env, sid, 0, turn=1)
    env.provider.push(smart)
    done = (await env.call("POST", f"/api/interview/sessions/{sid}/complete")).json()["data"]
    assert done["questions"][0]["evaluation"]["offTopic"] is True


async def test_good_may_get_one_curiosity_follow_up(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(probing(answer_type="good", covered=3))
    step = (await answer(env, sid, 0, "The hardest part was a race condition when two users booked one slot")).json()["data"]
    assert step["next"] == "followup" and is_probe(step["prompt"])
    await start(env, sid, 0, turn=1)
    env.provider.push(probing(answer_type="good", covered=3))
    step = (await answer(env, sid, 0, "A unique index plus a transaction, and a retry message", turn=1)).json()["data"]
    assert step["next"] == "question"  # only ONE curiosity follow-up
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["curiosityAsked"] is True and q["evaluation"]["followUpsAsked"] == 1


async def test_the_model_decides_when_to_stop_but_a_hidden_safety_cap_applies(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(smart)
    await answer(env, sid, 0)
    turn = 0
    await start(env, sid, 1)
    while True:  # the model ALWAYS wants another probe; answers are short so the time budget is not the limit
        env.provider.push(probing())
        step = (await answer(env, sid, 1, f"Short answer number {turn} about the cache", turn=turn)).json()["data"]
        if step["next"] != "followup":
            break
        turn += 1
        await start(env, sid, 1, turn=turn)
    assert turn == cfg.FOLLOWUP_SAFETY_CAP == 5
    assert data_section(env.provider.requests[-1].prompt, "state")["followUpsAsked"] == 5


async def test_the_topic_time_budget_stops_follow_ups(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)  # behavioural: 240 s of answer time
    env.now.advance(100)
    env.provider.push(probing())
    assert (await answer(env, sid, 0)).json()["data"]["next"] == "followup"
    await start(env, sid, 0, turn=1)
    env.now.advance(80)  # 180 s used (each answer within its own timer)
    env.provider.push(probing())
    assert (await answer(env, sid, 0, turn=1)).json()["data"]["next"] == "followup"
    await start(env, sid, 0, turn=2)
    env.now.advance(70)  # 250 s used → over the budget
    env.provider.push(probing())
    step = (await answer(env, sid, 0, turn=2)).json()["data"]
    assert step["next"] == "question"
    assert step["transition"] == sessions.TIME_UP_TRANSITIONS[0]  # moved on BECAUSE of time: a polite time-up line
    assert data_section(env.provider.requests[-1].prompt, "state")["topicTimeLeftSec"] == 0


async def test_clarify_request_rephrases_twice_then_offers_to_move_on_and_is_not_scored(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    rephrased = "Put simply: which project did you enjoy most, and why?"
    env.provider.push(typed("clarify_request", follow=rephrased))
    step = (await answer(env, sid, 0, "Sorry, can you rephrase that?")).json()["data"]
    assert step == {"next": "rephrase", "prompt": rephrased, "qIdx": 0, "turn": 1}
    await start(env, sid, 0, turn=1)
    env.now.advance(200)
    env.provider.push(typed("clarify_request", follow=None))  # no rephrasing given → the question itself
    step = (await answer(env, sid, 0, "what do you mean exactly?", turn=1)).json()["data"]
    assert step["next"] == "rephrase" and step["prompt"].endswith(data["questions"][0]["text"])
    await start(env, sid, 0, turn=2)
    env.provider.push(typed("clarify_request", follow="Another way to say it?"))
    step = (await answer(env, sid, 0, "still not clear, sorry", turn=2)).json()["data"]
    assert step == {"next": "offer", "prompt": sessions.OFFER_PROMPT, "qIdx": 0, "turn": 3}
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evaluation"] is None and q["rephrases"] == 2
    assert sessions.topic_time_left(q) == 240  # clarification requests use no topic time
    await start(env, sid, 0, turn=3)
    env.provider.push(typed("clarify_request"))
    step = (await answer(env, sid, 0, "nope, I still don't get it", turn=3)).json()["data"]
    assert step["next"] == "question"
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evaluation"]["skipped"] is True and q["evaluation"]["followUpsAsked"] == 0


async def test_a_real_answer_after_a_rephrase_is_evaluated_as_the_main_answer(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(typed("clarify_request", follow="Put simply: which project did you enjoy most?"))
    await answer(env, sid, 0, "Sorry, can you rephrase?")
    await start(env, sid, 0, turn=1)
    env.provider.push(smart)
    step = (await answer(env, sid, 0, "The booking site I built with React", turn=1)).json()["data"]
    assert step["next"] == "question"
    req = env.provider.requests[-1]
    assert "<<<DATA answer>>>" in req.prompt and data_section(req.prompt, "answer")["text"] == "The booking site I built with React"


async def test_input_without_letters_asks_once_then_moves_on_with_0_and_no_ai_calls(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    calls = len(env.provider.requests)
    step = (await answer(env, sid, 0, ";.;.;.")).json()["data"]
    assert step == {"next": "clarify", "prompt": sessions.CLARIFY_PROMPT, "qIdx": 0, "turn": 1}
    await start(env, sid, 0, turn=1)
    step = (await answer(env, sid, 0, ".......", turn=1)).json()["data"]
    assert step == {"next": "question", "transition": sessions.MOVE_ON_TRANSITION, "qIdx": 1, "turn": 0}
    assert len(env.provider.requests) == calls
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evaluation"]["noClearAnswer"] and q["evaluation"]["scores"]["technical"] == 0
    env.provider.push(smart)
    await start(env, sid, 1)  # written now (interview_next_question)
    assert data_section(env.provider.requests[-1].prompt, "previous") == {
        "answerType": "non_answer", "skipped": False, "noClearAnswer": True}


async def test_the_models_non_answer_asks_once_then_moves_on(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(typed("non_answer", follow="ignored?"))
    step = (await answer(env, sid, 0, "ggjhgjhgukgjhg")).json()["data"]
    assert step["next"] == "clarify"
    await start(env, sid, 0, turn=1)
    env.provider.push(typed("non_answer"))
    step = (await answer(env, sid, 0, "banana keyboard purple", turn=1)).json()["data"]
    assert step["next"] == "question"
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evaluation"]["noClearAnswer"] is True and [t["answer"]["nonAnswer"] for t in q["turns"]] == [True, True]


async def test_short_real_answers_are_left_to_the_model(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(probing())
    step = (await answer(env, sid, 0, "yes, I have")).json()["data"]  # no code rule: the model treats it as a real answer
    assert step["next"] == "followup"
    assert data_section(env.provider.requests[-1].prompt, "answer")["text"] == "yes, I have"


async def test_dont_know_gets_one_scaffold_then_moves_on_kindly_with_a_50_cap(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(smart)
    await answer(env, sid, 0)
    await start(env, sid, 1)
    scaffold = "No problem — have you ever added a library to a project? How did you do it?"
    env.provider.push(typed("dont_know", follow=scaffold, covered=0))
    step = (await answer(env, sid, 1, "honestly no clue")).json()["data"]
    assert step == {"next": "scaffold", "prompt": scaffold, "qIdx": 1, "turn": 1}
    await start(env, sid, 1, turn=1)
    env.provider.push(probing(tech=95, covered=4))  # a probe is ignored after a scaffold
    step = (await answer(env, sid, 1, "I added it with npm install and imported it in the component", turn=1)).json()["data"]
    assert step["next"] == "question"
    req = env.provider.requests[-1]
    assert data_section(req.prompt, "followups_asked") == [scaffold]
    q = (await env.db.interview_sessions.find_one({}))["questions"][1]
    assert q["evaluation"]["scores"]["technical"] <= 50 and q["evaluation"]["scaffolded"] is True
    assert q["evaluation"]["followUpsAsked"] == 0  # a scaffold is not a follow-up
    # "I don't know" again after the scaffold → move on kindly, 0
    await start(env, sid, 2)
    other = "No problem — have you ever written a small function in JavaScript? What did it do?"
    env.provider.push(typed("dont_know", follow=other, covered=0))
    assert (await answer(env, sid, 2, "never used it")).json()["data"]["next"] == "scaffold"
    await start(env, sid, 2, turn=1)
    env.provider.push(typed("dont_know", covered=0, transition="No worries, let's try another one."))
    step = (await answer(env, sid, 2, "still no idea", turn=1)).json()["data"]
    assert step == {"next": "question", "transition": "No worries, let's try another one.", "qIdx": 3, "turn": 0}
    q = (await env.db.interview_sessions.find_one({}))["questions"][2]
    assert q["evaluation"]["dontKnow"] is True and q["evaluation"]["scores"]["technical"] == 0


async def test_a_reused_or_missing_scaffold_is_retried_then_the_interviewer_moves_on(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    scaffold = "No problem — have you ever used Git to save a version of your work? How?"
    env.provider.push(typed("dont_know", follow=scaffold, covered=0))
    assert (await answer(env, sid, 0, "no idea")).json()["data"]["next"] == "scaffold"
    await start(env, sid, 0, turn=1)
    env.provider.push(smart)
    await answer(env, sid, 0, "I committed my changes and pushed them", turn=1)
    await start(env, sid, 1)
    reused = typed("dont_know", follow=scaffold, covered=0)
    env.provider.push(reused, reused)
    step = (await answer(env, sid, 1, "I don't know this one")).json()["data"]
    assert "repeated one already used" in env.provider.requests[-1].prompt  # the corrective retry
    assert data_section(env.provider.requests[-1].prompt, "used_scaffolds") == [scaffold]
    assert step["next"] == "question" and step["transition"]  # moves on (the model's transition, else a neutral line)
    q = (await env.db.interview_sessions.find_one({}))["questions"][1]
    assert [t["kind"] for t in q["turns"]] == ["main"] and q["evaluation"]["dontKnow"] is True
    # the model gives no scaffold at all → move on too (no fixed fallback question)
    env.provider.push(smart)  # question 3 is written when it starts (question 2 ended without an evaluation)
    await start(env, sid, 2)
    env.provider.push(typed("dont_know", covered=0))
    assert (await answer(env, sid, 2, "never used it")).json()["data"]["next"] == "question"


def test_scaffold_reuse_check_and_prompt_rules():
    used = [schemas.norm("No problem — have you ever used Git? How?")]
    def t(follow):
        return check(ev(answerType="dont_know", followUp=follow, transition="Okay."), schema=TurnEvaluation, used_scaffolds=used)
    assert t("No problem — have you ever used Git? How?") == ["scaffold_reused"]
    assert t("No problem — have you ever created a branch in Git? What for?") == []
    for name in ("interview_answer_eval", "interview_followup_eval"):
        body = prompts.load(name).template
        assert "added a library" not in body  # no fixed example scaffold any more
        assert "SAME topic" in body and "USED_SCAFFOLDS" in body
        assert "Never preview or name the next topic or question" in body


# ── next questions, notes ─────────────────────────────────────────────────────
async def test_the_next_question_comes_from_the_final_evaluation_and_is_validated(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    adaptive = "You mentioned your booking project earlier — suppose its search API got heavy traffic, what would you do?"
    env.provider.push(lambda r: eval_answer(r, next_question={"text": adaptive, "expectedPoints": points(901)}))
    await answer(env, sid, 0)
    assert (await env.db.interview_sessions.find_one({}))["questions"][1]["text"] == adaptive
    await start(env, sid, 1)
    calls = len(env.provider.requests)
    env.provider.push(lambda r: eval_answer(r, next_question={"text": "Too few points here, really?", "expectedPoints": ["a", "b"]}),
                      lambda r: next_answer(r, text="A fallback question about the next topic in the plan?"))
    assert (await answer(env, sid, 1)).json()["data"]["next"] == "question" and len(env.provider.requests) == calls + 2
    assert (await env.db.interview_sessions.find_one({}))["questions"][2]["text"] == "A fallback question about the next topic in the plan?"


async def test_a_failed_next_question_call_is_a_503_and_the_answer_can_be_retried(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(lambda r: eval_answer(r, next_question=None), "not json", "still not json")
    failed = await answer(env, sid, 0)
    assert (failed.status_code, failed.json()["code"]) == (503, "INTERVIEW_GENERATION_FAILED")
    q = (await env.db.interview_sessions.find_one({}))["questions"]
    assert q[0]["evalStatus"] == "failed" and q[0]["status"] == "open" and q[1]["text"] is None
    env.provider.push(smart)
    assert (await answer(env, sid, 0)).json()["data"]["next"] == "question"


async def test_notes_are_stored_and_sent_onwards_but_never_public(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(lambda r: eval_answer(r, note="Built a booking platform with Redis caching"))
    await answer(env, sid, 0)
    await start(env, sid, 1)
    env.provider.push(smart)
    await answer(env, sid, 1)
    assert data_section(env.provider.requests[-1].prompt, "notes") == [{"question": 1, "note": "Built a booking platform with Redis caching"}]
    for path in (f"/api/interview/sessions/{sid}", "/api/interview/sessions"):
        text = (await env.call("GET", path)).text
        assert "Redis" not in text and '"note"' not in text


# ── skips, speech, limits, expiry, timing, ownership ──────────────────────────
async def test_skipping_a_follow_up_keeps_the_latest_evaluation(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(probing(covered=3, transition="Thanks for that."))
    await answer(env, sid, 0)
    before = (await env.db.interview_sessions.find_one({}))["questions"][0]["evaluation"]
    await start(env, sid, 0, turn=1)
    calls = len(env.provider.requests)
    step = (await answer(env, sid, 0, "", turn=1, skipped=True)).json()["data"]
    assert step == {"next": "question", "transition": "Thanks for that.", "qIdx": 1, "turn": 0}
    assert len(env.provider.requests) == calls
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evaluation"]["scores"] == before["scores"] and q["evaluation"]["followUpsAsked"] == 1


async def test_skipped_or_empty_main_answers_score_zero_without_the_llm(env):
    data = await new_interview(env)
    sid = data["id"]
    calls = len(env.provider.requests)
    await start(env, sid, 0)
    res = await env.call("POST", f"/api/interview/sessions/{sid}/questions/0/turns/0/answer", body={"text": "   ", "source": "text"})
    assert res.json()["data"] == {"next": "question", "transition": sessions.DEFAULT_TRANSITION, "qIdx": 1, "turn": 0}
    assert len(env.provider.requests) == calls
    env.provider.push(smart)
    await start(env, sid, 1)
    await answer(env, sid, 1, "some text", skipped=True)
    stored = (await env.db.interview_sessions.find_one({}))["questions"]
    assert stored[0]["evaluation"]["skipped"] and stored[1]["evaluation"]["skipped"]
    assert stored[1]["transition"] != stored[0]["transition"]  # neutral lines are not repeated either


async def test_speech_flow_with_wpm_and_fillers_over_all_turns(env):
    data = await new_interview(env, mode="video")
    sid = data["id"]
    await start(env, sid, 0)
    env.now.advance(60)
    env.provider.push(probing())
    spoken = "um so the cache " + "word " * 116  # 120 words incl. 2 fillers in 60 s
    step = (await answer(env, sid, 0, spoken, source="speech", durationSec=90)).json()["data"]
    assert step["next"] == "followup" and "transcribed by the browser" in env.provider.requests[-1].prompt
    await start(env, sid, 0, turn=1)
    env.now.advance(30)
    env.provider.push(smart)
    await answer(env, sid, 0, "um " + "more " * 59, source="speech", turn=1)
    e = (await env.db.interview_sessions.find_one({}))["questions"][0]["evaluation"]
    assert (e["wpm"], e["fillerCount"], e["scores"]["confidence"]) == (120, 3, 70)


async def test_failed_generation_is_not_counted(env):
    env.provider.push(ProviderError(503, retryable=False), ProviderError(503, retryable=False))
    for _ in range(4):
        env.provider.push(ProviderError(503, retryable=False))
        res = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
        assert res.status_code == 503
    env.provider.script.clear()
    assert (await new_interview(env))["status"] == "in_progress"


async def test_lazy_expiry_and_old_format_sessions_are_discarded(env):
    data = await new_interview(env)
    env.now.advance(cfg.EXPIRY_HOURS * 3600 + 1)
    assert (await env.call("GET", f"/api/interview/sessions/{data['id']}")).json()["data"]["status"] == "expired"
    late = await start(env, data["id"], 0)
    assert (late.status_code, late.json()["code"]) == (409, "INTERVIEW_EXPIRED")
    old = await env.db.interview_sessions.insert_one({
        "userId": USER, "roleTitle": "Old", "mode": "text", "status": "in_progress", "createdAt": env.now(),
        "questions": [{"idx": 0, "text": "Old question text here?", "category": "technical", "timeLimitSec": 120,
                       "expectedPoints": ["a", "b", "c"], "startedAt": None}], "answers": []})
    view = (await env.call("GET", f"/api/interview/sessions/{old.inserted_id}")).json()["data"]
    assert view["status"] == "expired" and view["questions"][0]["turns"][0]["prompt"] == "Old question text here?"


async def test_timing_and_grace(env):
    data = await new_interview(env)
    sid = data["id"]
    early = await answer(env, sid, 0)
    assert (early.status_code, early.json()["code"]) == (409, "TURN_NOT_STARTED")
    first = (await start(env, sid, 0)).json()["data"]["turn"]["startedAt"]
    env.now.advance(30)
    assert (await start(env, sid, 0)).json()["data"]["turn"]["startedAt"] == first
    env.now.advance(120 + cfg.GRACE_SEC - 30)
    env.provider.push(smart)
    await answer(env, sid, 0)
    await start(env, sid, 1)
    env.now.advance(120 + cfg.GRACE_SEC + 1)
    env.provider.push(smart)
    await answer(env, sid, 1, durationSec=50)
    turns = [q["turns"][0]["answer"] for q in (await env.db.interview_sessions.find_one({}))["questions"][:2]]
    assert turns[0]["timeExceeded"] is False and turns[1]["timeExceeded"] is True and turns[1]["durationSec"] == 50.0
    again = await answer(env, sid, 1)
    assert (again.status_code, again.json()["code"]) == (409, "TURN_NOT_CURRENT")


async def test_ownership_and_delete(env):
    data = await new_interview(env)
    for method, path in (("GET", f"/api/interview/sessions/{data['id']}"),
                         ("POST", f"/api/interview/sessions/{data['id']}/questions/0/turns/0/start"),
                         ("DELETE", f"/api/interview/sessions/{data['id']}")):
        res = await env.call(method, path, user=OTHER)
        assert (res.status_code, res.json()["code"]) == (404, "INTERVIEW_NOT_FOUND")
    assert (await env.call("DELETE", f"/api/interview/sessions/{data['id']}")).json()["data"] == {"deleted": True}


async def test_consent_is_required(env, monkeypatch):
    async def no_consent(user_id):
        return {**GOOD, "aiConsent": False}
    monkeypatch.setattr(core_client, "get_auth_state", no_consent)
    res = await env.call("GET", "/api/interview/roles")
    assert (res.status_code, res.json()["code"]) == (403, "AI_CONSENT_REQUIRED")


async def test_evaluation_failure_retry_and_logs_without_answer_text(env, caplog):
    caplog.set_level(logging.INFO)
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(ProviderError(503, retryable=False))
    assert (await answer(env, sid, 0)).status_code == 503
    blocked = await env.call("POST", f"/api/interview/sessions/{sid}/complete")
    assert (blocked.status_code, blocked.json()["code"]) == (409, "EVALUATION_PENDING")
    env.provider.push(probing())
    assert (await answer(env, sid, 0)).json()["data"]["next"] == "followup"
    env.provider.push(smart)
    await start(env, sid, 0, turn=1)
    await answer(env, sid, 0, "A follow-up answer that is secret text " * 2, turn=1)
    env.provider.push(smart)
    assert (await env.call("POST", f"/api/interview/sessions/{sid}/complete")).status_code == 200
    assert SECRET_ANSWER not in caplog.text and "secret text" not in caplog.text and "You mentioned" not in caplog.text


async def test_a_failed_report_is_retried_by_completing_again(env):
    data = await new_interview(env)
    env.provider.push("not json", "still not json")
    first = (await env.call("POST", f"/api/interview/sessions/{data['id']}/complete")).json()["data"]
    assert first["report"] == {"status": "failed", "code": "INTERVIEW_REPORT_FAILED"}
    env.provider.push(smart)
    assert (await env.call("POST", f"/api/interview/sessions/{data['id']}/complete")).json()["data"]["report"]["status"] == "done"


async def test_internal_routes_need_the_key_and_report_the_summary(env):
    for _ in range(2):
        data = await new_interview(env)
        env.provider.push(smart)
        await env.call("POST", f"/api/interview/sessions/{data['id']}/complete")
        env.now.advance(60)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        url = f"/internal/users/{USER}/interview-summary"
        assert (await c.get(url)).status_code == 401
        res = (await c.get(url, headers={"X-Internal-Key": settings.INTERNAL_API_KEY})).json()["data"]
        assert res["completed"] == 2 and res["latest"]["roleTitle"] == "Web Developer"
        deleted = await c.delete(f"/internal/users/{USER}/interviews", headers={"X-Internal-Key": settings.INTERNAL_API_KEY})
        assert deleted.json()["data"]["deleted"] == 2


def _done(user, role_id, title, total, minutes, **cats):
    """A completed interview document (Module 9 summary tests insert these directly)."""
    overall = {"technical": total, "communication": total, "problemSolving": total, "confidence": None, "total": total}
    return {"userId": user, "status": "completed", "roleId": role_id, "roleTitle": title, "difficulty": "medium", "mode": "text",
            "completedAt": datetime(2026, 12, 1, tzinfo=timezone.utc) + timedelta(minutes=minutes),
            "overall": {**overall, **cats}}


async def test_summary_by_role_averages_the_last_3_of_that_role_only(env):
    db = env.db
    await db.interview_sessions.insert_many([
        _done(USER, "esco:web", "Web Developer", 10, 1), _done(USER, "esco:web", "Web Developer", 40, 2),
        _done(USER, "esco:web", "Web Developer", 50, 3), _done(USER, "esco:web", "Web Developer", 61, 4, technical=70),
        _done(USER, "onet:data", "Data Analyst", 90, 5),
        {"userId": USER, "status": "completed", "domain": "Legacy", "completedAt": datetime(2026, 11, 1, tzinfo=timezone.utc),
         "overall": {"total": 5}},  # no roleId: counted, never in byRole
        {**_done(USER, "esco:web", "Web Developer", 99, 6), "status": "abandoned"},  # not completed
        _done(OTHER, "esco:web", "Web Developer", 100, 7),  # another user
    ])
    data = await sessions.summary_for(db, USER)
    assert data["completed"] == 6 and data["latest"]["roleId"] == "onet:data"  # existing fields kept
    assert data["trend"] == [10, 40, 50, 61, 90]
    by = {r["roleId"]: r for r in data["byRole"]}
    assert set(by) == {"esco:web", "onet:data"}
    web = by["esco:web"]
    assert web["completed"] == 4 and web["roleTitle"] == "Web Developer"
    assert web["avgLast3Total"] == 50.3  # (40 + 50 + 61) / 3: the oldest (10) is not among the last 3
    assert web["latest"] == {"technical": 70, "communication": 61, "problemSolving": 61, "confidence": None, "total": 61}
    assert web["lastCompletedAt"] == datetime(2026, 12, 1, 0, 4, tzinfo=timezone.utc)
    assert by["onet:data"]["avgLast3Total"] == 90 and by["onet:data"]["completed"] == 1


async def test_summary_history_is_the_last_20_oldest_first(env):
    await env.db.interview_sessions.insert_many([_done(USER, "esco:web", "Web Developer", i, i) for i in range(25)])
    data = await sessions.summary_for(env.db, USER)
    history = data["history"]
    assert len(history) == 20 and [h["total"] for h in history] == list(range(5, 25))
    assert set(history[0]) == {"sessionId", "completedAt", "roleId", "roleTitle", "mode", "technical",
                               "communication", "problemSolving", "confidence", "total"}
    newest = await env.db.interview_sessions.find_one({"overall.total": 24})
    assert history[-1]["sessionId"] == str(newest["_id"]) and "difficulty" not in history[-1]  # stored on old sessions, never shown
    assert history[-1]["mode"] == "text"
    empty = await sessions.summary_for(env.db, OTHER)
    assert empty["byRole"] == [] and empty["history"] == [] and empty["latest"] is None


# ── session isolation, repeats, prompting penalty, prompt rules ───────────────
async def test_another_sessions_notes_and_questions_never_reach_the_prompt_as_context(env):
    first = await new_interview(env)
    sid = first["id"]
    await start(env, sid, 0)
    env.provider.push(lambda r: eval_answer(r, note="Built a booking platform with Redis caching"))
    await answer(env, sid, 0)
    old_questions = [q["text"] for q in (await env.db.interview_sessions.find_one({"_id": ObjectId(sid)}))["questions"] if q["text"]]
    await env.call("POST", f"/api/interview/sessions/{sid}/abandon")
    env.now.advance(60)
    calls = len(env.provider.requests)
    second = await new_interview(env)  # same user, same role
    sid2 = second["id"]
    plan_req = env.provider.requests[calls]
    assert data_section(plan_req.prompt, "avoid") == old_questions  # only in AVOID ("do not repeat"), labelled as such
    assert "ONLY so you do not repeat" in plan_req.prompt and "booking platform" not in plan_req.prompt
    await start(env, sid2, 0)
    env.provider.push(smart)
    await answer(env, sid2, 0)
    await start(env, sid2, 1)
    env.provider.push(lambda r: eval_answer(r, next_question=None), smart)  # also through interview_next_question
    await answer(env, sid2, 1)
    later = env.provider.requests[calls + 1:]
    assert later and any("<<<DATA previous>>>" in r.prompt for r in later)
    for r in later:  # evaluations and next-question calls of the second session
        assert "booking platform" not in r.prompt and "Redis" not in r.prompt
        assert not any(q in r.prompt for q in old_questions)
        assert all(n["question"] <= 2 for n in data_section(r.prompt, "notes"))  # its own notes only
        assert data_section(r.prompt, "notes") == [] or "booking" not in str(data_section(r.prompt, "notes"))


def test_a_repeated_follow_up_is_detected_after_normalisation():
    asked = ["How did you test that endpoint?"]
    assert schemas.prompt_key("Got it — how did you TEST that endpoint?!") == schemas.prompt_key(asked[0])
    assert schemas.prompt_key("Okay, sure: how did you test that endpoint") == "how did you test that endpoint"
    def t(follow, kind="off_topic"):
        return check(ev(answerType=kind, followUp=follow, transition="Okay."), schema=TurnEvaluation, asked_on_question=asked)
    assert t("Got it — how did you test that endpoint?") == ["followup_repeated"]
    assert t("How did you deploy that endpoint?") == []
    assert t("Let me ask again: how did you test that endpoint?", "clarify_request") == []  # not identical
    assert t("How did you test that endpoint?", "clarify_request") == ["followup_repeated"]  # a rephrase must differ too


async def test_the_follow_up_prompt_gets_what_was_addressed_and_asked_and_repeats_are_dropped(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(probing(covered=1))
    first = (await answer(env, sid, 0)).json()["data"]
    await start(env, sid, 0, turn=1)

    def repeat(request):
        return eval_answer(request, answer_type="off_topic", follow="Got it — " + first["prompt"])
    env.provider.push(repeat, repeat)
    step = (await answer(env, sid, 0, "As I said, I already answered that", turn=1)).json()["data"]
    req = env.provider.requests[-2]
    state = data_section(req.prompt, "state")
    assert state["askedOnThisQuestion"] == [first["prompt"]] and len(state["alreadyAddressed"]) == 1
    assert "repeated one already asked on this question" in env.provider.requests[-1].prompt
    assert step["next"] == "question"  # dropped after the corrective retry → move on


def test_prompting_penalty_formula():
    assert [scoring.prompting_penalty(n) for n in (0, 1, 2, 3, 5)] == [0, 5, 10, 15, 15]
    assert scoring.penalised({"technical": 12, "problemSolving": None, "clarity": 70}, 15) == \
        {"technical": 0, "problemSolving": None, "clarity": 70}
    assert (cfg.PROMPTING_PENALTY_PER_PROBE, cfg.PROMPTING_PENALTY_MAX) == (5, 15)


async def test_probing_follow_ups_that_were_needed_cost_5_each_but_curiosity_does_not(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(probing(covered=4, tech=90))  # partial → probe 1
    await answer(env, sid, 0)
    await start(env, sid, 0, turn=1)
    env.provider.push(probing(covered=4, tech=90))  # partial → probe 2
    await answer(env, sid, 0, "A longer second answer about the topic in some detail", turn=1)
    await start(env, sid, 0, turn=2)
    env.provider.push(lambda r: eval_answer(r, covered=4, tech=90))
    await answer(env, sid, 0, "A third, complete answer that covers everything carefully", turn=2)
    await start(env, sid, 1)
    env.provider.push(probing(answer_type="good", covered=4, tech=90))  # curiosity: not needed → no penalty
    await answer(env, sid, 1)
    await start(env, sid, 1, turn=1)
    env.provider.push(lambda r: eval_answer(r, covered=4, tech=90))
    await answer(env, sid, 1, "We used a unique index and a transaction", turn=1)
    before = [q["evaluation"]["scores"]["technical"] for q in (await env.db.interview_sessions.find_one({}))["questions"][:2]]
    env.provider.push(smart)
    done = (await env.call("POST", f"/api/interview/sessions/{sid}/complete")).json()["data"]
    q0, q1 = done["questions"][0]["evaluation"], done["questions"][1]["evaluation"]
    assert (q0["promptingPenalty"], q0["scores"]["technical"]) == (10, before[0] - 10)
    assert (q1["promptingPenalty"], q1["scores"]["technical"]) == (0, before[1])
    assert done["questions"][0]["evaluation"]["followUpsAsked"] == 2  # "needed prompting (2)" in the report


def test_prompt_rules_notes_only_stricter_coverage_and_debrief():
    for name in ("interview_answer_eval", "interview_followup_eval", "interview_next_question", "interview_questions",
                 "interview_report"):
        assert "booking" not in prompts.load(name).template.lower()  # no example project the model could parrot
    for name in ("interview_answer_eval", "interview_followup_eval", "interview_next_question"):
        body = prompts.load(name).template
        assert "Use ONLY facts from NOTES (this interview)" in body and "only so you do not repeat them" in body
    for name in ("interview_answer_eval", "interview_followup_eval"):
        body = prompts.load(name).template
        assert "EXPLICITLY AND CORRECTLY" in body and "next(err)" in body and "STATE.alreadyAddressed" in body
        assert "I already said" in body
    report = prompts.load("interview_report")
    assert report.version == "7" and "interviewer's debrief" in report.template
    assert "Do not count follow-ups" in report.template and "what to practise" in report.template


# ── video mode: speech answers, prepare (the interviewer speaks first), transition variety ─────────────
async def test_prepare_returns_the_turn_without_starting_its_clock_and_writes_a_question_lazily(env):
    data = await new_interview(env, mode="video")
    sid = data["id"]
    prepared = (await env.call("POST", f"/api/interview/sessions/{sid}/questions/0/turns/0/prepare")).json()["data"]
    assert prepared["turn"]["startedAt"] is None and prepared["turn"]["remainingSec"] is None
    assert prepared["question"]["text"] == data["questions"][0]["text"]
    env.now.advance(20)  # the interviewer speaks; the clock has not started
    started = (await start(env, sid, 0)).json()["data"]["turn"]
    assert started["remainingSec"] == 120
    await answer(env, sid, 0, "", skipped=True)  # → question 2 is written when it is prepared
    env.provider.push(smart)
    nxt = (await env.call("POST", f"/api/interview/sessions/{sid}/questions/1/turns/0/prepare")).json()["data"]
    assert nxt["question"]["text"] and nxt["turn"]["startedAt"] is None
    wrong = await env.call("POST", f"/api/interview/sessions/{sid}/questions/3/turns/0/prepare")
    assert wrong.status_code in (404, 409)


async def test_speech_answers_get_delivery_metrics_and_the_speech_scoring_path(env):
    data = await new_interview(env, mode="video")
    sid = data["id"]
    await start(env, sid, 0)
    env.now.advance(60)
    env.provider.push(smart)
    spoken = "um so I built the cache " + "word " * 114  # 120 words incl. 2 fillers in 60 s
    await answer(env, sid, 0, spoken, source="speech", durationSec=60)
    turn = (await env.call("GET", f"/api/interview/sessions/{sid}")).json()["data"]["questions"][0]["turns"][0]["answer"]
    assert (turn["source"], turn["wpm"], turn["fillerCount"]) == ("speech", 120, 2)
    await start(env, sid, 1)
    env.now.advance(30)
    env.provider.push(smart)  # typed in a video interview: scored as text (confidence must be null for it)
    await answer(env, sid, 1, source="text")
    assert "The answers were typed" in env.provider.requests[-1].prompt
    typed_turn = (await env.call("GET", f"/api/interview/sessions/{sid}")).json()["data"]["questions"][1]["turns"][0]["answer"]
    assert typed_turn["wpm"] is None and typed_turn["fillerCount"] is None
    env.provider.push(smart)
    done = (await env.call("POST", f"/api/interview/sessions/{sid}/complete")).json()["data"]
    assert done["speech"] == {"wpm": 120, "words": 120, "seconds": 60.0, "fillerCount": 2}
    q0 = done["questions"][0]["evaluation"]
    assert q0["wpm"] == 120 and q0["scores"]["confidence"] == 70  # the speech path (confidence from the model)
    assert done["overall"]["confidence"] is None  # only 1 answered spoken question: not enough to measure Confidence
    assert done["questions"][1]["evaluation"]["scores"]["confidence"] is None


def test_a_video_interview_without_any_spoken_answer_has_no_confidence():
    qs = [{"idx": 0, "category": "technical"}]
    typed = [{"qIdx": 0, "source": "text", "text": "a " * 30, "skipped": False, "scores": {"technical": 70, "clarity": 60}}]
    assert scoring.overall(qs, typed, "video")["confidence"] is None
    assert scoring.pace([]) is None
    assert scoring.pace([{"text": "um one two three", "durationSec": 2}])["wpm"] is None  # too short to tell
    assert scoring.pace([{"text": "um " + "word " * 19, "durationSec": 10}]) == {"wpm": 120, "words": 20, "seconds": 10, "fillerCount": 1}


def test_transition_variety_rule_in_the_evaluation_prompts():
    for name, version in (("interview_answer_eval", "11"), ("interview_followup_eval", "10")):
        p = prompts.load(name)
        assert p.version == version and "STATE.recentTransitions" in p.template and '"Okay." / "Thanks." / "Right."' in p.template


# ── Confidence = Delivery + Presence + Language (video mode, numbers measured on the device) ────────────────
VISUAL = {"facePresentPct": 90, "attentionOnScreenPct": 70, "uprightCenteredPct": 80, "headStability": 80,
          "blinkRatePerMin": 15, "framesAnalysed": 40, "calibrated": True}
PAUSES = {"longPauseCount": 2, "longPausesPerMin": 2.0, "silenceRatio": 0.45, "answerSec": 60}


async def test_visual_and_speech_metrics_are_validated_and_stored_only_for_spoken_answers_in_video_mode(env):
    data = await new_interview(env, mode="video")
    sid = data["id"]
    await start(env, sid, 0)
    for bad in ({"visualMetrics": {**VISUAL, "attentionOnScreenPct": 120}}, {"visualMetrics": {**VISUAL, "framesAnalysed": -1}},
                {"visualMetrics": {k: v for k, v in VISUAL.items() if k != "uprightCenteredPct"}},
                {"visualMetrics": {**VISUAL, "eyeContactPct": 70}},  # the old name is gone
                {"visualMetrics": {**VISUAL, "imageData": "x"}}, {"speechMetrics": {**PAUSES, "silenceRatio": 1.5}},
                {"speechMetrics": {k: v for k, v in PAUSES.items() if k != "answerSec"}}):
        res = await answer(env, sid, 0, "A spoken answer about caching layers", source="speech", **bad)
        assert res.status_code == 422, bad  # out of range / missing / unknown field
    env.provider.push(smart)
    await answer(env, sid, 0, "A spoken answer about caching layers", source="speech", visualMetrics=VISUAL, speechMetrics=PAUSES)
    assert data_section(env.provider.requests[-1].prompt, "state")["latestAnswerPauses"] == {"longPauseCount": 2, "silenceRatio": 0.45}
    assert "LANGUAGE confidence only" in env.provider.requests[-1].prompt and "hides pauses" in env.provider.requests[-1].prompt
    await start(env, sid, 1)
    env.provider.push(smart)
    await answer(env, sid, 1, "A typed answer about the topic", source="text", visualMetrics=VISUAL)
    turns = [q["turns"][0]["answer"] for q in (await env.db.interview_sessions.find_one({}))["questions"][:2]]
    assert turns[0]["visual"] == VISUAL and turns[0]["speechMetrics"] == PAUSES
    assert "visual" not in turns[1]  # typed → no visual data kept


# ── Module 10 batch 2: admin settings from Core (Configuration page) ─────────────
def core_settings(monkeypatch, values):
    """Core's GET /internal/settings answers with `values` (None = Core unreachable); the cache starts empty."""
    async def fetch():
        return values

    admin_settings.clear_cache()
    monkeypatch.setattr(admin_settings, "_fetch", fetch)


async def test_topic_minutes_are_fixed_when_the_interview_is_created(env, monkeypatch):
    core_settings(monkeypatch, {"interview.topicMinutes.standard": 2, "interview.topicMinutes.deep": 3})
    data = await new_interview(env)
    doc = await env.db.interview_sessions.find_one({})
    assert doc["topicBudgetSec"] == {"behavioural": 120, "technical": 180, "problem_solving": 180}
    assert [q["topicBudgetSec"] for q in doc["questions"]] == [120, 180, 180, 180, 180, 180, 120]
    # the admin changes the setting while the interview runs: the running interview keeps 2 minutes
    core_settings(monkeypatch, {"interview.topicMinutes.standard": 10})
    sid = data["id"]
    await start(env, sid, 0)
    env.now.advance(130)  # over 120 s (the default 240 s would still allow a follow-up)
    env.provider.push(probing())
    step = (await answer(env, sid, 0)).json()["data"]
    assert step["next"] == "question" and step["transition"] == sessions.TIME_UP_TRANSITIONS[0]
    assert "topicBudgetSec" not in json.dumps((await env.call("GET", f"/api/interview/sessions/{sid}")).json())


async def test_interviews_per_day_comes_from_the_settings(env, monkeypatch):
    monkeypatch.setattr(settings, "INTERVIEW_LIMITS_ENABLED", True)
    core_settings(monkeypatch, {"interview.maxPerDay": 1})
    assert (await env.call("GET", "/api/interview/roles")).json()["data"]["maxPerDay"] == 1
    s = await new_interview(env, role=CLOUD)
    await env.call("POST", f"/api/interview/sessions/{s['id']}/abandon")
    limited = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
    assert (limited.status_code, limited.json()["code"]) == (429, "INTERVIEW_DAILY_LIMIT")
    assert "today's 1 mock interviews" in limited.json()["message"]


async def test_voice_mode_off_offers_and_accepts_text_mode_only(env, monkeypatch):
    core_settings(monkeypatch, {"interview.voiceMode": False})
    assert (await env.call("GET", "/api/interview/roles")).json()["data"]["modes"] == ["text"]
    res = await env.call("POST", "/api/interview/sessions", body={"roleId": WEB, "mode": "video"})
    assert (res.status_code, res.json()["code"]) == (400, "VOICE_MODE_OFF")
    assert await env.db.interview_sessions.count_documents({}) == 0
    await new_interview(env, mode="text")


async def test_camera_presence_off_reuses_the_no_camera_path(env, monkeypatch):
    core_settings(monkeypatch, {"interview.cameraPresence": False})
    roles = (await env.call("GET", "/api/interview/roles")).json()["data"]
    assert roles["config"]["cameraPresence"] is False and roles["modes"] == ["text", "video"]
    data = await new_interview(env, mode="video")
    assert data["config"]["cameraPresence"] is False  # the room does not start visual analysis
    core_settings(monkeypatch, {"interview.cameraPresence": True})  # switched back on: the running interview is unchanged
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(smart)
    await answer(env, sid, 0, "A spoken answer about caching layers", source="speech", visualMetrics=VISUAL, speechMetrics=PAUSES)
    turn = (await env.db.interview_sessions.find_one({}))["questions"][0]["turns"][0]["answer"]
    assert "visual" not in turn and turn["speechMetrics"] == PAUSES  # like a user who denies the camera


@pytest.mark.parametrize("values", [None, {}, {"interview.maxPerDay": 0, "interview.topicMinutes.standard": 11,
                                                "interview.topicMinutes.deep": "6", "interview.voiceMode": "no",
                                                "interview.cameraPresence": 1}])
async def test_core_down_or_invalid_values_use_the_defaults(env, monkeypatch, values):
    core_settings(monkeypatch, values)
    assert await admin_settings.get_settings() == {"interview.topicMinutes.standard": 4, "interview.topicMinutes.deep": 6,
                                                   "interview.maxPerDay": 3, "interview.voiceMode": True,
                                                   "interview.cameraPresence": True}
    roles = (await env.call("GET", "/api/interview/roles")).json()["data"]
    assert roles["modes"] == ["text", "video"] and roles["maxPerDay"] == 3
    await new_interview(env)
    doc = await env.db.interview_sessions.find_one({})
    assert doc["topicBudgetSec"] == cfg.TOPIC_TIME_BUDGET_SEC and doc["cameraPresence"] is True


async def test_the_real_fetch_returns_none_when_core_is_unreachable(monkeypatch):
    monkeypatch.setattr(settings, "CORE_URL", "http://127.0.0.1:9")
    assert await REAL_FETCH() is None


def test_delivery_formula():
    fluent = [{"text": "word " * 130, "durationSec": 60, "speechMetrics": {"longPauseCount": 0, "longPausesPerMin": 0,
                                                                            "silenceRatio": 0.1, "answerSec": 62}}]
    d = scoring.delivery(fluent)
    assert d["score"] == 100 and (d["wpm"], d["longPausesPerMin"], d["silenceRatio"]) == (130, 0, 0.1)
    # the curves: pauses 0/min → 100 … ≥ 4/min → 0; silence ≤ 0.20 → 100, 0.50 → 30, ≥ 0.70 → 0
    timing = lambda pauses, silence: [{"text": "word " * 130, "durationSec": 60, "speechMetrics": {  # noqa: E731
        "longPauseCount": pauses, "longPausesPerMin": pauses, "silenceRatio": silence, "answerSec": 60}}]
    weights = cfg.DELIVERY_WEIGHTS
    assert weights == {"pauses": 0.35, "silence": 0.35, "pace": 0.20, "fillers": 0.10}
    assert scoring.delivery(timing(2, 0.2))["score"] == round(0.35 * 50 + 0.35 * 100 + 0.20 * 100 + 0.10 * 100)
    assert scoring.delivery(timing(4, 0.5))["score"] == round(0.35 * 0 + 0.35 * 30 + 0.20 * 100 + 0.10 * 100)
    assert scoring.delivery(timing(6, 0.6))["score"] == round(0.35 * 0 + 0.35 * 15 + 0.20 * 100 + 0.10 * 100)
    assert scoring.delivery(timing(0, 0.8))["score"] == round(0.35 * 100 + 0.35 * 0 + 0.20 * 100 + 0.10 * 100)
    # a short answer: pace ignored, its weight redistributed over the rest
    short = scoring.delivery([{"text": "yes I have", "durationSec": 3, "speechMetrics": {
        "longPauseCount": 0, "longPausesPerMin": 0, "silenceRatio": 0.2, "answerSec": 4}}])
    assert short["wpm"] is None and short["score"] == 100
    # without timing data (an older client) the pause and silence components are left out
    untimed = scoring.delivery([{"text": "word " * 130, "durationSec": 60}])
    assert untimed["score"] == 100 and untimed["longPausesPerMin"] is None and untimed["silenceRatio"] is None


def _entry(idx, conf=60, presence=None, visuals=(), answer_type="good", skipped=False, turns=None, **flags):
    turn = {"text": "word " * 120, "durationSec": 60, "speechMetrics": {"longPauseCount": 0, "longPausesPerMin": 0,
                                                                        "silenceRatio": 0.1, "answerSec": 60}}
    return {"qIdx": idx, "source": "speech", "skipped": skipped, "text": turn["text"], "answerType": answer_type,
            "scores": {"technical": 80, "clarity": 70, "confidence": conf}, "wpm": 120, "fillerCount": 0,
            "turnAnswers": [turn], "deliveryTurns": [] if skipped else (turns if turns is not None else [turn]),
            "presence": presence, "visuals": list(visuals), **flags}


def test_presence_and_the_confidence_formula():
    assert scoring.presence(VISUAL) == 0.35 * 70 + 0.25 * 80 + 0.20 * 90 + 0.20 * 80
    assert scoring.presence({**VISUAL, "framesAnalysed": 9}) is None
    assert scoring.combine_confidence(50, 80, 70) == round(0.4 * 50 + 0.4 * 80 + 0.2 * 70)  # 40 / 40 / 20
    assert scoring.combine_confidence(50, None, 70) == round(0.65 * 50 + 0.35 * 70)  # no visual data: 65 / 35
    qs = [{"idx": 0, "category": "technical"}, {"idx": 1, "category": "behavioural"}]
    p = scoring.presence(VISUAL)
    qs = qs + [{"idx": 2, "category": "technical"}]
    b = scoring.confidence_breakdown(qs, [_entry(0, presence=p, visuals=[VISUAL]), _entry(2, presence=p, visuals=[VISUAL]),
                                          {"qIdx": 1, "source": "text", "skipped": False, "scores": {"technical": 50}}])
    assert b["delivery"]["score"] == 100 and b["language"] == 60 and b["presence"]["attentionOnScreenPct"] == 70
    assert b["confidence"] == round(0.4 * 100 + 0.4 * p + 0.2 * 60) and b["answeredQuestions"] == 2
    assert sorted(b["perQuestion"]) == [0, 2]  # the typed answer is not part of Confidence


def test_language_is_capped_for_dont_know_and_non_answers():
    assert scoring.question_language(_entry(0, conf=80, answer_type="dont_know")) == 25
    assert scoring.question_language(_entry(0, conf=80, answer_type="non_answer")) == 25
    assert scoring.question_language(_entry(0, conf=10, answer_type="dont_know")) == 10
    assert scoring.question_language(_entry(0, conf=80, answer_type="partial", dontKnow=True)) == 25
    assert scoring.question_language(_entry(0, conf=80)) == 80


def test_skipped_questions_are_excluded_from_confidence_and_fewer_than_2_answers_give_none():
    qs = [{"idx": i, "category": "technical"} for i in range(4)]
    per = round(0.65 * 100 + 0.35 * 80)
    two = scoring.confidence_breakdown(qs[:2], [_entry(0, conf=80), _entry(1, conf=80)])
    with_skips = scoring.confidence_breakdown(qs, [_entry(0, conf=80), _entry(1, conf=80), _entry(2, skipped=True),
                                                   {"qIdx": 3, "skipped": True}])
    assert two["confidence"] == per and with_skips["confidence"] == per  # skipped questions do not lower it
    assert with_skips["answeredQuestions"] == 2 and sorted(with_skips["perQuestion"]) == [0, 1]
    one = scoring.confidence_breakdown(qs, [_entry(0, conf=80), _entry(1, skipped=True), _entry(2, skipped=True)])
    assert one["confidence"] is None and one["answeredQuestions"] == 1  # not enough answers
    assert one["delivery"]["score"] == 100  # the parts are still shown
    non = scoring.confidence_breakdown(qs[:2], [_entry(0, conf=80), _entry(1, conf=10, answer_type="non_answer", noClearAnswer=True)])
    assert non["confidence"] is None and non["answeredQuestions"] == 1  # a non-answer is not an answered question
    assert scoring.confidence_breakdown(qs[:1], [_entry(0, skipped=True)])["confidence"] is None  # nothing spoken


def test_the_overall_total_averages_the_available_categories_without_confidence():
    qs = [{"idx": 0, "category": "technical"}, {"idx": 1, "category": "technical"}]
    entries = [_entry(0, conf=80), _entry(1, skipped=True)]
    entries[1]["scores"] = {"technical": 0, "clarity": 0}
    totals = scoring.overall(qs, entries, "video")
    assert totals["confidence"] is None
    available = [totals[k] for k in ("technical", "communication", "problemSolving") if totals[k] is not None]
    assert totals["total"] == round(sum(available) / len(available))


async def test_the_report_gets_the_confidence_breakdown_overall_and_per_question(env):
    data = await new_interview(env, mode="video")
    sid = data["id"]
    for i in range(2):  # two answered questions (at least 2 are needed for Confidence)
        await start(env, sid, i)
        env.now.advance(60)
        env.provider.push(smart)
        await answer(env, sid, i, "um I built the cache " + "word " * 115, source="speech", durationSec=60,
                     visualMetrics=VISUAL, speechMetrics=PAUSES)
    env.provider.push(smart)
    done = (await env.call("POST", f"/api/interview/sessions/{sid}/complete")).json()["data"]
    b = done["confidenceBreakdown"]
    assert set(b) == {"confidence", "delivery", "presence", "language", "answeredQuestions"}
    assert b["answeredQuestions"] == 2  # questions 3-7 were skipped: excluded from Confidence
    q0, q1 = (done["questions"][i]["evaluation"]["confidenceParts"] for i in (0, 1))
    assert b["confidence"] == round((q0["confidence"] + q1["confidence"]) / 2) == done["overall"]["confidence"]
    assert b["delivery"]["longPausesPerMin"] == 2 and b["delivery"]["silenceRatio"] == 0.45 and b["delivery"]["wpm"] == 120
    assert b["presence"]["uprightCenteredPct"] == 80 and b["presence"]["calibrated"] is True and b["language"] == 70
    assert q0["language"] == 70 and q0["presence"]["score"] == round(scoring.presence(VISUAL))
    assert done["questions"][2]["evaluation"].get("confidenceParts") is None  # skipped: no Confidence part
    assert done["visual"]["attentionOnScreenPct"] == 70 and "eyeContactPct" not in json.dumps(done)


async def test_with_fewer_than_2_answered_questions_confidence_is_null(env):
    data = await new_interview(env, mode="video")
    sid = data["id"]
    await start(env, sid, 0)
    env.now.advance(60)
    env.provider.push(smart)
    await answer(env, sid, 0, "um I built the cache " + "word " * 115, source="speech", durationSec=60, speechMetrics=PAUSES)
    env.provider.push(smart)
    done = (await env.call("POST", f"/api/interview/sessions/{sid}/complete")).json()["data"]
    assert done["overall"]["confidence"] is None and done["confidenceBreakdown"]["confidence"] is None
    assert done["confidenceBreakdown"]["answeredQuestions"] == 1
    others = [done["overall"][k] for k in ("technical", "communication", "problemSolving")]
    assert done["overall"]["total"] == round(sum(others) / 3)  # averaged without Confidence


# ── the candidate asks the interviewer; time-up transitions; report and question checks ──────────────────────
REPLY = "A hook is a function that lets a component use React features such as state."


async def test_a_candidate_question_gets_a_brief_reply_then_the_question_again_and_is_not_scored(env):
    data = await new_interview(env, mode="video")
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(typed("candidate_question", follow=REPLY, covered=0))
    step = (await answer(env, sid, 0, "What do you mean by a hook, is that what you're asking?", source="speech")).json()["data"]
    question_text = data["questions"][0]["text"]
    assert step == {"next": "reply", "prompt": f"{REPLY} {question_text}", "qIdx": 0, "turn": 1}
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evaluation"] is None and q["turns"][0]["answer"]["candidateQuestion"] is True
    assert q["candidateQuestions"] == 1 and sessions._followups(q) == 0  # not a follow-up
    await start(env, sid, 0, turn=1)
    env.provider.push(typed("candidate_question", follow="It means a reusable function.", covered=0))
    step = (await answer(env, sid, 0, "Is that like a component?", source="speech", turn=1)).json()["data"]
    assert step["next"] == "reply" and step["prompt"].endswith(question_text)  # the re-ask is the question, not the reply
    await start(env, sid, 0, turn=2)
    env.provider.push(typed("candidate_question", follow="Another short reply.", covered=0))
    step = (await answer(env, sid, 0, "And what about classes?", source="speech", turn=2)).json()["data"]
    assert step["prompt"] == f"{sessions.STAY_WITH_QUESTION} {question_text}"  # at most 2 replies per question
    await start(env, sid, 0, turn=3)
    env.provider.push(smart)
    await answer(env, sid, 0, "I would use the state hook to keep the form values in my booking component", source="speech", turn=3)
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    entry = sessions._scoring_entry(q)
    assert len(entry["deliveryTurns"]) == 1  # questions to the interviewer are not part of Delivery / Language



async def _three_candidate_questions(env):
    data = await new_interview(env)
    sid, text = data["id"], data["questions"][0]["text"]
    for t, reply in enumerate(("Reply one.", "Reply two.", "Reply three.")):
        await start(env, sid, 0, turn=t)
        env.provider.push(typed("candidate_question", follow=reply, covered=0))
        step = (await answer(env, sid, 0, f"Could you explain part {t}?", turn=t)).json()["data"]
    return sid, text, step


async def test_the_third_candidate_question_gets_stay_with_the_question_without_an_ai_reply(env):
    sid, text, step = await _three_candidate_questions(env)
    assert step == {"next": "reply", "prompt": f"{sessions.STAY_WITH_QUESTION} {text}", "qIdx": 0, "turn": 3}
    assert "Reply three." not in step["prompt"]  # no AI explanation
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["candidateQuestions"] == 3 and q["stayed"] is True


async def test_a_fourth_candidate_question_in_a_row_moves_on_kindly(env):
    sid, text, _ = await _three_candidate_questions(env)
    await start(env, sid, 0, turn=3)
    env.provider.push(typed("candidate_question", follow="Reply four.", covered=0))
    step = (await answer(env, sid, 0, "And one more question?", turn=3)).json()["data"]
    assert step["next"] == "question" and step["transition"] == sessions.STAY_MOVE_ON and step["qIdx"] == 1
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["status"] == "done" and q["evaluation"]["noClearAnswer"] is True and q["evaluation"]["scores"]["technical"] == 0


async def test_a_non_answer_after_stay_with_the_question_moves_on_at_once(env):
    sid, text, _ = await _three_candidate_questions(env)
    await start(env, sid, 0, turn=3)
    env.provider.push(typed("non_answer", covered=0))
    step = (await answer(env, sid, 0, "hmm okay sure", turn=3)).json()["data"]
    assert step["next"] == "question" and step["transition"] == sessions.STAY_MOVE_ON  # no "could you answer" first


async def test_no_letters_after_stay_with_the_question_moves_on_without_an_llm_call(env):
    sid, text, _ = await _three_candidate_questions(env)
    await start(env, sid, 0, turn=3)
    calls = len(env.provider.requests)
    step = (await answer(env, sid, 0, "...", turn=3)).json()["data"]
    assert step["next"] == "question" and step["transition"] == sessions.STAY_MOVE_ON
    assert len(env.provider.requests) == calls


async def test_a_real_answer_after_stay_with_the_question_is_evaluated_normally(env):
    sid, text, _ = await _three_candidate_questions(env)
    await start(env, sid, 0, turn=3)
    env.provider.push(smart)
    await answer(env, sid, 0, SECRET_ANSWER * 2, turn=3)
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evaluation"]["noClearAnswer"] is False and "stayed" not in q

async def test_a_mixed_answer_is_answered_and_evaluated_and_replies_never_leak_points(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(typed("candidate_question", follow=REPLY, covered=2, containsAnswer=True))
    step = (await answer(env, sid, 0, "I'd use state for it, but do you mean the React hook?")).json()["data"]
    assert step["next"] == "reply"
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evaluation"]["coveredPoints"] and not q["turns"][0]["answer"].get("candidateQuestion")  # evaluated

    def leaks(request):
        expected = data_section(request.prompt, "expected_points")
        return eval_answer(request, answer_type="candidate_question", follow=f"It's about {expected[0]}.")
    await start(env, sid, 0, turn=1)
    env.provider.push(leaks, leaks)
    step = (await answer(env, sid, 0, "Sorry, what is that exactly?", turn=1)).json()["data"]
    assert "named or repeated an expected point" in env.provider.requests[-1].prompt
    assert step["prompt"].startswith(sessions.STAY_WITH_QUESTION) or not any(
        p in step["prompt"] for p in q["expectedPoints"])  # the leaking reply was dropped


def test_reply_and_report_and_greeting_checks():
    ctx = {"answers_text": "", "expected": EXPECTED}
    long = "One. Two. Three sentences here."
    assert check(ev(answerType="candidate_question", followUp=long, transition="Okay."), schema=TurnEvaluation, **ctx) == ["reply_too_long"]
    assert check(ev(answerType="candidate_question", followUp="It means X. Does that help?", transition="Okay."),
                 schema=TurnEvaluation, **ctx) == []
    report = lambda strengths: {"summary": "Good.", "strengths": strengths, "improvements": ["a", "b", "c"]}  # noqa: E731
    assert check(report(["Your technical score was 80"]), schema=schemas.InterviewReport) == ["strength_mentions_metrics"]
    assert check(report(["Covered 75% of the points"]), schema=schemas.InterviewReport) == ["strength_mentions_metrics"]
    assert check(report(["Explains trade-offs clearly — weighed caching against indexing"]), schema=schemas.InterviewReport) == []
    assert check(report(["a", "b", "c", "d", "e"]), schema=schemas.InterviewReport) != []  # 1-4 strengths
    plan = lambda text: {"plan": [{"category": c, "topic": f"t{i}"} for i, c in enumerate(cfg.STRUCTURE)],  # noqa: E731
                         "question": {"text": text, "expectedPoints": points(7)}}
    assert check(plan("Hi there, welcome! Tell me about a project you enjoyed building?"), schema=schemas.InterviewPlan) == ["question_greeting"]
    assert check(plan("Tell me about a project you enjoyed building recently?"), schema=schemas.InterviewPlan) == []


async def test_a_greeting_in_question_1_is_retried(env):
    env.provider.push(lambda r: plan_answer(r, repeat="Hello and welcome! Tell me about a project you enjoyed?"), smart)
    res = await env.call("POST", "/api/interview/sessions", body={"roleId": WEB, "mode": "text"})
    assert res.status_code == 201
    assert "greeted or welcomed" in env.provider.requests[-1].prompt
    assert not schemas.is_greeting(res.json()["data"]["questions"][0]["text"])


async def test_the_answer_timer_running_out_moves_on_with_a_time_up_line_never_repeated(env):
    data = await new_interview(env)
    sid = data["id"]
    lines = []
    for i in range(3):
        await start(env, sid, i)
        env.now.advance(120)  # the answer timer ran out (auto-submit at 0)
        env.provider.push(probing())  # the model would still like to probe
        step = (await answer(env, sid, i)).json()["data"]
        assert step["next"] == "question" and step["transition"] in sessions.TIME_UP_TRANSITIONS
        lines.append(step["transition"])
    assert len(set(lines)) == 3  # never the same time-up line twice in one interview
    await start(env, sid, 3)
    env.now.advance(30)  # answered in time → a normal transition
    env.provider.push(smart)
    assert (await answer(env, sid, 3)).json()["data"]["transition"] not in sessions.TIME_UP_TRANSITIONS


async def test_a_candidate_question_when_time_runs_out_gets_the_reply_then_the_time_up_line(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.now.advance(120)
    env.provider.push(typed("candidate_question", follow=REPLY, covered=0))
    step = (await answer(env, sid, 0, "What do you mean by a hook?")).json()["data"]
    assert step["next"] == "question"
    assert step["transition"] == f"{REPLY} {sessions.TIME_UP_TRANSITIONS[0]}"


# ── busy interviewer: turn budget, save before the call, fallback model, never a 500 ───────────────────────────
async def test_an_overloaded_llm_is_interviewer_busy_and_the_answer_was_saved_first(env, monkeypatch):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    seen = {}
    original = generation.evaluate

    async def overloaded(*args, **kwargs):
        doc = await env.db.interview_sessions.find_one({})
        seen["answer"] = doc["questions"][0]["turns"][0]["answer"]["text"]
        seen["status"] = doc["questions"][0]["evalStatus"]
        raise llm_errors.LLMUnavailable()
    monkeypatch.setattr(generation, "evaluate", overloaded)
    res = await answer(env, sid, 0, "My saved answer about caching layers in the booking project")
    assert res.status_code == 503 and res.json()["code"] == "INTERVIEWER_BUSY" and res.json()["retryAfterSec"] == 10
    assert res.headers["Retry-After"] == "10"
    assert seen == {"answer": "My saved answer about caching layers in the booking project", "status": "pending"}  # before the call
    q = (await env.db.interview_sessions.find_one({}))["questions"][0]
    assert q["evalStatus"] == "failed" and q["turns"][0]["answer"]["text"].startswith("My saved answer")
    monkeypatch.setattr(generation, "evaluate", original)
    env.provider.push(smart)  # retry after busy: the saved answer (posted again) is evaluated
    retried = await answer(env, sid, 0, "My saved answer about caching layers in the booking project")
    assert retried.status_code == 200 and retried.json()["data"]["next"] == "question"


async def test_the_turn_budget_returns_busy_quickly(env, monkeypatch):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    monkeypatch.setattr(settings, "TURN_LLM_BUDGET_S", 0.2)

    async def slow(*args, **kwargs):
        await asyncio.sleep(5)
    monkeypatch.setattr(generation, "evaluate", slow)
    began = time.perf_counter()
    res = await answer(env, sid, 0)
    assert time.perf_counter() - began < 2
    assert (res.status_code, res.json()["code"], res.json()["retryAfterSec"]) == (503, "INTERVIEWER_BUSY", 5)
    assert (await env.db.interview_sessions.find_one({}))["questions"][0]["evalStatus"] == "failed"


async def test_rate_limits_and_timeouts_are_busy_but_a_daily_limit_is_not(env, monkeypatch):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    for exc, expected in ((llm_errors.LLMRateLimited(retry_after=30), ("INTERVIEWER_BUSY", 30)),
                          (llm_errors.LLMTimeout(), ("INTERVIEWER_BUSY", 5)),
                          (llm_errors.LLMRateLimited(retry_after=6 * 3600), ("LLM_RATE_LIMITED", 6 * 3600))):
        async def fail(*args, _exc=exc, **kwargs):
            raise _exc
        monkeypatch.setattr(generation, "evaluate", fail)
        res = await answer(env, sid, 0)
        assert (res.json()["code"], res.json()["retryAfterSeconds"]) == expected


async def test_an_unexpected_ai_side_error_is_never_a_500(env, monkeypatch):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)

    async def broken(*args, **kwargs):
        raise ValueError("unexpected provider body")
    monkeypatch.setattr(generation, "evaluate", broken)
    res = await answer(env, sid, 0)
    assert res.status_code == 503 and res.json()["code"] == "INTERVIEWER_BUSY"
    # a lazily written next question that fails is busy too (not a 500)
    monkeypatch.setattr(generation, "next_question", broken)
    await answer(env, sid, 0, "", skipped=True)
    res = await start(env, sid, 1)
    assert res.status_code == 503 and res.json()["code"] == "INTERVIEWER_BUSY"


async def test_a_200_with_an_unreadable_body_is_a_provider_error():
    from app.services.llm.providers.base import LLMRequest
    from app.services.llm.providers.gemini import GeminiProvider
    transport = httpx.MockTransport(lambda request: httpx.Response(200, text="<html>overloaded</html>"))
    provider = GeminiProvider("k", "m", "http://gemini.test", client=httpx.AsyncClient(transport=transport))
    with pytest.raises(ProviderError) as caught:
        await provider.generate(LLMRequest(system="s", prompt="p", max_output_tokens=10), 5)
    assert caught.value.status == 502 and caught.value.retryable


async def test_the_fallback_model_is_tried_once_and_recorded(real_db, monkeypatch):  # noqa: F811
    for name, value in {"LLM_RPM": 1000, "LLM_TPM": 10_000_000, "LLM_RPD": 10_000}.items():
        monkeypatch.setattr(settings, name, value)
    await llm_client.ensure_llm_indexes(real_db)
    primary = FakeProvider(model="primary-model").push(ProviderError(503, retryable=False))
    fallback = FakeProvider(model="fallback-model").push("plain answer from the fallback")
    client = LLMClient(primary, db=real_db, fallback=fallback, sleep=lambda s: asyncio.sleep(0))
    result = await client.generate_text("interview_report", "interview_report", user_id="u1",
                                        values={"interview": "{}", "results": "[]"})
    assert result.text == "plain answer from the fallback" and len(fallback.requests) == 1
    record = await real_db.llm_usage.find_one({})
    assert record["model"] == "fallback-model" and record["status"] == "ok"
    primary.push(ProviderError(503, retryable=False))
    fallback.push(ProviderError(503, retryable=False))
    with pytest.raises(llm_errors.LLMUnavailable):  # a different request (no cache hit)
        await client.generate_text("interview_report", "interview_report", user_id="u2", values={"interview": "{}", "results": "[1]"})
    assert len(fallback.requests) == 2  # once per call, never more
    without = LLMClient(FakeProvider().push(ProviderError(503, retryable=False)), db=real_db, sleep=lambda s: asyncio.sleep(0))
    with pytest.raises(llm_errors.LLMUnavailable):  # no fallback configured (the default)
        await without.generate_text("interview_report", "interview_report", user_id="u3", values={"interview": "{}", "results": "[2]"})
    assert settings.LLM_FALLBACK_MODEL == "" or isinstance(settings.LLM_FALLBACK_MODEL, str)


async def test_account_deletion_removes_interviews_and_user_linked_llm_records_only(env):
    """Audit 2026-12-05 batch 1: interviews, LLM cache, usage and the user's quota counters go; another user's stay."""
    from app.services.llm import cache as llm_cache
    db = env.db
    for user in (USER, OTHER):
        ref = llm_cache.user_ref(user)
        await db.interview_sessions.insert_one(_done(user, "esco:web", "Web Developer", 50, 1))
        await db.llm_cache.insert_one({"user_ref": ref, "key": f"k-{user}", "value": "x"})
        await db.llm_usage.insert_one({"user_ref": ref, "feature": "interview_plan"})
        await db.llm_limits.insert_one({"_id": f"user:{ref}:2026-12-05", "count": 4})
    await db.llm_limits.insert_one({"_id": "rpd:2026-12-05", "count": 40})
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        res = await c.delete(f"/internal/users/{USER}/interviews", headers={"X-Internal-Key": settings.INTERNAL_API_KEY})
        again = await c.delete(f"/internal/users/{USER}/interviews", headers={"X-Internal-Key": settings.INTERNAL_API_KEY})
    assert res.json()["data"] == {"deleted": 1, "llm_cache": 1, "llm_usage": 1, "llm_limits": 1, "limit_resets": 0}
    assert again.json()["data"] == {"deleted": 0, "llm_cache": 0, "llm_usage": 0, "llm_limits": 0, "limit_resets": 0}
    ref, other = llm_cache.user_ref(USER), llm_cache.user_ref(OTHER)
    assert await db.interview_sessions.count_documents({"userId": USER}) == 0
    assert await db.llm_cache.count_documents({"user_ref": ref}) == 0 and await db.llm_usage.count_documents({"user_ref": ref}) == 0
    assert await db.interview_sessions.count_documents({"userId": OTHER}) == 1
    assert await db.llm_cache.count_documents({"user_ref": other}) == 1 and await db.llm_usage.count_documents({"user_ref": other}) == 1
    assert await db.llm_limits.count_documents({"_id": {"$regex": f"^user:{other}:"}}) == 1
    assert await db.llm_limits.count_documents({"_id": "rpd:2026-12-05"}) == 1


# ── audit 2026-12-05 M1: per-user limits on the Asia/Karachi day, per-key counters on the Pacific day ─────────────
async def test_user_quota_is_on_the_karachi_day_and_messages_give_pakistan_reset_times(env, monkeypatch):
    from app.services.llm import errors as llm_err, limits
    now = datetime(2026, 12, 5, 20, 0, tzinfo=timezone.utc)  # Karachi 6 Dec · Pacific 5 Dec
    await limits.acquire(env.db, "refA", 10, now)
    ids = {d["_id"] async for d in env.db.llm_limits.find({}, {"_id": 1})}
    assert "user:refA:2026-12-06" in ids and "rpd:2026-12-05" in ids
    set_user_quota(monkeypatch, 1)
    with pytest.raises(llm_err.LLMQuotaExceeded) as err:
        await limits.acquire(env.db, "refA", 10, now)
    assert err.value.safe_message == "You have used today's AI assistance limit. It resets at 12:00 AM Pakistan time."
    assert err.value.retry_after == limits.seconds_to_karachi_midnight(now)
    assert limits.pacific_reset_in_pakistan(now) == "1:00 PM"


async def test_the_daily_interview_limit_message_gives_the_reset_time(env, monkeypatch):
    monkeypatch.setattr(settings, "INTERVIEW_LIMITS_ENABLED", True)
    for _ in range(3):
        s = await new_interview(env, role=CLOUD)
        await env.call("POST", f"/api/interview/sessions/{s['id']}/abandon")
    limited = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
    assert limited.json()["message"] == "You have used today's 3 mock interviews. The limit resets at 12:00 AM Pakistan time."


# ── Module 10 admin panel: internal stats and LLM status / usage (X-Internal-Key; never a key value) ────────────
async def test_admin_interview_stats_and_llm_status_need_the_key_and_never_expose_a_key(env, monkeypatch):
    monkeypatch.setattr(settings, "GEMINI_API_KEY_INTERVIEW", "secret-test-key-value-123")
    for status_ in ("completed", "completed", "abandoned", "in_progress"):
        await env.db.interview_sessions.insert_one({"userId": USER, "status": status_})
    key = {"X-Internal-Key": settings.INTERNAL_API_KEY}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        assert (await c.get("/internal/stats/interviews")).status_code == 401
        assert (await c.get("/internal/llm/status")).status_code == 401
        stats = (await c.get("/internal/stats/interviews", headers=key)).json()["data"]
        status_res = await c.get("/internal/llm/status", headers=key)
        usage_res = await c.get("/internal/llm/usage", headers=key)
    assert stats == {"total": 4, "completed": 2, "inProgress": 1, "abandoned": 1, "expired": 0}
    data = status_res.json()["data"]
    assert "secret-test-key-value-123" not in status_res.text and "secret" not in status_res.text
    assert set(data["today_by_profile"]) == {"interview"} and set(data["minute_by_profile"]) == {"interview"}
    assert data["minute_by_profile"]["interview"]["limit"] >= 1 and data["user_quota_hits_today"] == 0
    assert data["limits"]["daily_limits_enabled"] is True and data["limits"]["user_daily_quota"] == 1000  # the test quota
    assert usage_res.status_code == 200 and isinstance(usage_res.json()["data"], list)


# ── Module 10 batch 3: admin Interviews page (internal routes, X-Internal-Key) ───────────────────────────────────
async def internal(method, path, params=None, key=True):
    headers = {"X-Internal-Key": settings.INTERNAL_API_KEY} if key else {}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        return await c.request(method, path, params=params, headers=headers)


async def full_interview(env, role=WEB):
    data = await new_interview(env, role=role)
    sid = data["id"]
    for i in range(len(data["questions"])):
        await start(env, sid, i)
        env.now.advance(60)
        env.provider.push(smart)
        await answer(env, sid, i)
    env.provider.push(smart)
    assert (await env.call("POST", f"/api/interview/sessions/{sid}/complete")).status_code == 200
    return sid


def stored(user, role, status, created, total=None, **extra):
    return {"userId": user, "roleId": role, "roleTitle": role.split(":")[1].replace("-", " ").title(),
            "mode": "text", "status": status, "createdAt": created, "completedAt": created if status == "completed" else None,
            "overall": {"total": total} if total is not None else None, "questions": [{"idx": 0, "turns": []}],
            "plan": [{"category": "technical", "topic": "PRIVATE PLAN TOPIC"}], **extra}


async def test_admin_interview_routes_need_the_internal_key(env):
    for method, path in (("GET", "/internal/admin/interviews/overview"), ("GET", "/internal/admin/interviews"),
                         ("GET", f"/internal/admin/interviews/{'a' * 24}"), ("POST", f"/internal/admin/interviews/{'a' * 24}/end"),
                         ("POST", f"/internal/admin/users/{USER}/interview-limit/reset")):
        assert (await internal(method, path, key=False)).status_code == 401, path


async def test_admin_overview_counts_averages_and_ai_busy_events(env):
    at = env.now()
    day = sessions.karachi_day_start(at)
    await env.db.interview_sessions.insert_many([
        stored(USER, WEB, "completed", at - timedelta(minutes=5), 80),
        stored(OTHER, WEB, "completed", day - timedelta(days=2), 60),
        stored(USER, CLOUD, "completed", day - timedelta(days=30), 50),  # old: in the average, not in 7 days
        stored(USER, CLOUD, "abandoned", at - timedelta(minutes=1)),
        stored(OTHER, CLOUD, "in_progress", at - timedelta(hours=5)),  # stuck (older than EXPIRY_HOURS)
    ])
    await env.db.error_logs.insert_many([
        {"errorType": "INTERVIEWER_BUSY", "timestamp": at - timedelta(minutes=2), "message": "Interviewer busy: cause=x count=3 (since the last entry)"},
        {"errorType": "INTERVIEWER_BUSY", "timestamp": day - timedelta(days=3), "message": "Interviewer busy: cause=y count=2 (since the last entry)"},
        {"errorType": "OTHER", "timestamp": at, "message": "count=9"},
    ])
    data = (await internal("GET", "/internal/admin/interviews/overview")).json()["data"]
    assert data["last7Days"] == 4 and data["last7DaysByStatus"] == {"completed": 2, "abandoned": 1, "expired": 0, "inProgress": 1}
    assert data["today"] == sum(1 for t in (at - timedelta(minutes=5), at - timedelta(minutes=1), at - timedelta(hours=5)) if t >= day)
    by_role = {c["roleId"]: c for c in data["averageByCareer"]}
    assert by_role[WEB]["averageTotal"] == 70.0 and by_role[WEB]["completed"] == 2 and by_role[CLOUD]["averageTotal"] == 50.0
    assert data["aiBusy"] == {"today": 3, "last7Days": 5} and data["stuckInProgress"] == 1
    assert "PRIVATE PLAN TOPIC" not in json.dumps(data)


async def test_admin_list_filters_and_pages(env):
    at = env.now()
    await env.db.interview_sessions.insert_many(
        [stored(USER, WEB, "completed", at - timedelta(days=i), 70 + i) for i in range(5)]
        + [stored(OTHER, CLOUD, "abandoned", at - timedelta(hours=1)), stored(OTHER, WEB, "in_progress", at - timedelta(hours=3))])
    get = lambda **p: internal("GET", "/internal/admin/interviews", params=p)  # noqa: E731
    page1 = (await get(limit=3)).json()["data"]
    assert (page1["total"], page1["pages"], len(page1["items"])) == (7, 3, 3)
    assert {c["roleId"] for c in page1["careers"]} == {WEB, CLOUD}
    page3 = (await get(limit=3, page=3)).json()["data"]
    assert len(page3["items"]) == 1
    assert {i["id"] for i in page1["items"]}.isdisjoint({i["id"] for i in page3["items"]})
    assert (await get(userId=USER)).json()["data"]["total"] == 5
    assert (await get(roleId=CLOUD)).json()["data"]["total"] == 1
    stuck = (await get(status="in_progress")).json()["data"]["items"]
    assert len(stuck) == 1 and stuck[0]["stuck"] is True and stuck[0]["userId"] == OTHER
    local_day = (at + timedelta(hours=5)).strftime("%Y-%m-%d")  # today in Karachi
    assert (await get(**{"from": local_day})).json()["data"]["total"] == sum(
        1 for t in [at - timedelta(days=i) for i in range(5)] + [at - timedelta(hours=1), at - timedelta(hours=3)]
        if t >= sessions.karachi_day_start(at))
    assert (await get(**{"to": "2000-01-01"})).json()["data"]["total"] == 0
    item = page1["items"][0]
    assert set(item) == {"id", "userId", "roleId", "roleTitle", "mode", "status", "createdAt", "completedAt",
                         "total", "questionCount", "stuck", "endedByAdmin"}
    for bad in ({"userId": "x"}, {"roleId": "nope"}, {"status": "done"}, {"limit": 500}):
        assert (await get(**bad)).status_code == 422, bad
    assert (await get(**{"from": "yesterday"})).json()["code"] == "VALIDATION_ERROR"


async def test_admin_detail_has_answers_feedback_and_scores_but_never_the_private_fields(env):
    sid = await full_interview(env)
    doc = await env.db.interview_sessions.find_one({})
    assert doc["plan"] and doc["questions"][0]["expectedPoints"]  # they exist in the database
    res = await internal("GET", f"/internal/admin/interviews/{sid}")
    data = res.json()["data"]
    assert data["status"] == "completed" and data["overall"]["total"] == 67
    q = data["questions"][1]
    assert q["turns"][0]["answer"]["text"] and q["evaluation"]["feedback"] and q["evaluation"]["scores"]
    for private in ('"plan"', '"expectedPoints"', '"note"', '"notes"', '"avoidTexts"', '"promptRef"', '"promptRefs"',
                    '"topicBudgetSec"'):
        assert private not in res.text, private
    for slot in doc["plan"]:
        assert not slot.get("topic") or slot["topic"] not in res.text
    assert (await internal("GET", f"/internal/admin/interviews/{'b' * 24}")).status_code == 404
    assert (await internal("GET", "/internal/admin/interviews/not-an-id")).status_code == 404


async def test_admin_end_marks_a_stuck_interview_abandoned_without_a_score(env):
    data = await new_interview(env)
    res = await internal("POST", f"/internal/admin/interviews/{data['id']}/end")
    assert res.status_code == 200 and res.json()["data"]["status"] == "abandoned" and res.json()["data"]["endedByAdmin"] is True
    doc = await env.db.interview_sessions.find_one({})
    assert doc["status"] == "abandoned" and doc["overall"] is None and doc["report"] is None and doc["endedAt"]
    again = await internal("POST", f"/internal/admin/interviews/{data['id']}/end")
    assert (again.status_code, again.json()["code"]) == (409, "NOT_IN_PROGRESS")
    assert (await internal("POST", f"/internal/admin/interviews/{'c' * 24}/end")).status_code == 404
    await new_interview(env)  # the user can start a new one


async def test_admin_reset_daily_limit_resets_the_interview_count_and_the_ai_quota(env, monkeypatch):
    from app.services.llm import cache as llm_cache, limits
    monkeypatch.setattr(settings, "INTERVIEW_LIMITS_ENABLED", True)
    core_settings(monkeypatch, {"interview.maxPerDay": 1})
    s = await new_interview(env, role=CLOUD)
    await env.call("POST", f"/api/interview/sessions/{s['id']}/abandon")
    blocked = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
    assert blocked.json()["code"] == "INTERVIEW_DAILY_LIMIT"
    counter = limits.user_counter_id(llm_cache.user_ref(USER), env.now())
    assert (await env.db.llm_limits.find_one({"_id": counter}))["count"] >= 1
    other_counter = limits.user_counter_id(llm_cache.user_ref(OTHER), env.now())
    await env.db.llm_limits.insert_one({"_id": other_counter, "count": 5})
    res = (await internal("POST", f"/internal/admin/users/{USER}/interview-limit/reset")).json()["data"]
    assert res["interviewsCountedBefore"] == 1 and res["aiCallsUsedBefore"] >= 1
    assert await env.db.llm_limits.find_one({"_id": counter}) is None
    assert (await env.db.llm_limits.find_one({"_id": other_counter}))["count"] == 5  # other users untouched
    env.now.advance(1)
    await new_interview(env, role=CLOUD)  # allowed again today
    again = await env.call("POST", "/api/interview/sessions", body={"roleId": CLOUD, "mode": "text"})
    assert again.status_code in (409, 429)  # one in progress / the limit counts from the reset
    env.now.advance(14 * 3600)  # the next Karachi day: the reset no longer matters
    assert await sessions.day_count_filter(env.db, USER, env.now()) == {"$gte": sessions.karachi_day_start(env.now())}
    assert (await internal("POST", "/internal/admin/users/not-a-user/interview-limit/reset")).status_code == 422


async def test_the_user_ai_quota_follows_interviews_per_day(env, monkeypatch):
    from app.services.llm import errors as llm_err, limits
    monkeypatch.setattr(limits, "user_daily_quota", REAL_USER_DAILY_QUOTA)
    assert await limits.user_daily_quota() == 3 * 92 == 276  # Core unreachable → the default
    core_settings(monkeypatch, {"interview.maxPerDay": 2})
    assert await limits.user_daily_quota() == 184
    status_data = (await internal("GET", "/internal/llm/status")).json()["data"]
    assert status_data["limits"]["user_daily_quota"] == 184
    core_settings(monkeypatch, {"interview.maxPerDay": 1})
    now = datetime(2026, 12, 5, 8, 0, tzinfo=timezone.utc)
    await env.db.llm_limits.insert_one({"_id": limits.user_counter_id("refQ", now), "count": 91})
    await limits.acquire(env.db, "refQ", 10, now)  # call 92 of 92
    with pytest.raises(llm_err.LLMQuotaExceeded):
        await limits.acquire(env.db, "refQ", 10, now)
    core_settings(monkeypatch, {"interview.maxPerDay": 99})  # invalid → the default 3 → 276
    assert await limits.user_daily_quota() == 276
    await limits.acquire(env.db, "refQ", 10, now)


def test_an_old_quota_variable_is_ignored_with_a_warning(monkeypatch, caplog):
    from app import main
    monkeypatch.delenv("INTERVIEW_USER_DAILY_QUOTA", raising=False)
    assert main.warn_if_old_quota_variable() is False
    monkeypatch.setenv("INTERVIEW_USER_DAILY_QUOTA", "276")
    with caplog.at_level(logging.WARNING):
        assert main.warn_if_old_quota_variable() is True
    assert "INTERVIEW_USER_DAILY_QUOTA is ignored" in caplog.text


# ── INTERVIEW_BLOCK_PASTE: copied onto the session at creation; blocked attempts stored per turn, never scored ──────
async def test_block_paste_is_copied_at_creation_so_a_running_interview_never_changes(env, monkeypatch):
    assert settings.INTERVIEW_BLOCK_PASTE is True  # the default
    data = await new_interview(env)
    assert data["config"]["blockPaste"] is True
    assert (await env.db.interview_sessions.find_one({}))["blockPaste"] is True
    monkeypatch.setattr(settings, "INTERVIEW_BLOCK_PASTE", False)  # changed while the interview runs
    again = (await env.call("GET", f"/api/interview/sessions/{data['id']}")).json()["data"]
    assert again["config"]["blockPaste"] is True
    other = await new_interview(env, user=OTHER)  # a new session takes the new value
    assert other["config"]["blockPaste"] is False
    assert (await env.db.interview_sessions.find_one({"userId": OTHER}))["blockPaste"] is False


async def test_blocked_paste_attempts_are_stored_on_the_turn_shown_to_admin_and_never_scored(env):
    data = await new_interview(env)
    await start(env, data["id"], 0)
    env.provider.push(smart)
    res = await answer(env, data["id"], 0, pasteAttempts=2)
    assert res.status_code == 200, res.text
    doc = await env.db.interview_sessions.find_one({})
    assert doc["questions"][0]["turns"][0]["answer"]["pasteAttempts"] == 2
    assert "paste" not in env.provider.requests[-1].prompt.lower()  # never sent to the model, never scored
    view = await env.call("GET", f"/api/interview/sessions/{data['id']}")
    assert "pasteAttempts" not in view.text  # the candidate's own view does not show it
    detail = (await internal("GET", f"/internal/admin/interviews/{data['id']}")).json()["data"]
    assert detail["blockPaste"] is True and detail["pasteAttempts"] == 2 and detail["questions"][0]["pasteAttempts"] == 2
    assert all(q["pasteAttempts"] == 0 for q in detail["questions"][1:])
    bad = await answer(env, data["id"], 0, pasteAttempts=-1)
    assert bad.status_code == 422


async def test_with_paste_allowed_no_attempts_are_stored(env, monkeypatch):
    monkeypatch.setattr(settings, "INTERVIEW_BLOCK_PASTE", False)
    data = await new_interview(env)
    assert data["config"]["blockPaste"] is False
    await start(env, data["id"], 0)
    env.provider.push(smart)
    assert (await answer(env, data["id"], 0, pasteAttempts=3)).status_code == 200
    doc = await env.db.interview_sessions.find_one({})
    assert "pasteAttempts" not in doc["questions"][0]["turns"][0]["answer"]
    detail = (await internal("GET", f"/internal/admin/interviews/{data['id']}")).json()["data"]
    assert detail["blockPaste"] is False and detail["pasteAttempts"] == 0


async def test_old_sessions_without_block_paste_load_as_paste_allowed_and_continue(env):
    data = await new_interview(env)
    await env.db.interview_sessions.update_one({}, {"$unset": {"blockPaste": ""}})  # stored before the flag existed
    view = await env.call("GET", f"/api/interview/sessions/{data['id']}")
    assert view.status_code == 200 and view.json()["data"]["config"]["blockPaste"] is False
    await start(env, data["id"], 0)
    env.provider.push(smart)
    assert (await answer(env, data["id"], 0, pasteAttempts=1)).status_code == 200
    assert "pasteAttempts" not in (await env.db.interview_sessions.find_one({}))["questions"][0]["turns"][0]["answer"]
    detail = (await internal("GET", f"/internal/admin/interviews/{data['id']}")).json()["data"]
    assert detail["blockPaste"] is False and detail["pasteAttempts"] == 0
