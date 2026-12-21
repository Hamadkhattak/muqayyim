"""
Internal routes for the Core admin panel (Module 10; X-Internal-Key; never proxied by the API Gateway):

  GET /internal/stats/interviews   counts of interviews by status (dashboard "Interviews conducted"); no user data
  GET /internal/llm/status         the interview key profile: today's requests vs the daily limit, this minute vs the
                                   per-minute limit, user-quota refusals today, the limits flags (never a key)
  GET /internal/llm/usage?days=7   per-feature calls, errors, tokens, latency (as AIServices /internal/llm/usage)

Module 10 batch 3 (admin Interviews page; Core writes the AdminLog entries):
  GET  /internal/admin/interviews/overview            today / 7 days, by status, average per career, AI busy events
  GET  /internal/admin/interviews?userId&roleId&status&from&to&page&limit   paginated list
  GET  /internal/admin/interviews/{id}                read-only detail (never the plan, notes or expectedPoints)
  POST /internal/admin/interviews/{id}/end            a stuck in-progress interview → abandoned (no score)
  POST /internal/admin/users/{userId}/interview-limit/reset   today's interview limit and AI quota start again
"""

from typing import Literal, Optional

from fastapi import APIRouter, Depends, Path, Query
from fastapi.responses import JSONResponse

from app.config.database import get_database
from app.config.settings import settings
from app.middleware.internal_auth import require_internal_key
from app.services.interview import admin as interview_admin
from app.services.interview.sessions import SESSIONS, InterviewError
from app.services.llm import client as llm_client
from app.services.llm import key_profiles, limits, usage

router = APIRouter(prefix="/internal", tags=["Internal"], dependencies=[Depends(require_internal_key)])


def _unavailable() -> JSONResponse:
    return JSONResponse(status_code=503, content={"success": False, "code": "DATABASE_UNAVAILABLE", "message": "Database not available"})


@router.get("/stats/interviews")
async def interview_stats():
    db = get_database()
    if db is None:
        return _unavailable()
    by_status = {r["_id"]: r["n"] async for r in db[SESSIONS].aggregate([{"$group": {"_id": "$status", "n": {"$sum": 1}}}])}
    return {"success": True, "data": {"total": sum(by_status.values()), "completed": by_status.get("completed", 0),
                                      "inProgress": by_status.get("in_progress", 0), "abandoned": by_status.get("abandoned", 0),
                                      "expired": by_status.get("expired", 0)}}


@router.get("/llm/status")
async def llm_status():
    db = get_database()
    data = {
        **llm_client.get_llm_client().status(),  # booleans and variable NAMES only — never a key
        "limits": {
            "provider": {"rpm": settings.LLM_RPM, "tpm": settings.LLM_TPM, "rpd": settings.LLM_RPD},
            "fraction": settings.LLM_LIMIT_FRACTION,
            "effective": {"rpm": limits.effective(settings.LLM_RPM), "tpm": limits.effective(settings.LLM_TPM),
                          "rpd": limits.effective(settings.LLM_RPD)},
            "user_daily_quota": await limits.user_daily_quota(),  # interviews per day × 92
            "daily_limits_enabled": settings.INTERVIEW_LIMITS_ENABLED,  # false also when AI_LIMITS_ENABLED=false
        },
    }
    if db is not None:
        data["today_by_profile"] = {p: await limits.today(db, profile=p) for p in key_profiles.profiles()}
        data["minute_by_profile"] = {p: await limits.this_minute(db, profile=p) for p in key_profiles.profiles()}
        data["user_quota_hits_today"] = await usage.quota_hits_today(db)
    return {"success": True, "data": data}


@router.get("/llm/usage")
async def llm_usage(days: int = Query(7, ge=1, le=365)):
    db = get_database()
    if db is None:
        return _unavailable()
    return {"success": True, "data": await usage.summary(db, days)}


# ── Module 10 batch 3: admin Interviews page ────────────────────────────────
USER_ID = r"^[a-f0-9]{24}$"
ROLE_ID = r"^(onet|esco|curated|manual):[A-Za-z0-9._-]{1,100}$"


async def _admin(work):
    db = get_database()
    if db is None:
        return _unavailable()
    try:
        return {"success": True, "data": await work(db)}
    except InterviewError as exc:
        return JSONResponse(status_code=exc.status, content={"success": False, "code": exc.code, "message": exc.message})


@router.get("/admin/interviews/overview")
async def admin_overview():
    return await _admin(interview_admin.overview)


@router.get("/admin/interviews")
async def admin_list(userId: Optional[str] = Query(None, pattern=USER_ID), roleId: Optional[str] = Query(None, pattern=ROLE_ID),
                     status: Optional[Literal["in_progress", "completed", "abandoned", "expired"]] = None,
                     date_from: Optional[str] = Query(None, alias="from", max_length=40),
                     date_to: Optional[str] = Query(None, alias="to", max_length=40),
                     page: int = Query(1, ge=1, le=10000), limit: int = Query(20, ge=1, le=100)):
    async def work(db):
        return await interview_admin.list_sessions(
            db, user_id=userId, role_id=roleId, status=status, date_from=interview_admin.parse_date(date_from),
            date_to=interview_admin.parse_date(date_to, end=True), page=page, limit=limit)
    return await _admin(work)


@router.get("/admin/interviews/{session_id}")
async def admin_detail(session_id: str = Path(..., max_length=40)):
    return await _admin(lambda db: interview_admin.detail(db, session_id))


@router.post("/admin/interviews/{session_id}/end")
async def admin_end(session_id: str = Path(..., max_length=40)):
    return await _admin(lambda db: interview_admin.end_session(db, session_id))


@router.post("/admin/users/{user_id}/interview-limit/reset")
async def admin_reset_limit(user_id: str = Path(..., pattern=USER_ID)):
    return await _admin(lambda db: interview_admin.reset_daily_limit(db, user_id))
