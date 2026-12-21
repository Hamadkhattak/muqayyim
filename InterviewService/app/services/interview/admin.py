"""
Admin views of mock interviews (Module 10 batch 3), for Core's admin Interviews page through /internal/admin/*
(X-Internal-Key). Read-only except two actions: end a stuck in-progress interview (abandoned; no score) and reset a
user's daily interview limit (and AI quota) for today.

Privacy: the detail is built from the same whitelists as the candidate's own view (public_question / public_turn), so
the private plan, the interviewer's notes, expectedPoints, the "do not repeat" texts and prompt references are never
returned. Scores and the Confidence breakdown are included whenever they exist.
"""

import re
from datetime import datetime, timedelta, timezone
from typing import Optional

from app.config import interview as cfg
from app.services.error_logger import COLLECTION as ERROR_LOGS
from app.services.interview import sessions
from app.services.interview.sessions import SESSIONS, InterviewError, _aware, _legacy, _oid, _role, public_question
from app.services.llm import cache as llm_cache
from app.services.llm import limits

STATUSES = ("in_progress", "completed", "abandoned", "expired")
MAX_LIMIT = 100
_BUSY_COUNT = re.compile(r"count=(\d+)")


def _total(doc: dict) -> Optional[float]:
    overall = doc.get("overall")
    return overall.get("total") if isinstance(overall, dict) else None


def _stuck(doc: dict, at: datetime) -> bool:
    return doc.get("status") == "in_progress" and _aware(doc["createdAt"]) < at - timedelta(hours=cfg.EXPIRY_HOURS)


def list_item(doc: dict, at: datetime) -> dict:
    return {"id": str(doc["_id"]), "userId": doc.get("userId"), **_role(doc),
            "mode": doc.get("mode"), "status": doc.get("status"), "createdAt": _aware(doc.get("createdAt")),
            "completedAt": _aware(doc.get("completedAt")), "total": _total(doc),
            "questionCount": len(doc.get("questions") or []), "stuck": _stuck(doc, at),
            "endedByAdmin": bool(doc.get("endedByAdmin"))}


async def _busy_events(db, since: datetime) -> int:
    """INTERVIEWER_BUSY events since `since`: each error-log entry carries the count since the previous entry."""
    n = 0
    async for e in db[ERROR_LOGS].find({"errorType": "INTERVIEWER_BUSY", "timestamp": {"$gte": since}}, {"message": 1}):
        m = _BUSY_COUNT.search(e.get("message") or "")
        n += int(m.group(1)) if m else 1
    return n


async def overview(db, at: Optional[datetime] = None) -> dict:
    at = at or sessions.now()
    today = sessions.karachi_day_start(at)
    week = today - timedelta(days=6)
    by_status = {s: 0 for s in STATUSES}
    async for r in db[SESSIONS].aggregate([{"$match": {"createdAt": {"$gte": week}}},
                                            {"$group": {"_id": "$status", "n": {"$sum": 1}}}]):
        by_status[r["_id"]] = r["n"]
    careers = [{"roleId": r["_id"], "roleTitle": r.get("title") or r["_id"], "completed": r["n"],
                "averageTotal": round(r["avg"], 1) if r.get("avg") is not None else None}
               async for r in db[SESSIONS].aggregate([
                   {"$match": {"status": "completed", "overall.total": {"$type": "number"}}},
                   {"$group": {"_id": "$roleId", "title": {"$last": "$roleTitle"}, "n": {"$sum": 1},
                               "avg": {"$avg": "$overall.total"}}},
                   {"$sort": {"n": -1, "_id": 1}}])
               if r["_id"]]
    stuck = await db[SESSIONS].count_documents({"status": "in_progress",
                                                "createdAt": {"$lt": at - timedelta(hours=cfg.EXPIRY_HOURS)}})
    return {
        "today": await db[SESSIONS].count_documents({"createdAt": {"$gte": today}}),
        "last7Days": sum(by_status.values()),
        "last7DaysByStatus": {"completed": by_status["completed"], "abandoned": by_status["abandoned"],
                              "expired": by_status["expired"], "inProgress": by_status["in_progress"]},
        "averageByCareer": careers,
        "aiBusy": {"today": await _busy_events(db, today), "last7Days": await _busy_events(db, week)},
        "stuckInProgress": stuck,
        "dayStart": today,
    }


async def list_sessions(db, *, user_id: Optional[str] = None, role_id: Optional[str] = None,
                        status: Optional[str] = None, date_from: Optional[datetime] = None,
                        date_to: Optional[datetime] = None, page: int = 1, limit: int = 20) -> dict:
    query: dict = {}
    if user_id:
        query["userId"] = user_id
    if role_id:
        query["roleId"] = role_id
    if status:
        query["status"] = status
    if date_from or date_to:
        query["createdAt"] = {**({"$gte": date_from} if date_from else {}), **({"$lt": date_to} if date_to else {})}
    limit = max(1, min(limit, MAX_LIMIT))
    page = max(1, page)
    total = await db[SESSIONS].count_documents(query)
    at = sessions.now()
    cursor = (db[SESSIONS].find(query, {"userId": 1, "roleId": 1, "roleTitle": 1, "domain": 1, "mode": 1,
                                        "status": 1, "createdAt": 1, "completedAt": 1, "overall": 1, "questions.idx": 1,
                                        "endedByAdmin": 1})
              .sort([("createdAt", -1), ("_id", -1)]).skip((page - 1) * limit).limit(limit))
    items = [list_item(d, at) async for d in cursor]
    careers = [{"roleId": r["_id"], "roleTitle": r.get("title") or r["_id"]} async for r in db[SESSIONS].aggregate([
        {"$match": {"roleId": {"$type": "string"}}}, {"$group": {"_id": "$roleId", "title": {"$last": "$roleTitle"}}},
        {"$sort": {"title": 1}}])]
    return {"items": items, "total": total, "page": page, "limit": limit, "pages": max(1, -(-total // limit)),
            "careers": careers}


def _paste_attempts(q: dict) -> int:
    """Blocked paste / drop attempts over the question's answers (stored per turn; 0 when none were recorded)."""
    return sum(int((t.get("answer") or {}).get("pasteAttempts") or 0) for t in q.get("turns", []))


async def detail(db, session_id: str) -> dict:
    doc = await db[SESSIONS].find_one({"_id": _oid(session_id)})
    if not doc:
        raise InterviewError(404, "INTERVIEW_NOT_FOUND", "Interview not found.")
    doc = _legacy(doc)
    return {
        **list_item(doc, sessions.now()),
        # every question as the candidate sees it, with its evaluation whenever there is one (completed=True shows it)
        "questions": [{**public_question(q, completed=True), "pasteAttempts": _paste_attempts(q)}
                      for q in doc["questions"]],
        # INTERVIEW_BLOCK_PASTE as copied at creation (false for older sessions) and the blocked attempts (read-only)
        "blockPaste": bool(doc.get("blockPaste", False)),
        "pasteAttempts": sum(_paste_attempts(q) for q in doc["questions"]),
        "overall": doc.get("overall"), "confidenceBreakdown": doc.get("confidenceBreakdown"),
        "speech": doc.get("speech"), "visual": doc.get("visual"),
        "report": ({k: v for k, v in doc["report"].items() if k != "promptRef"} if isinstance(doc.get("report"), dict)
                   else doc.get("report")),
        "endedAt": _aware(doc.get("endedAt")),
    }


async def end_session(db, session_id: str) -> dict:
    """A stuck in-progress interview → abandoned (no score is calculated or invented)."""
    oid = _oid(session_id)
    at = sessions.now()
    result = await db[SESSIONS].update_one({"_id": oid, "status": "in_progress"},
                                           {"$set": {"status": "abandoned", "endedByAdmin": True, "endedAt": at}})
    if not result.modified_count:
        exists = await db[SESSIONS].find_one({"_id": oid}, {"status": 1})
        if not exists:
            raise InterviewError(404, "INTERVIEW_NOT_FOUND", "Interview not found.")
        raise InterviewError(409, "NOT_IN_PROGRESS", f"This interview is {exists['status']}, not in progress.")
    return await detail(db, session_id)


async def reset_daily_limit(db, user_id: str) -> dict:
    """Today's interview count starts again from now, and today's per-user AI quota counter is cleared."""
    at = sessions.now()
    day_start = sessions.karachi_day_start(at)
    counted = await db[sessions.SESSIONS].count_documents(
        {"userId": user_id, "createdAt": await sessions.day_count_filter(db, user_id, at)})
    await db[sessions.LIMIT_RESETS].update_one(
        {"userId": user_id, "dayStart": day_start},
        {"$set": {"resetAt": at, "expiresAt": day_start + timedelta(days=2)}}, upsert=True)
    counter = limits.user_counter_id(llm_cache.user_ref(user_id), at)
    quota_doc = await db[limits.LIMITS].find_one_and_delete({"_id": counter})
    return {"userId": user_id, "resetAt": at, "interviewsCountedBefore": counted,
            "aiCallsUsedBefore": int((quota_doc or {}).get("count", 0))}


def parse_date(value: Optional[str], end: bool = False) -> Optional[datetime]:
    """YYYY-MM-DD (an Asia/Karachi day; `end` → the next day's start) or an ISO time; None when empty."""
    if not value:
        return None
    try:
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            local = datetime.strptime(value, "%Y-%m-%d").replace(tzinfo=timezone.utc)
            start = local - timedelta(hours=cfg.TIMEZONE_OFFSET_HOURS)
            return start + timedelta(days=1) if end else start
        parsed = datetime.fromisoformat(value.replace("Z", "+00:00"))
        return parsed if parsed.tzinfo else parsed.replace(tzinfo=timezone.utc)
    except ValueError:
        raise InterviewError(400, "VALIDATION_ERROR", f"Invalid date: {value}")
