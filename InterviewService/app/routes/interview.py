"""
/api/interview — Module 8 (Mock Interview). Every route needs the JWT (get_current_user) and the current AI consent
(require_ai_consent). Answers arrive as TEXT (typed, or transcribed in the browser); there is no audio upload.

  GET    /status                                 { available } — the AI can be used (LLM on, interview key set)
  GET    /roles                                  the user's selected careers still in their matches (from Core:
                                                 roleId, title, requirements), modes, question count,
                                                 time limits, config { blockPaste } (INTERVIEW_BLOCK_PASTE)
  POST   /sessions                               { roleId, mode: text | video } → the interview (questions
                                                 without expected points); one in progress per user; 3 per day
                                                 (Asia/Karachi); a failed generation is not counted; a career that
                                                 is not selected (or no longer matched) → 403 ROLE_NOT_SELECTED
  GET    /sessions                               history (newest first)
  GET    /sessions/{id}                          one interview (owner only)
  DELETE /sessions/{id}
  POST   /sessions/{id}/questions/{idx}/turns/{t}/prepare
                                                 the CURRENT turn without starting its clock (video mode: the
                                                 interviewer speaks it first; a not yet written question is written)
  POST   /sessions/{id}/questions/{idx}/turns/{t}/start
                                                 starts the CURRENT turn's clock (once) → { question, turn
                                                 (remainingSec), serverTime }; turn 0 = the main question, then the
                                                 follow-ups
  POST   /sessions/{id}/questions/{idx}/turns/{t}/answer
                                                 { text (≤ 3000), source: text | speech, durationSec?, skipped?,
                                                 visualMetrics?, speechMetrics? (video mode, numbers only),
                                                 pasteAttempts? (blocked paste / drop attempts; stored on the
                                                 turn when the session blocks paste, never scored) }
                                                 → what comes next: { next: "followup", prompt, qIdx, turn } |
                                                 { next: "question", transition, qIdx, turn: 0 } |
                                                 { next: "complete", transition } — never scores; LLM failure → 503
                                                 (evalStatus "failed", retry by posting the same turn again)
  POST   /sessions/{id}/complete                 unanswered → skipped; scores + report (409 EVALUATION_PENDING while
                                                 an evaluation has failed); calling again retries a failed report
  POST   /sessions/{id}/abandon
"""

from typing import Any, Literal, Optional

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse
from pydantic import BaseModel, ConfigDict, Field

from app.config import interview as cfg
from app.config.database import get_database
from app.config.settings import settings
from app.middleware.auth import require_ai_consent
from app.services import admin_settings, core_client
from app.services.interview import sessions
from app.services.interview.sessions import InterviewError
from app.services.llm import key_profiles

router = APIRouter(prefix="/api/interview", tags=["Interview"])


class CreateSession(BaseModel):
    model_config = ConfigDict(extra="forbid")
    roleId: str = Field(..., pattern=cfg.ROLE_ID_PATTERN)
    # Removed choice (one standard level): an old client may still send it; any value is accepted and ignored.
    difficulty: Optional[Any] = Field(default=None, exclude=True)
    mode: Literal[tuple(cfg.MODES)] = "text"  # type: ignore[valid-type]


class VisualMetricsIn(BaseModel):
    """Per-answer behavioural indicators measured on the candidate's device (video mode); values required and in range."""
    model_config = ConfigDict(extra="forbid")
    facePresentPct: float = Field(..., ge=0, le=100)
    attentionOnScreenPct: float = Field(..., ge=0, le=100)
    uprightCenteredPct: float = Field(..., ge=0, le=100)
    headStability: float = Field(..., ge=0, le=100)
    blinkRatePerMin: float = Field(..., ge=0, le=120)
    framesAnalysed: int = Field(..., ge=0, le=100_000)
    calibrated: bool = False


class SpeechMetricsIn(BaseModel):
    """Per-answer hesitation timing measured in the browser (speech-to-text hides pauses); values required and in range."""
    model_config = ConfigDict(extra="forbid")
    longPauseCount: int = Field(..., ge=0, le=500)
    longPausesPerMin: float = Field(..., ge=0, le=60)
    silenceRatio: float = Field(..., ge=0, le=1)
    answerSec: float = Field(..., ge=0, le=3600)


class AnswerIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    visualMetrics: Optional[VisualMetricsIn] = None
    speechMetrics: Optional[SpeechMetricsIn] = None
    text: str = Field("", max_length=cfg.MAX_ANSWER_CHARS)
    source: Literal["text", "speech"] = "text"
    durationSec: Optional[float] = Field(None, ge=0, le=3600)
    skipped: bool = False
    pasteAttempts: int = Field(0, ge=0, le=10_000)  # blocked paste / drop attempts (session.blockPaste); never scored


def _error(exc: InterviewError) -> JSONResponse:
    body = {"success": False, "code": exc.code, "message": exc.message}
    if exc.data:
        body["data"] = exc.data
    headers = None
    if exc.retry_after:
        body["retryAfterSeconds"] = int(exc.retry_after)
        body["retryAfterSec"] = int(exc.retry_after)
        headers = {"Retry-After": str(int(exc.retry_after))}
    return JSONResponse(status_code=exc.status, content=body, headers=headers)


def _db():
    db = get_database()
    if db is None:
        raise InterviewError(503, "DATABASE_UNAVAILABLE", "The interview service is temporarily unavailable.")
    return db


async def _run(coro_factory):
    try:
        return {"success": True, "data": await coro_factory(_db())}
    except InterviewError as exc:
        return _error(exc)


@router.get("/status")
async def status(user: dict = Depends(require_ai_consent)):
    ready = settings.LLM_ENABLED and (settings.LLM_PROVIDER == "fake" or bool(key_profiles.api_key(key_profiles.DEFAULT)))
    return {"success": True, "data": {"available": ready}}


@router.get("/roles")
async def roles(user: dict = Depends(require_ai_consent)):
    try:
        selected = await core_client.get_interview_roles(user["user_id"])
    except core_client.CoreUnavailable as exc:
        return _error(InterviewError(503, exc.code, "Career matching is temporarily unavailable. Please try again shortly."))
    values = await admin_settings.get_settings()  # Module 10 batch 2: voice mode, interviews per day, camera presence
    return {"success": True, "data": {"roles": selected, "modes": admin_settings.modes(values),
                                      "questionCount": cfg.QUESTION_COUNT, "plan": cfg.category_plan(),
                                      "structure": cfg.STRUCTURE, "limitsEnabled": settings.INTERVIEW_LIMITS_ENABLED,
                                      "timeLimitSec": cfg.TIME_LIMIT_SEC, "followUpTimeLimitSec": cfg.FOLLOWUP_TIME_LIMIT_SEC,
                                      "graceSec": cfg.GRACE_SEC, "maxPerDay": values[admin_settings.MAX_PER_DAY],
                                      "maxAnswerChars": cfg.MAX_ANSWER_CHARS,
                                      "config": {"blockPaste": settings.INTERVIEW_BLOCK_PASTE,
                                                 "cameraPresence": values[admin_settings.CAMERA]}}}


@router.post("/sessions", status_code=201)
async def create_session(body: CreateSession, user: dict = Depends(require_ai_consent)):
    return await _run(lambda db: sessions.create(db, user["user_id"], body.roleId, body.mode))


@router.get("/sessions")
async def list_sessions(user: dict = Depends(require_ai_consent)):
    return await _run(lambda db: sessions.list_for(db, user["user_id"]))


@router.get("/sessions/{session_id}")
async def get_session(session_id: str, user: dict = Depends(require_ai_consent)):
    return await _run(lambda db: sessions.get(db, user["user_id"], session_id))


@router.delete("/sessions/{session_id}")
async def delete_session(session_id: str, user: dict = Depends(require_ai_consent)):
    async def go(db):
        await sessions.delete(db, user["user_id"], session_id)
        return {"deleted": True}
    return await _run(go)


@router.post("/sessions/{session_id}/questions/{idx}/turns/{t}/prepare")
async def prepare_turn(session_id: str, idx: int, t: int, user: dict = Depends(require_ai_consent)):
    return await _run(lambda db: sessions.prepare_turn(db, user["user_id"], session_id, idx, t))


@router.post("/sessions/{session_id}/questions/{idx}/turns/{t}/start")
async def start_turn(session_id: str, idx: int, t: int, user: dict = Depends(require_ai_consent)):
    return await _run(lambda db: sessions.start_turn(db, user["user_id"], session_id, idx, t))


@router.post("/sessions/{session_id}/questions/{idx}/turns/{t}/answer")
async def answer_turn(session_id: str, idx: int, t: int, body: AnswerIn, user: dict = Depends(require_ai_consent)):
    visual = body.visualMetrics.model_dump() if body.visualMetrics else None
    speech = body.speechMetrics.model_dump() if body.speechMetrics else None
    return await _run(lambda db: sessions.answer_turn(db, user["user_id"], session_id, idx, t, body.text, body.source,
                                                      body.durationSec, body.skipped, visual, speech, body.pasteAttempts))


@router.post("/sessions/{session_id}/complete")
async def complete_session(session_id: str, user: dict = Depends(require_ai_consent)):
    return await _run(lambda db: sessions.complete(db, user["user_id"], session_id))


@router.post("/sessions/{session_id}/abandon")
async def abandon_session(session_id: str, user: dict = Depends(require_ai_consent)):
    return await _run(lambda db: sessions.abandon(db, user["user_id"], session_id))
