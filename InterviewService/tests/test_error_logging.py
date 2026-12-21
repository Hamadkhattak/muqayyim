"""Module 8 Phase 6: InterviewService errors in the Admin Panel error log (Module 10), mirroring AIServices.

Unhandled errors, INTERVIEWER_BUSY events (cause code + count only) and LLM failures (code, provider status, check
names only) are written to `error_logs` with service "interview"; never answer text, transcripts, questions'
expected points or the user. /internal/logs serves them to CoreServices (X-Internal-Key)."""

import asyncio
import json

import httpx
import pytest

from app.config.settings import settings
from app.main import app
from app.services import error_logger
from app.services.interview import generation, sessions
from app.services.llm import errors as llm_errors
from app.services.llm.errors import ProviderError
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture
from tests.test_interview import SECRET_ANSWER, USER, answer, env, new_interview, start  # noqa: F401 — fixture
from tests.test_skeleton import token


@pytest.fixture(autouse=True)
def fresh_counters():
    error_logger.reset_dedupe()
    sessions._busy_counts.clear()
    yield
    error_logger.reset_dedupe()


async def logs(db):
    while error_logger._pending:  # the writes are fire-and-forget
        await asyncio.gather(*list(error_logger._pending))
    return [d async for d in db.error_logs.find({}).sort("timestamp", 1)]


def assert_private(entries):
    text = json.dumps(entries, default=str)
    for secret in (SECRET_ANSWER, "caching layers", "expected", USER, "Bearer"):
        assert secret not in text, secret


async def test_an_unhandled_error_is_logged_with_type_and_frames_but_never_the_exception_text(env, monkeypatch):
    async def broken(*args, **kwargs):
        raise ValueError(f"input was: {SECRET_ANSWER}")  # an exception message that quotes an answer
    monkeypatch.setattr(sessions, "list_for", broken)
    transport = httpx.ASGITransport(app=app, raise_app_exceptions=False)
    async with httpx.AsyncClient(transport=transport, base_url="http://localhost") as c:
        res = await c.get("/api/interview/sessions", headers={"Authorization": f"Bearer {token(USER)}",
                                                              "X-Request-Id": "req-test-12345"})
    assert res.status_code == 500 and res.json()["code"] == "INTERNAL_ERROR"
    [entry] = await logs(env.db)
    assert (entry["service"], entry["level"], entry["module"], entry["errorType"]) == ("interview", "error", "unhandled", "ValueError")
    assert (entry["statusCode"], entry["requestId"], entry["method"], entry["path"]) == (500, "req-test-12345", "GET", "/api/interview/sessions")
    assert entry["message"] == "Unhandled exception (ValueError)" and entry["stack"].startswith("ValueError\n  File ")  # frames only
    assert "userId" not in entry and entry["acknowledged"] is False
    assert_private([entry])


async def test_interviewer_busy_is_logged_with_cause_and_count_only(env, monkeypatch):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)

    async def overloaded(*args, **kwargs):
        raise llm_errors.LLMUnavailable()
    monkeypatch.setattr(generation, "evaluate", overloaded)
    for _ in range(3):
        res = await answer(env, sid, 0)
        assert res.json()["code"] == "INTERVIEWER_BUSY"
    entries = [e for e in await logs(env.db) if e["errorType"] == "INTERVIEWER_BUSY"]
    assert len(entries) == 1  # one entry per cause per minute; the others are counted
    assert entries[0]["message"] == "Interviewer busy: cause=LLM_UNAVAILABLE count=1 (since the last entry)"
    assert sessions._busy_counts["LLM_UNAVAILABLE"] == 2
    error_logger.reset_dedupe()  # the next window: the entry carries the events counted in between
    await answer(env, sid, 0)
    entries = [e for e in await logs(env.db) if e["errorType"] == "INTERVIEWER_BUSY"]
    assert entries[-1]["message"] == "Interviewer busy: cause=LLM_UNAVAILABLE count=3 (since the last entry)"
    assert (entries[-1]["service"], entries[-1]["level"], entries[-1]["module"], entries[-1]["statusCode"]) == (
        "interview", "warning", "interview", 503)
    assert "stack" not in entries[-1] and "path" in entries[-1]  # the route path (session id), never the user
    assert_private(entries)


async def test_turn_budget_timeouts_are_busy_events_too(env, monkeypatch):
    monkeypatch.setattr(settings, "TURN_LLM_BUDGET_S", 0.05)
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)

    async def slow(*args, **kwargs):
        await asyncio.sleep(1)
    monkeypatch.setattr(generation, "evaluate", slow)
    assert (await answer(env, sid, 0)).json()["code"] == "INTERVIEWER_BUSY"
    [entry] = [e for e in await logs(env.db) if e["errorType"] == "INTERVIEWER_BUSY"]
    assert "cause=TURN_BUDGET count=1" in entry["message"]


async def test_llm_failures_are_logged_with_code_status_and_check_names_only(env):
    data = await new_interview(env)
    sid = data["id"]
    await start(env, sid, 0)
    env.provider.push(ProviderError(503, retryable=False))
    assert (await answer(env, sid, 0)).json()["code"] == "INTERVIEWER_BUSY"
    env.provider.push(json.dumps({"bad": "shape"}), json.dumps({"still": "bad"}))  # rejected twice → invalid output
    res = await answer(env, sid, 0)
    assert res.json()["code"] == "INTERVIEW_EVALUATION_FAILED"
    llm = [e for e in await logs(env.db) if e["module"] == "llm"]
    unavailable, invalid = llm
    assert unavailable["errorType"] == "LLM_UNAVAILABLE" and unavailable["statusCode"] == 503
    assert "code=LLM_UNAVAILABLE providerStatus=503 attempts=1" in unavailable["message"]
    assert unavailable["message"].startswith("LLM call failed: feature=interview_answer_eval prompt=interview_answer_eval@v")
    assert invalid["errorType"] == "LLM_INVALID_OUTPUT" and invalid["level"] == "warning"
    assert "checks=schema" in invalid["message"] and "stack" not in invalid
    assert all(e["service"] == "interview" for e in llm)
    assert_private(llm)


async def test_internal_logs_route_lists_details_and_acknowledges_with_the_key(env, monkeypatch):
    await error_logger.write_entry(error_logger.build_entry(level="error", module="llm", error_type="LLM_UNAVAILABLE",
                                                            message="LLM call failed: code=LLM_UNAVAILABLE", stack="frame"))
    key = {"X-Internal-Key": settings.INTERNAL_API_KEY}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        assert (await c.get("/internal/logs/errors")).status_code in (401, 403)
        listed = (await c.get("/internal/logs/errors", params={"level": "error"}, headers=key)).json()
        assert listed["total"] == 1 and "stack" not in listed["data"][0]
        row = listed["data"][0]
        assert row["service"] == "interview"
        detail = (await c.get(f"/internal/logs/errors/{row['id']}", headers=key)).json()["data"]
        assert detail["stack"] == "frame"
        acked = (await c.patch(f"/internal/logs/errors/{row['id']}/acknowledge", json={"acknowledgedBy": "admin1"},
                               headers=key)).json()["data"]
        assert acked["acknowledged"] is True and acked["acknowledgedBy"] == "admin1"
        summary = (await c.get("/internal/logs/summary", headers=key)).json()["counts"]
        assert summary == {"warning": 0, "error": 1, "critical": 0}


def test_messages_are_masked_like_aiservices():
    entry = error_logger.build_entry(message="failed api_key=abc123 Bearer eyJhbGciOi.eyJzdWIi.c2lnbmF0dXJl")
    assert "abc123" not in entry["message"] and "eyJzdWIi" not in entry["message"]
    assert entry["service"] == "interview"
