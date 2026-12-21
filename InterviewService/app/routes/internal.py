"""
Internal routes (X-Internal-Key; never proxied by the API Gateway, which blocks /internal/*):

  GET    /internal/users/{userId}/interview-summary   for Module 9: completed count, last date, latest overall and
                                                      categories, the last 5 totals (oldest first); byRole (per
                                                      roleId: count, last date, mean of the last 3 totals, latest
                                                      categories) and history (last 20, oldest first;
                                                      sessionId, mode)
  DELETE /internal/users/{userId}/interviews          account deletion: the user's interviews and their LLM cache /
                                                      usage records / quota counters (idempotent)
"""

import re

from fastapi import APIRouter, Depends
from fastapi.responses import JSONResponse

from app.config.database import get_database
from app.middleware.internal_auth import require_internal_key
from app.services.interview import sessions

router = APIRouter(prefix="/internal/users", tags=["Internal"], dependencies=[Depends(require_internal_key)])
USER_ID = re.compile(r"^[A-Za-z0-9_-]{1,64}$")


def _check(user_id: str):
    if not USER_ID.match(user_id):
        return JSONResponse(status_code=400, content={"success": False, "code": "INVALID_USER_ID", "message": "Invalid user id"})
    if get_database() is None:
        return JSONResponse(status_code=503, content={"success": False, "code": "DATABASE_UNAVAILABLE", "message": "Database not available"})
    return None


@router.get("/{user_id}/interview-summary")
async def interview_summary(user_id: str):
    bad = _check(user_id)
    if bad:
        return bad
    return {"success": True, "data": await sessions.summary_for(get_database(), user_id)}


@router.delete("/{user_id}/interviews")
async def delete_interviews(user_id: str):
    bad = _check(user_id)
    if bad:
        return bad
    return {"success": True, "data": await sessions.delete_account(get_database(), user_id)}
