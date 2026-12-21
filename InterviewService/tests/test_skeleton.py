"""InterviewService phase 1: /health, auth (no token, invalid, expired, unknown / inactive / revoked user, CoreServices
down → fail closed, short stale cache), AI consent (missing → 403), the copied LLM client with FakeProvider (valid
JSON, invalid → corrective retry → error, usage records in interview_db) and the missing interview key (503, no
fallback)."""

import json
import time
from datetime import datetime, timedelta, timezone

import httpx
import pytest
from jose import jwt
from pydantic import BaseModel

from app.config.settings import settings
from app.main import app
from app.services import core_client
from app.services.core_client import CoreUnavailable
from app.services.llm import client as llm_client
from app.services.llm.client import LLMClient, build_provider
from app.services.llm.errors import LLMInvalidOutput, LLMKeyMissing
from app.services.llm.providers.fake import FakeProvider
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture

USER = "64b000000000000000000001"
GOOD = {"exists": True, "isActive": True, "role": "JobSeeker", "passwordChangedAt": None, "aiConsent": True}


def token(user_id=USER, expires_in=3600, iat=None, secret=None):
    now = int(time.time())
    return jwt.encode({"userId": user_id, "iat": iat if iat is not None else now, "exp": now + expires_in},
                      secret or settings.JWT_SECRET, algorithm="HS256")


@pytest.fixture
def core(monkeypatch):
    """Stub of CoreServices' auth-state: set `core.state` (a dict) or `core.down = True`; counts calls."""
    class Stub:
        state = dict(GOOD)
        down = False
        calls = 0
    stub = Stub()

    async def fake(user_id):
        stub.calls += 1
        if stub.down:
            raise CoreUnavailable("ConnectError")
        return dict(stub.state)
    monkeypatch.setattr(core_client, "get_auth_state", fake)
    return stub


async def call(path, tok=None):
    headers = {"Authorization": f"Bearer {tok}"} if tok else {}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        return await c.get(path, headers=headers)


# ── health ────────────────────────────────────────────────────────────────────
async def test_health_reports_service_and_database(real_db):  # noqa: F811
    res = await call("/health")
    body = res.json()
    assert res.status_code == 200 and body["service"] == "interview" and body["database"] == "connected"
    assert body["llm"]["key_variable"] == "GEMINI_API_KEY_INTERVIEW" and body["llm"]["api_key_set"] is False
    assert res.headers["x-request-id"]
    assert "test-jwt-secret" not in res.text and "test-internal-key" not in res.text


async def test_request_id_is_kept_when_valid():
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        res = await c.get("/health", headers={"X-Request-Id": "abc12345-req"})
    assert res.headers["x-request-id"] == "abc12345-req"


# ── auth ──────────────────────────────────────────────────────────────────────
async def test_auth_failures(core):
    assert (await call("/api/interview/status")).json()["code"] == "NO_TOKEN"
    assert (await call("/api/interview/status", "not-a-jwt")).json()["code"] == "TOKEN_INVALID"
    assert (await call("/api/interview/status", token(secret="another-secret"))).json()["code"] == "TOKEN_INVALID"
    expired = await call("/api/interview/status", token(expires_in=-10))
    assert (expired.status_code, expired.json()["code"]) == (401, "TOKEN_EXPIRED")
    assert core.calls == 0  # bad tokens never reach CoreServices


@pytest.mark.parametrize("state, status, code", [
    ({"exists": False}, 401, "USER_NOT_FOUND"),
    ({**GOOD, "isActive": False}, 403, "ACCOUNT_DEACTIVATED"),
    ({**GOOD, "passwordChangedAt": (datetime.now(timezone.utc) + timedelta(minutes=5)).isoformat()}, 401, "TOKEN_REVOKED"),
])
async def test_live_user_state_is_checked(core, state, status, code):
    core.state = state
    res = await call("/api/interview/status", token())
    assert (res.status_code, res.json()["code"]) == (status, code)


async def test_core_down_fails_closed(core):
    core.down = True
    res = await call("/api/interview/status", token())
    assert (res.status_code, res.json()["code"]) == (503, "AUTH_UNAVAILABLE")


async def test_a_fresh_cached_state_is_reused(core):
    assert (await call("/api/interview/status", token())).status_code == 200
    core.down = True
    assert (await call("/api/interview/status", token())).status_code == 200  # within AUTH_CACHE_TTL_SECONDS
    assert core.calls == 1


# ── consent ───────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("state", [{**GOOD, "aiConsent": False}, {k: v for k, v in GOOD.items() if k != "aiConsent"}])
async def test_missing_ai_consent_is_403(core, state):
    core.state = state
    res = await call("/api/interview/status", token())
    assert (res.status_code, res.json()["code"]) == (403, "AI_CONSENT_REQUIRED")


async def test_signed_in_with_consent(core, monkeypatch):
    res = await call("/api/interview/status", token())
    assert res.status_code == 200 and res.json()["data"] == {"available": False}  # no interview key in tests
    monkeypatch.setattr(settings, "GEMINI_API_KEY_INTERVIEW", "test-key-not-real")
    assert (await call("/api/interview/status", token())).json()["data"] == {"available": True}


# ── LLM client (copied from AIServices) ───────────────────────────────────────
class Answer(BaseModel):
    ok: bool
    word: str


@pytest.fixture
async def fake(real_db, monkeypatch):  # noqa: F811
    for name, value in {"LLM_RPM": 100, "LLM_TPM": 10_000_000, "LLM_RPD": 1000}.items():
        monkeypatch.setattr(settings, name, value)
    from app.services.llm import limits

    async def quota():
        return 50
    monkeypatch.setattr(limits, "user_daily_quota", quota)
    await llm_client.ensure_llm_indexes(real_db)
    provider = FakeProvider()
    llm_client.use_llm_client(LLMClient(provider, db=real_db))
    return provider


async def test_generate_json_valid_and_recorded(fake, real_db):  # noqa: F811
    fake.push(json.dumps({"ok": True, "word": "blue"}))
    out = await llm_client.get_llm_client().generate_json("interview_smoke", "system_base", Answer, user_id=USER)
    assert out.data.word == "blue" and out.attempts == 1
    doc = await real_db["llm_usage"].find_one({"feature": "interview_smoke"})
    assert doc["status"] == "ok" and doc["key_profile"] == "interview" and doc["user_ref"] != USER


async def test_generate_json_invalid_gets_one_corrective_retry_then_an_error(fake, real_db):  # noqa: F811
    fake.push("not json", json.dumps({"ok": True, "word": "fixed"}))
    out = await llm_client.get_llm_client().generate_json("interview_smoke", "system_base", Answer, user_id=USER, use_cache=False)
    assert out.data.word == "fixed" and len(fake.requests) == 2 and "Your previous answer was rejected" in fake.requests[1].prompt
    fake.push("still not json", json.dumps({"wrong": 1}))
    with pytest.raises(LLMInvalidOutput):
        await llm_client.get_llm_client().generate_json("interview_other", "system_base", Answer, user_id=USER, use_cache=False)
    statuses = [d["status"] async for d in real_db["llm_usage"].find({}, {"status": 1}).sort("at", 1)]
    assert statuses == ["ok", "invalid_output"]


async def test_missing_interview_key_is_503_without_fallback(real_db, monkeypatch):  # noqa: F811
    monkeypatch.setattr(settings, "GEMINI_API_KEY_INTERVIEW", "")
    llm_client.use_llm_client(None)
    client = llm_client.get_llm_client()
    client._db = real_db
    assert build_provider() is None
    with pytest.raises(LLMKeyMissing) as err:
        await client.generate_json("interview_smoke", "system_base", Answer, user_id=USER)
    assert (err.value.status, err.value.code) == (503, "INTERVIEW_KEY_MISSING")
    assert (await real_db["llm_usage"].find_one({}))["status"] == "key_missing"
    monkeypatch.setattr(settings, "LLM_ENABLED", False)  # switched off → disabled, not "key missing"
    llm_client.use_llm_client(None)
    from app.services.llm.errors import LLMDisabled
    with pytest.raises(LLMDisabled):
        await llm_client.get_llm_client().generate_json("interview_smoke", "system_base", Answer, user_id=USER)


def test_the_key_is_used_only_from_its_own_variable(monkeypatch):
    from app.services.llm.providers.gemini import GeminiProvider
    monkeypatch.setattr(settings, "GEMINI_API_KEY_INTERVIEW", "interview-key-not-real")
    provider = build_provider()
    assert isinstance(provider, GeminiProvider) and provider._key == "interview-key-not-real"
    assert "interview-key-not-real" not in json.dumps(LLMClient(provider).status())


def test_copied_files_carry_the_sync_header():
    from pathlib import Path
    root = Path(__file__).resolve().parents[1] / "app" / "services" / "llm"
    for path in [*root.glob("*.py"), *(root / "providers").glob("*.py"), root / "prompts" / "system_base.txt"]:
        text = path.read_text(encoding="utf8")
        assert "AIServices/backend/app/services/" in text.split("\n")[1 if path.suffix == ".txt" else 0], path.name
