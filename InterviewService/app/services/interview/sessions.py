"""
Mock interview sessions (Module 8): interview_db.interview_sessions — creation with limits, lazy expiry, the
conversation (turns), adaptive follow-ups, evaluation (retry on failure), completion (scores + report), abandon,
delete, the public view and the internal summary for Module 9. Interviews are for one of the user's selected careers
(roleId + roleTitle), checked with CoreServices when the interview is created.

Adaptive interview: at creation the model writes a PLAN of 7 slots (cfg.STRUCTURE order; category + topic) and only
question 1. Each later question is written when the previous one ends — from the final evaluation's nextQuestion
(validated like every question), else one interview_next_question call; when the previous question ended without an
evaluation (skipped / no clear answer) the next question is written when it is started. The plan, the private notes
(facts the candidate stated, from each evaluation) and the expected points never leave this module.

Conversation: each question holds turns
  [{t, kind: "main" | "followup" | "rephrase" | "offer" | "clarify" | "scaffold", prompt, timeLimitSec, startedAt,
    answer: {text, source, durationSec, skipped, timeExceeded, nonAnswer, dontKnow, clarifyRequest} | None}]
and ONE evaluation (the latest combined one: scores, coveredPoints, missedPoints, feedback, answerType,
followUpsAsked, skipped, noClearAnswer, dontKnow, scaffolded, wpm, fillerCount).

Understanding the candidate is the MODEL's job, inside the one evaluation call per answer: its answerType decides the
next move —
- clarify_request → the same question in simpler words (a "rephrase" turn; not scored, not a follow-up, no topic
  time); after MAX_REPHRASES the interviewer offers to move on ("offer" turn); asked again → move on;
- non_answer → ask once for a real answer ("clarify" turn), the second time move on (0 when nothing real was said);
- dont_know → one simpler scaffold question (first time, nothing real said yet), then move on kindly; an answer that
  needed a scaffold earns at most SCAFFOLD_SCORE_CAP on technical / problem-solving;
- candidate_question (the candidate asks what a term means / whether that is what is asked) → the model's brief
  reply (≤ 2 sentences, no answer, no expected points) and the question again ("reply" turn; not scored, not a
  follow-up, at most cfg.MAX_CANDIDATE_QUESTIONS per question); a further one gets STAY_WITH_QUESTION + the question
  again (no reply); right after that, another candidate_question or a non-answer moves on (STAY_MOVE_ON); a mixed
  reply (part answer + question) is also evaluated;
- partial / off_topic → the model's probe / redirect; good → move on, or ONE curiosity follow-up.
Moving on BECAUSE of time (the topic time budget is used up, or the answer timer ran out) uses a polite time-up line
from TIME_UP_TRANSITIONS (never twice in one interview; after a candidate's question: the reply first).
The model decides when to stop probing; code only stops follow-ups when the topic time budget
(cfg.TOPIC_TIME_BUDGET_SEC, the candidate's answer time, clarification requests not counted) is used or the hidden
safety cap (cfg.FOLLOWUP_SAFETY_CAP) is reached. The one input rule in code: an answer without any letters is treated
as empty — no AI call, the "clarify" path. Skipping a follow-up ends the question and keeps the latest evaluation;
skipping a main question scores it 0 without an AI call. Transitions are never repeated within an interview (a
neutral line from NEUTRAL_TRANSITIONS replaces a reused / unacceptable one). The answer response says what comes next:
{next: "followup" | "rephrase" | "offer" | "clarify" | "scaffold", prompt} | {next: "question", transition} |
{next: "complete", transition}. No scores leave this module before completion. Daily limits (interviews per day and
the per-user AI quota) apply only with INTERVIEW_LIMITS_ENABLED.

Datetimes: always timezone-aware UTC (the Mongo client is tz_aware), so the API sends them with "+00:00". The room
counts down from remainingSec (computed here, per turn), never from startedAt on the browser's clock.

expectedPoints are stored with each question and NEVER leave this module through public_view; after completion the
coveredPoints / missedPoints are shown as feedback. Logs hold ids, lengths, durations and statuses only — never
answer text, transcripts or questions.
"""

import asyncio
import copy
import logging
import math
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional

from bson import ObjectId
from bson.errors import InvalidId
from pymongo import ASCENDING, DESCENDING

from app.config import interview as cfg
from app.config.settings import settings
from app.services import admin_settings, core_client
from app.services.error_logger import log_error
from app.services.interview import generation, schemas, scoring
from app.services.llm.errors import LLMError

logger = logging.getLogger(__name__)
SESSIONS = "interview_sessions"
DEFAULT_TRANSITION = "Thank you. Let's move on to the next question."
CLARIFY_PROMPT = "Sorry, I didn't quite catch that. Could you answer in a sentence or two?"
MOVE_ON_TRANSITION = "No problem, let's move on."
SCAFFOLD_SCORE_CAP = 50
OFFER_PROMPT = "No worries — we can skip this one if you like. Give it a try in your own words, or press Skip to move on."
DONT_KNOW_TRANSITION = "No problem — let's look at something else."
TIME_UP_TRANSITIONS = (
    "We're short on time for this one, so let's move on.",
    "I'll stop you there for time — let's continue with the next question.",
    "We're out of time on this one, so let's keep going.",
    "Let's leave it there for time and move to the next question.",
    "In the interest of time, let's move on.",
    "Time's up for this question — let's continue.",
    "I'll have to move us along for time.",
    "We'll stop here for time and go to the next one.",
)
STAY_WITH_QUESTION = "Let's stay with the question:"
STAY_MOVE_ON = "That's alright — let's move on to the next one."  # after "stay with the question" was not taken up
NEUTRAL_TRANSITIONS = (DEFAULT_TRANSITION, "Okay, let's move on.", "Thanks — on to the next one.", "Alright, next question.",
                       "Got it. Let's keep going.", "Thanks for that. Let's continue.", "Okay, here's the next one.",
                       "Thanks. Moving on.")

class InterviewError(Exception):
    """A clean, user-facing error: HTTP status, code, message (+ optional data / Retry-After)."""

    def __init__(self, status: int, code: str, message: str, data: Optional[dict] = None, retry_after: Optional[int] = None):
        super().__init__(message)
        self.status, self.code, self.message, self.data, self.retry_after = status, code, message, data, retry_after


def now() -> datetime:  # tests pin the clock
    return datetime.now(timezone.utc)


async def ensure_indexes(db) -> None:
    await db[SESSIONS].create_index([("userId", ASCENDING), ("createdAt", DESCENDING)])
    await db[SESSIONS].create_index([("userId", ASCENDING), ("status", ASCENDING)])
    await db[SESSIONS].create_index([("createdAt", DESCENDING)])  # admin sessions list (Module 10 batch 3)
    await db[LIMIT_RESETS].create_index("expiresAt", expireAfterSeconds=0)


# Module 10 batch 3: an admin reset of a user's daily interview limit for today — interviews created before resetAt
# no longer count toward today's limit. One document per user and Asia/Karachi day; removed after 2 days (TTL).
LIMIT_RESETS = "interview_limit_resets"


async def day_count_filter(db, user_id: str, at: datetime) -> dict:
    """The createdAt filter of today's interview count: since the Karachi midnight, or after an admin reset today."""
    start = karachi_day_start(at)
    reset = await db[LIMIT_RESETS].find_one({"userId": user_id, "dayStart": start}, {"resetAt": 1})
    return {"$gt": _aware(reset["resetAt"])} if reset else {"$gte": start}


def karachi_day_start(at: datetime) -> datetime:
    offset = timedelta(hours=cfg.TIMEZONE_OFFSET_HOURS)
    local = at.astimezone(timezone.utc) + offset
    return datetime(local.year, local.month, local.day, tzinfo=timezone.utc) - offset


def _aware(value: Optional[datetime]) -> Optional[datetime]:
    return value.replace(tzinfo=timezone.utc) if value is not None and value.tzinfo is None else value


async def expire_stale(db, user_id: str) -> int:
    """Lazy expiry: the user's in_progress interviews older than EXPIRY_HOURS become expired; so do in_progress
    interviews of the old one-answer-per-question format (no turns; dev data from before the conversational room)."""
    cutoff = now() - timedelta(hours=cfg.EXPIRY_HOURS)
    result = await db[SESSIONS].update_many(
        {"userId": user_id, "status": "in_progress",
         "$or": [{"createdAt": {"$lt": cutoff}}, {"questions.0.turns": {"$exists": False}}]},
        {"$set": {"status": "expired"}})
    return result.modified_count


def _oid(session_id: str) -> ObjectId:
    try:
        return ObjectId(session_id)
    except (InvalidId, TypeError):
        raise InterviewError(404, "INTERVIEW_NOT_FOUND", "Interview not found.")


async def _own(db, user_id: str, session_id: str) -> dict:
    await expire_stale(db, user_id)
    doc = await db[SESSIONS].find_one({"_id": _oid(session_id), "userId": user_id})
    if not doc:
        raise InterviewError(404, "INTERVIEW_NOT_FOUND", "Interview not found.")
    return doc


def _open(doc: dict) -> None:
    if doc["status"] != "in_progress":
        code = {"expired": "INTERVIEW_EXPIRED", "completed": "INTERVIEW_COMPLETED", "abandoned": "INTERVIEW_ABANDONED"}[doc["status"]]
        raise InterviewError(409, code, f"This interview is {doc['status'].replace('_', ' ')}.")


BUSY_CODES = ("LLM_RATE_LIMITED", "LLM_UNAVAILABLE", "LLM_TIMEOUT")
BUSY_MAX_RETRY_S = 120  # a longer wait (e.g. the daily limit) stays its own error
BUSY_MESSAGE = "The interviewer needs a moment. Please try again shortly."


def busy(retry_after: Optional[int] = None) -> InterviewError:
    return InterviewError(503, "INTERVIEWER_BUSY", BUSY_MESSAGE, retry_after=int(retry_after or 10))


# Phase 6: INTERVIEWER_BUSY events in the Admin Panel error log — the cause code and a count only (no session, user or
# answer). At most one entry per cause per BUSY_LOG_WINDOW_S; it carries the number of events since the last entry.
BUSY_LOG_WINDOW_S = 60.0
_busy_counts: dict = {}


def report_busy(cause: str) -> None:
    _busy_counts[cause] = _busy_counts.get(cause, 0) + 1
    count = _busy_counts[cause]
    task = log_error(dedupe_key=f"interviewer-busy:{cause}", dedupe_seconds=BUSY_LOG_WINDOW_S, level="warning",
                     module="interview", error_type="INTERVIEWER_BUSY", status_code=503, stack="",
                     message=f"Interviewer busy: cause={cause} count={count} (since the last entry)")
    if task is not None:
        _busy_counts[cause] = 0


def _llm_error(exc: Exception) -> InterviewError:
    """An AI failure as a clean API error — never an unhandled 500: overloaded / rate limited / too slow / over the
    turn budget → 503 INTERVIEWER_BUSY with a retry delay; other LLM errors keep their own code."""
    if isinstance(exc, TimeoutError):
        report_busy("TURN_BUDGET")
        return busy(5)
    if not isinstance(exc, LLMError):
        report_busy(f"UNEXPECTED_{type(exc).__name__}"[:60])
        return busy(10)
    if exc.code in BUSY_CODES and (exc.retry_after or 0) <= BUSY_MAX_RETRY_S:
        report_busy(exc.code)
        return busy(exc.retry_after or (5 if exc.code == "LLM_TIMEOUT" else 10))
    return InterviewError(getattr(exc, "status", 503), exc.code, exc.safe_message, retry_after=exc.retry_after)


async def within_budget(work):
    """Runs one turn's LLM work within TURN_LLM_BUDGET_S (retries included)."""
    async with asyncio.timeout(settings.TURN_LLM_BUDGET_S):
        return await work


# ── views ───────────────────────────────────────────────────────────────────
def remaining_sec(turn: dict, at: Optional[datetime] = None) -> Optional[int]:
    """Whole seconds left on a started turn (never negative); None when it has not started."""
    started = _aware(turn.get("startedAt"))
    if not started:
        return None
    left = (started + timedelta(seconds=turn["timeLimitSec"]) - (at or now())).total_seconds()
    return max(0, math.ceil(left))


def public_turn(turn: dict) -> dict:
    a = turn.get("answer")
    return {"t": turn["t"], "kind": turn["kind"], "prompt": turn["prompt"], "timeLimitSec": turn["timeLimitSec"],
            "startedAt": _aware(turn.get("startedAt")), "remainingSec": None if a else remaining_sec(turn),
            "answer": ({k: a.get(k) for k in ("text", "source", "skipped", "durationSec", "timeExceeded", "nonAnswer",
                                              "dontKnow", "clarifyRequest", "wpm", "fillerCount", "visual",
                                              "speechMetrics")}
                       if a else None)}


EVALUATION_KEYS = ("scores", "coveredPoints", "missedPoints", "feedback", "answerType", "followUpsAsked", "skipped",
                   "noClearAnswer", "dontKnow", "scaffolded", "promptingPenalty", "confidenceParts", "wpm", "fillerCount")


def public_question(q: dict, completed: bool = False) -> dict:
    """A question as the candidate may see it: the conversation so far — never its expectedPoints; its evaluation
    only once the interview is completed."""
    out = {"idx": q["idx"], "text": q["text"], "category": q["category"], "timeLimitSec": q["timeLimitSec"],
           "status": q.get("status", "open"), "evalStatus": q.get("evalStatus"),
           "transition": q.get("transition") if q.get("status") == "done" else None,
           "turns": [public_turn(t) for t in q.get("turns", [])]}
    if completed and q.get("evaluation"):
        out["evaluation"] = {**{k: q["evaluation"].get(k) for k in EVALUATION_KEYS}, "offTopic": bool(q.get("offTopic"))}
    return out


def current_turn(doc: dict) -> Optional[dict]:
    """{qIdx, turn}: the first question that is not done and its last turn; None when every question is done."""
    for q in doc["questions"]:
        if q.get("status") != "done":
            return {"qIdx": q["idx"], "turn": max(0, len(q["turns"]) - 1)}  # not written yet → turn 0
    return None


def _role(doc: dict) -> dict:
    return {"roleId": doc.get("roleId"), "roleTitle": doc.get("roleTitle") or doc.get("domain")}  # domain: pre-roles docs


def public_view(doc: dict) -> dict:
    doc = _legacy(doc)
    completed = doc["status"] == "completed"
    return {
        "id": str(doc["_id"]), **_role(doc), "mode": doc["mode"],
        "status": doc["status"], "createdAt": _aware(doc["createdAt"]), "completedAt": _aware(doc.get("completedAt")),
        "questions": [public_question(q, completed) for q in doc["questions"]],
        "current": current_turn(doc) if doc["status"] == "in_progress" else None,
        "overall": doc.get("overall"), "speech": doc.get("speech") if completed else None,
        "visual": doc.get("visual") if completed else None,
        "confidenceBreakdown": doc.get("confidenceBreakdown") if completed else None, "report": doc.get("report"),
        "limits": {"timeLimitSec": cfg.TIME_LIMIT_SEC, "followUpTimeLimitSec": cfg.FOLLOWUP_TIME_LIMIT_SEC,
                   "graceSec": cfg.GRACE_SEC, "maxAnswerChars": cfg.MAX_ANSWER_CHARS},
        # blockPaste: copied from INTERVIEW_BLOCK_PASTE at creation; older sessions without it → false
        "config": {"blockPaste": bool(doc.get("blockPaste", False)), "cameraPresence": doc.get("cameraPresence", True)},
        "serverTime": now(),
    }


def summary_view(doc: dict) -> dict:
    return {"id": str(doc["_id"]), **_role(doc), "mode": doc["mode"],
            "status": doc["status"], "createdAt": _aware(doc["createdAt"]), "completedAt": _aware(doc.get("completedAt")),
            "questionCount": len(doc["questions"]), "overall": doc.get("overall")}


def _legacy(doc: dict) -> dict:
    """Read-only view of an interview stored before turns existed (one answer per question): one main turn each."""
    if not doc["questions"] or "turns" in doc["questions"][0]:
        return doc
    by_idx = {a["qIdx"]: a for a in doc.get("answers", [])}
    questions = []
    for q in doc["questions"]:
        a = by_idx.get(q["idx"])
        turn = {"t": 0, "kind": "main", "prompt": q["text"], "timeLimitSec": q["timeLimitSec"], "startedAt": q.get("startedAt"),
                "answer": ({k: a.get(k) for k in ("text", "source", "skipped", "durationSec", "timeExceeded")} if a else None)}
        ev = ({**{k: a.get(k) for k in EVALUATION_KEYS}, "followUpsAsked": 0} if a and a.get("evalStatus") == "done" else None)
        questions.append({**q, "turns": [turn], "evaluation": ev, "status": "done" if a else "open",
                          "evalStatus": a.get("evalStatus") if a else None})
    return {**doc, "questions": questions}


# ── create ──────────────────────────────────────────────────────────────────
async def allowed_role(user_id: str, role_id: str) -> dict:
    """The selected career (still in the user's matches) from CoreServices, else 403 ROLE_NOT_SELECTED."""
    try:
        roles = await core_client.get_interview_roles(user_id, role_id)
    except core_client.CoreUnavailable as exc:
        raise InterviewError(503, exc.code, "Career matching is temporarily unavailable. Please try again shortly.")
    role = next((r for r in roles if r.get("roleId") == role_id), None)
    if not role:
        raise InterviewError(403, "ROLE_NOT_SELECTED",
                             "Select this career on Career Matches first to practise interviews for it.")
    return role


async def create(db, user_id: str, role_id: str, mode: str) -> dict:
    # One standard level (no difficulty choice): new sessions store no difficulty; old sessions keep theirs in the
    # database, but no view returns it.
    # Module 10 batch 2: the admin settings in use now (Core, cached ~60 s; defaults when Core is down). The topic
    # minutes and the camera-presence switch are copied onto the session, so later changes never touch it.
    values = await admin_settings.get_settings()
    if mode not in admin_settings.modes(values):
        raise InterviewError(400, "VOICE_MODE_OFF", "Voice mode is not available right now. Please choose text mode.")
    max_per_day = values[admin_settings.MAX_PER_DAY]
    budgets = admin_settings.topic_budget_sec(values)
    await expire_stale(db, user_id)
    running = await db[SESSIONS].find_one({"userId": user_id, "status": "in_progress"}, {"_id": 1})
    if running:
        raise InterviewError(409, "INTERVIEW_IN_PROGRESS", "You already have an interview in progress. Finish or abandon it first.",
                             data={"id": str(running["_id"])})
    if settings.INTERVIEW_LIMITS_ENABLED:  # the daily limit is off for now (testing)
        today = await db[SESSIONS].count_documents({"userId": user_id, "createdAt": await day_count_filter(db, user_id, now())})
        if today >= max_per_day:
            raise InterviewError(429, "INTERVIEW_DAILY_LIMIT",
                                 f"You have used today's {max_per_day} mock interviews. The limit resets at 12:00 AM Pakistan time.")
    role = await allowed_role(user_id, role_id)  # nothing sent to the AI for a career that is not selected
    avoid: List[str] = []
    async for d in db[SESSIONS].find({"userId": user_id, "roleId": role_id}, {"questions.text": 1}).sort("createdAt", -1):
        avoid += [q["text"] for q in d.get("questions", []) if q.get("text")]
        if len(avoid) >= cfg.AVOID_LAST:
            break
    avoid = avoid[:cfg.AVOID_LAST]
    try:
        plan, first, prompt_ref = await generation.plan(role, avoid, user_id)
    except LLMError as exc:  # not created → not counted
        logger.warning("interview plan failed code=%s", exc.code)
        raise _llm_error(exc)
    doc = {
        "userId": user_id, "roleId": role_id, "roleTitle": role.get("title") or role_id,
        "roleSkills": list(role.get("requirements") or [])[:10], "mode": mode,
        "status": "in_progress", "plan": plan, "avoidTexts": avoid,
        "questions": [_empty_question(i, slot["category"], budgets.get(slot["category"])) for i, slot in enumerate(plan)],
        "cameraPresence": bool(values[admin_settings.CAMERA]), "topicBudgetSec": budgets,
        "blockPaste": bool(settings.INTERVIEW_BLOCK_PASTE),
        "overall": None, "report": None, "promptRefs": {"questions": prompt_ref},
        "createdAt": now(), "completedAt": None,
    }
    _fill(doc["questions"][0], first, prompt_ref)
    doc["_id"] = (await db[SESSIONS].insert_one(doc)).inserted_id
    logger.info("interview created session=%s slots=%d mode=%s", doc["_id"], len(plan), mode)
    return public_view(doc)


async def list_for(db, user_id: str, limit: int = 50) -> List[dict]:
    await expire_stale(db, user_id)
    return [summary_view(d) async for d in db[SESSIONS].find({"userId": user_id}, {"questions.expectedPoints": 0})
            .sort("createdAt", -1).limit(limit)]


async def get(db, user_id: str, session_id: str) -> dict:
    return public_view(await _own(db, user_id, session_id))


async def delete(db, user_id: str, session_id: str) -> None:
    result = await db[SESSIONS].delete_one({"_id": _oid(session_id), "userId": user_id})
    if not result.deleted_count:
        raise InterviewError(404, "INTERVIEW_NOT_FOUND", "Interview not found.")


# ── the conversation ────────────────────────────────────────────────────────
def _new_turn(t: int, kind: str, prompt: str, limit: int) -> dict:
    return {"t": t, "kind": kind, "prompt": prompt, "timeLimitSec": limit, "startedAt": None, "answer": None}


def _empty_question(idx: int, category: str, topic_budget_sec: Optional[int] = None) -> dict:
    """A plan slot whose question is not written yet (text None, no turns). topic_budget_sec: the topic time for this
    question, fixed when the interview is created (admin setting; default cfg.TOPIC_TIME_BUDGET_SEC)."""
    return {"idx": idx, "category": category, "text": None, "expectedPoints": [],
            "topicBudgetSec": int(topic_budget_sec or cfg.TOPIC_TIME_BUDGET_SEC.get(category, 360)),
            "timeLimitSec": min(cfg.TIME_LIMIT_SEC, cfg.MAX_TIME_LIMIT_SEC), "status": "open", "evalStatus": None,
            "evaluation": None, "transition": None, "turns": [], "note": None, "clarified": False, "offTopic": False,
            "scaffolded": False, "curiosityAsked": False, "rephrases": 0, "offered": False}


def _fill(q: dict, nq, prompt_ref: str) -> None:
    """Writes a generated question into its slot, with its main turn."""
    q.update({"text": nq.text, "expectedPoints": list(nq.expectedPoints), "promptRef": prompt_ref,
              "turns": [_new_turn(0, "main", nq.text, q["timeLimitSec"])]})


def interview_context(doc: dict, next_idx: Optional[int]) -> dict:
    """What the model sees about the interview so far: role, plan, the next slot, the private notes and
    the questions already asked (never earlier answers)."""
    plan = doc.get("plan") or [{"category": q["category"], "topic": ""} for q in doc["questions"]]
    slot = {"slot": next_idx + 1, **plan[next_idx]} if next_idx is not None and next_idx < len(plan) else None
    return {"role": {"title": doc.get("roleTitle") or "", "requirements": doc.get("roleSkills") or []},
            "plan": plan, "next_slot": slot,
            "notes": [{"question": q["idx"] + 1, "note": q["note"]} for q in doc["questions"] if q.get("note")],
            "asked": [q["text"] for q in doc["questions"] if q.get("text")], "avoid": doc.get("avoidTexts") or [],
            "used_transitions": _used_transitions(doc),
            "used_scaffolds": [t["prompt"] for q in doc["questions"] for t in q.get("turns", []) if t["kind"] == "scaffold"]}


async def _write_question(doc: dict, idx: int, previous: dict, user_id: str) -> None:
    """interview_next_question for slot idx (raises LLMError / GenerationFailed)."""
    nq, ref = await generation.next_question(interview_context(doc, idx), previous, user_id)
    _fill(doc["questions"][idx], nq, ref)


def _previous(q: dict) -> dict:
    ev = q.get("evaluation") or {}
    return {"answerType": ev.get("answerType"), "skipped": bool(ev.get("skipped")), "noClearAnswer": bool(ev.get("noClearAnswer"))}


def _turn(doc: dict, idx: int, t: int) -> tuple:
    """(question, turn) for the CURRENT turn only (the conversation goes in order)."""
    if not 0 <= idx < len(doc["questions"]) or not 0 <= t < len(doc["questions"][idx]["turns"]):
        raise InterviewError(404, "TURN_NOT_FOUND", "Question not found.")
    if current_turn(doc) != {"qIdx": idx, "turn": t}:
        raise InterviewError(409, "TURN_NOT_CURRENT", "This is not the current question.", data={"current": current_turn(doc)})
    q = doc["questions"][idx]
    return q, q["turns"][t]


async def _ensure_written(db, doc: dict, idx: int, t: int, user_id: str) -> None:
    """A question that is not written yet (the one before ended without an evaluation) is written first."""
    if 0 <= idx < len(doc["questions"]) and current_turn(doc) == {"qIdx": idx, "turn": t} and t == 0 \
            and not doc["questions"][idx].get("text"):
        try:
            await within_budget(_write_question(doc, idx, _previous(doc["questions"][idx - 1]) if idx else {}, user_id))
        except (LLMError, TimeoutError) as exc:
            logger.warning("interview next question failed session=%s q=%d code=%s", doc["_id"], idx,
                           getattr(exc, "code", type(exc).__name__))
            raise _llm_error(exc)
        except InterviewError:
            raise
        except Exception as exc:  # noqa: BLE001 — an unexpected AI-side failure is "busy", never a 500
            logger.error("interview next question error session=%s q=%d type=%s", doc["_id"], idx, type(exc).__name__)
            raise _llm_error(exc)
        await db[SESSIONS].update_one({"_id": doc["_id"]}, {"$set": {f"questions.{idx}": doc["questions"][idx]}})


async def prepare_turn(db, user_id: str, session_id: str, idx: int, t: int) -> dict:
    """The current turn WITHOUT starting its clock (video mode: the interviewer speaks it first) → {question, turn}."""
    doc = await _own(db, user_id, session_id)
    _open(doc)
    await _ensure_written(db, doc, idx, t, user_id)
    q, turn = _turn(doc, idx, t)
    return {"question": public_question(q), "turn": public_turn(turn), "serverTime": now()}


async def start_turn(db, user_id: str, session_id: str, idx: int, t: int) -> dict:
    """Starts the turn's clock (once) → {question, turn (with remainingSec), serverTime}. A question that is not
    written yet (the one before ended without an evaluation) is written first (interview_next_question)."""
    doc = await _own(db, user_id, session_id)
    _open(doc)
    await _ensure_written(db, doc, idx, t, user_id)
    q, turn = _turn(doc, idx, t)
    if not turn.get("startedAt"):
        await db[SESSIONS].update_one({"_id": doc["_id"], f"questions.{idx}.turns.{t}.startedAt": None},
                                      {"$set": {f"questions.{idx}.turns.{t}.startedAt": now()}})
        doc = await db[SESSIONS].find_one({"_id": doc["_id"]})
        q, turn = doc["questions"][idx], doc["questions"][idx]["turns"][t]
    return {"question": public_question(q), "turn": public_turn(turn), "serverTime": now()}


ZERO_FEEDBACK = {
    "skipped": "This question was skipped.",
    "no_clear_answer": "No clear answer was given.",
    "dont_know": "You said you didn't know this one. Next time, talk through how you'd find out — that still earns credit.",
}


def _zero_evaluation(q: dict, source: str, no_clear_answer: bool = False, dont_know: bool = False) -> dict:
    reason = "dont_know" if dont_know else "no_clear_answer" if no_clear_answer else "skipped"
    return {"scores": {"technical": 0, "problemSolving": 0 if q["category"] == "problem_solving" else None,
                       "clarity": 0, "confidence": 0 if source == "speech" else None},
            "coveredPoints": [], "missedPoints": list(q["expectedPoints"]), "feedback": ZERO_FEEDBACK[reason],
            "answerType": {"dont_know": "dont_know", "no_clear_answer": "non_answer"}.get(reason), "followUpsAsked": 0,
            "skipped": reason == "skipped", "noClearAnswer": reason == "no_clear_answer", "dontKnow": reason == "dont_know",
            "scaffolded": bool(q.get("scaffolded")), "wpm": None, "fillerCount": None}


def _real(answer: Optional[dict]) -> bool:
    return bool(answer) and not answer["skipped"] and not any(
        answer.get(k) for k in ("nonAnswer", "dontKnow", "clarifyRequest", "candidateQuestion"))


def _real_answers(q: dict) -> List[str]:
    """The candidate's real answers to the question (no skips, non-answers, "I don't know" or clarification requests)."""
    return [t["answer"]["text"] for t in q["turns"] if _real(t.get("answer"))]


def _spoken(q: dict) -> tuple:
    """(joined text, total seconds, any) of the question's spoken real answers (wpm / fillers over all turns)."""
    spoken = [t["answer"] for t in q["turns"] if _real(t.get("answer")) and t["answer"]["source"] == "speech"]
    return " ".join(a["text"] for a in spoken), sum(a.get("durationSec") or 0 for a in spoken), bool(spoken)


def _followups(q: dict) -> int:
    return sum(1 for t in q["turns"] if t["kind"] == "followup")


def topic_time_left(q: dict) -> int:
    """Seconds of the question's topic time budget left: the candidate's answer time, clarification requests excluded."""
    used = sum(t["answer"].get("durationSec") or 0 for t in q["turns"]
               if t.get("answer") and not t["answer"].get("clarifyRequest"))
    budget = q.get("topicBudgetSec") or cfg.TOPIC_TIME_BUDGET_SEC.get(q["category"], 360)  # older sessions: the constant
    return int(round(budget - used))


def _state(q: dict) -> dict:
    """What the model knows about the conversation on this question (it decides when to stop probing): counters, the
    points the candidate already addressed (never re-ask them) and the follow-ups / rephrasings already asked."""
    return {"followUpsAsked": _followups(q), "rephrasesSoFar": int(q.get("rephrases") or 0),
            "clarificationAsked": bool(q.get("clarified")), "scaffoldAsked": bool(q.get("scaffolded")),
            "curiosityAsked": bool(q.get("curiosityAsked")), "topicTimeLeftSec": max(0, topic_time_left(q)),
            "alreadyAddressed": list((q.get("evaluation") or {}).get("coveredPoints") or []),
            "askedOnThisQuestion": [t["prompt"] for t in q["turns"] if t["kind"] != "main"],
            "candidateQuestionsSoFar": int(q.get("candidateQuestions") or 0)}


def recent_transitions(doc: dict, n: int = 3) -> List[str]:
    """The interview's last n transitions (the model varies how it starts the next one)."""
    return _used_transitions(doc)[-n:]


def _used_transitions(doc: dict) -> List[str]:
    return [q["transition"] for q in doc["questions"] if q.get("transition")]


def time_up_line(doc: dict) -> str:
    """A polite "we're out of time" line not used yet in this interview (a reused one is avoided)."""
    used = " ".join(_used_transitions(doc))
    return next((line for line in TIME_UP_TRANSITIONS if line not in used), TIME_UP_TRANSITIONS[0])


def pick_transition(doc: dict, preferred: Optional[str]) -> str:
    """The preferred line unless it was already used in this interview; else the first unused neutral line."""
    used = {schemas.norm(t) for t in _used_transitions(doc)}
    for line in ((preferred,) if preferred else ()) + NEUTRAL_TRANSITIONS:
        if schemas.norm(line) not in used:
            return line
    return preferred or DEFAULT_TRANSITION


def _evaluation(q: dict, ev, prompt_ref: str) -> dict:
    """The stored evaluation of the whole question from the model's latest combined evaluation (capped scores)."""
    words = scoring.word_count(" ".join(_real_answers(q)))
    expected = len(q["expectedPoints"])
    text, seconds, spoken = _spoken(q)
    cap = SCAFFOLD_SCORE_CAP if q.get("scaffolded") else 100  # an answer that needed a scaffold earns at most 50

    def capped(value):
        value = scoring.capped(value, len(ev.coveredPoints), expected, words)
        return None if value is None else min(value, cap)
    return {"scores": {"technical": capped(ev.technicalAccuracy), "problemSolving": capped(ev.problemSolving),
                       "clarity": ev.clarity, "confidence": ev.confidence},
            "coveredPoints": ev.coveredPoints, "missedPoints": ev.missedPoints, "feedback": ev.feedback,
            "answerType": ev.answerType, "followUpsAsked": _followups(q), "skipped": False, "noClearAnswer": False,
            "dontKnow": False, "scaffolded": bool(q.get("scaffolded")),
            "wpm": scoring.wpm(text, seconds) if spoken else None,
            "fillerCount": scoring.filler_count(text) if spoken else None, "promptRef": prompt_ref}


def _end(doc: dict, q: dict, transition: Optional[str]) -> None:
    q.update({"status": "done", "evalStatus": "done", "transition": pick_transition(doc, transition)})
    if q.get("evaluation"):
        q["evaluation"]["followUpsAsked"] = _followups(q)


def _ask(q: dict, kind: str, prompt: str, limit: int) -> None:
    """Adds an interviewer turn that keeps the question open."""
    q["evalStatus"] = "done" if q.get("evaluation") else None
    q["turns"].append(_new_turn(len(q["turns"]), kind, prompt, limit))


def _non_answer(doc: dict, q: dict, turn: dict, source: str, stayed: Optional[bool] = None) -> None:
    """First non-answer on a question → ask once for a real answer; the second → move on (0 if nothing real was said).
    Right after "Let's stay with the question:" → move on kindly at once."""
    turn["answer"]["nonAnswer"] = True
    if q.pop("stayed", False) if stayed is None else stayed:
        if not q.get("evaluation"):
            q["evaluation"] = _zero_evaluation(q, source, no_clear_answer=True)
        _end(doc, q, STAY_MOVE_ON)
        return
    if not q.get("clarified"):
        q["clarified"] = True
        _ask(q, "clarify", CLARIFY_PROMPT, turn["timeLimitSec"])
        return
    if not q.get("evaluation"):
        q["evaluation"] = _zero_evaluation(q, source, no_clear_answer=True)
    _end(doc, q, MOVE_ON_TRANSITION)


def _rephrase(doc: dict, q: dict, turn: dict, source: str, rephrased: Optional[str]) -> None:
    """A request to rephrase: the same question in simpler words (not scored, no topic time), MAX_REPHRASES times;
    then the interviewer offers to move on; asked again → move on."""
    turn["answer"]["clarifyRequest"] = True
    if int(q.get("rephrases") or 0) < cfg.MAX_REPHRASES:
        q["rephrases"] = int(q.get("rephrases") or 0) + 1
        _ask(q, "rephrase", rephrased or f"Let me put it another way: {q['text']}", q["timeLimitSec"])
    elif not q.get("offered"):
        q["offered"] = True
        _ask(q, "offer", OFFER_PROMPT, q["timeLimitSec"])
    else:
        if not q.get("evaluation"):
            q["evaluation"] = _zero_evaluation(q, source)
        _end(doc, q, MOVE_ON_TRANSITION)


def _dont_know(doc: dict, q: dict, turn: dict, source: str, scaffold: Optional[str], transition: Optional[str]) -> None:
    """First "I don't know" with nothing real said yet → the model's scaffold question (on the question's own topic,
    never one used before — else it was dropped after the corrective retry); no acceptable scaffold, or not the first
    time → move on kindly with a neutral line."""
    turn["answer"]["dontKnow"] = True
    if scaffold and not q.get("scaffolded") and not _real_answers(q):
        q["scaffolded"] = True
        _ask(q, "scaffold", scaffold, cfg.FOLLOWUP_TIME_LIMIT_SEC)
        return
    if not q.get("evaluation"):
        q["evaluation"] = _zero_evaluation(q, source, dont_know=True)
    _end(doc, q, transition or DONT_KNOW_TRANSITION)


ASK_KINDS = ("rephrase", "offer", "clarify", "scaffold", "reply")


def _reask_prompt(q: dict) -> str:
    """The question the candidate is on (the last question / follow-up / rephrasing / scaffold, not a reply)."""
    return next((t["prompt"] for t in reversed(q["turns"]) if t["kind"] in ("main", "followup", "rephrase", "scaffold")),
                q.get("text") or "")


def _reask_limit(q: dict) -> int:
    turn = next((t for t in reversed(q["turns"]) if t["kind"] in ("main", "followup", "rephrase", "scaffold")), None)
    return (turn or {}).get("timeLimitSec") or q["timeLimitSec"]


def _next_step(doc: dict, q: dict) -> dict:
    if q["status"] != "done":
        turn = q["turns"][-1]
        return {"next": turn["kind"] if turn["kind"] in ASK_KINDS else "followup", "prompt": turn["prompt"],
                "qIdx": q["idx"], "turn": turn["t"]}
    if q["idx"] + 1 < len(doc["questions"]):
        return {"next": "question", "transition": q["transition"], "qIdx": q["idx"] + 1, "turn": 0}
    return {"next": "complete", "transition": q["transition"]}


async def answer_turn(db, user_id: str, session_id: str, idx: int, t: int, text: str, source: str,
                      duration_sec: Optional[float] = None, skipped: bool = False,
                      visual_metrics: Optional[dict] = None, speech_metrics: Optional[dict] = None,
                      paste_attempts: int = 0) -> dict:
    """Answers the current turn → {next: "followup" | "rephrase" | "offer" | "clarify" | "scaffold", prompt} |
    {next: "question", transition} | {next: "complete", transition}. An LLM failure stores the answer with evalStatus
    "failed" and raises (503 …): post the same turn again."""
    doc = await _own(db, user_id, session_id)
    _open(doc)
    q, turn = _turn(doc, idx, t)
    if not turn.get("startedAt"):
        raise InterviewError(409, "TURN_NOT_STARTED", "Start the question before answering it.")
    if turn.get("answer") and q.get("evalStatus") not in ("failed", "pending"):
        raise InterviewError(409, "ALREADY_ANSWERED", "This question was already answered.")

    elapsed = max(0.0, (now() - _aware(turn["startedAt"])).total_seconds())
    duration = min(elapsed, duration_sec) if duration_sec is not None and duration_sec >= 0 else elapsed
    text = (text or "").strip()[:cfg.MAX_ANSWER_CHARS]
    skipped = bool(skipped) or not text
    turn["answer"] = {"text": "" if skipped else text, "source": source, "skipped": skipped,
                      "durationSec": round(duration, 1), "timeExceeded": elapsed > turn["timeLimitSec"] + cfg.GRACE_SEC}
    if doc.get("blockPaste"):  # blocked paste / drop attempts on this answer (admin view only; never scored)
        turn["answer"]["pasteAttempts"] = max(0, int(paste_attempts or 0))
    if source == "speech" and not skipped:  # delivery metrics of this spoken answer
        turn["answer"].update({"wpm": scoring.wpm(text, duration), "fillerCount": scoring.filler_count(text)})
        # numbers measured on the device (validated by the route); camera presence off (admin setting, fixed at creation)
        # → not recorded, the same as a user who denies the camera: Confidence without Presence
        if doc["mode"] == "video" and visual_metrics and doc.get("cameraPresence", True):
            turn["answer"]["visual"] = {k: visual_metrics[k] for k in (
                "facePresentPct", "attentionOnScreenPct", "uprightCenteredPct", "headStability", "blinkRatePerMin",
                "framesAnalysed", "calibrated")}
        if speech_metrics:  # hesitation timing measured in the browser
            turn["answer"]["speechMetrics"] = {k: speech_metrics[k] for k in (
                "longPauseCount", "longPausesPerMin", "silenceRatio", "answerSec")}
    next_idx = idx + 1 if idx + 1 < len(doc["questions"]) else None
    error, kind = None, "skip"
    if skipped:  # no LLM call; the next question is written when it is started
        if not q.get("evaluation"):
            q["evaluation"] = _zero_evaluation(q, source)
        _end(doc, q, q.get("lastTransition") if q["evaluation"].get("answerType") else DEFAULT_TRANSITION)
    elif not schemas.has_letters(text):  # no letters at all → treated as empty: no LLM call
        kind = "no_letters"
        _non_answer(doc, q, turn, source)
    else:
        kind = "eval"
        # the answer is saved BEFORE the LLM call (evalStatus pending): a busy / failed evaluation never loses it
        await db[SESSIONS].update_one({"_id": doc["_id"]}, {"$set": {f"questions.{idx}.turns.{t}.answer": turn["answer"],
                                                                     f"questions.{idx}.evalStatus": "pending"}})
        before = copy.deepcopy(q)
        timed_out = elapsed >= turn["timeLimitSec"] - 1  # the answer timer ran out (auto-submitted at 0)
        try:
            await within_budget(_evaluate(doc, q, turn, source, next_idx, user_id, timed_out))
        except InterviewError:
            raise
        except Exception as exc:  # noqa: BLE001 — LLM errors, the turn budget, anything unexpected: never a 500
            if not isinstance(exc, (LLMError, TimeoutError)):
                logger.error("interview evaluation error session=%s q=%d type=%s", doc["_id"], idx, type(exc).__name__)
            q.clear()
            q.update(before)
            q["evalStatus"] = "failed"
            error = exc
    updates = {f"questions.{idx}": q}
    if next_idx is not None and doc["questions"][next_idx].get("text"):
        updates[f"questions.{next_idx}"] = doc["questions"][next_idx]
    await db[SESSIONS].update_one({"_id": doc["_id"]}, {"$set": updates})
    logger.info("interview answer session=%s q=%d turn=%d kind=%s source=%s len=%d duration=%.1f late=%s path=%s eval=%s "
                "type=%s followups=%d", doc["_id"], idx, t, turn["kind"], source, len(text), duration,
                turn["answer"]["timeExceeded"], kind,
                f"failed:{getattr(error, 'code', type(error).__name__)}" if error else q.get("evalStatus"),
                q.get("lastType"), _followups(q))
    if error:
        raise _llm_error(error)
    return _next_step(doc, q)


async def _close(doc: dict, q: dict, ev, ref: str, next_idx: Optional[int], ictx: dict, transition: Optional[str],
                 user_id: str) -> None:
    """Ends the question and writes the next one (the evaluation's nextQuestion, else interview_next_question)."""
    _end(doc, q, transition)
    if next_idx is not None and not doc["questions"][next_idx].get("text"):
        nq = generation.valid_next(ev.nextQuestion, ictx) if ev is not None else None
        if nq is not None:
            _fill(doc["questions"][next_idx], nq, ref)
        else:  # missing / invalid → one separate call (its failure → evalStatus failed → retry)
            await _write_question(doc, next_idx, {"answerType": getattr(ev, "answerType", None), "skipped": False}, user_id)


def _store(q: dict, ev, ref: str) -> None:
    q["evaluation"] = _evaluation(q, ev, ref)  # the latest combined evaluation replaces the earlier one
    q["evalStatus"] = "done"
    q["note"] = ev.note or q.get("note")
    q["offTopic"] = bool(q.get("offTopic")) or ev.answerType == "off_topic"
    q["lastTransition"] = ev.transition or None


async def _evaluate(doc: dict, q: dict, turn: dict, source: str, next_idx: Optional[int], user_id: str,
                    timed_out: bool = False) -> None:
    """ONE evaluation call: the model classifies the latest reply and proposes the next move; code applies it (time
    budget, hidden cap, one curiosity follow-up, one scaffold) and ends the question with the next question from the
    evaluation, else one interview_next_question call. Raises LLMError."""
    answers = _real_answers(q)
    ictx = interview_context(doc, next_idx)
    pauses = (turn.get("answer") or {}).get("speechMetrics") or {}
    state = {**_state(q), "recentTransitions": recent_transitions(doc),
             "latestAnswerPauses": ({"longPauseCount": pauses.get("longPauseCount"), "silenceRatio": pauses.get("silenceRatio")}
                                    if pauses else None)}
    probes = [t["prompt"] for t in q["turns"] if t["kind"] in ("followup", "scaffold")]
    if len(answers) == 1 and not probes:
        ev, ref, salvaged = await generation.evaluate(ictx, q, answers[0], source, state, user_id)
    else:
        ev, ref, salvaged = await generation.evaluate_followup(ictx, q, answers, probes, source, state, user_id)
    q["lastType"] = ev.answerType
    if salvaged:
        logger.info("interview evaluation salvaged session=%s q=%d", doc["_id"], q["idx"])
    if ev.answerType == "clarify_request":
        _rephrase(doc, q, turn, source, ev.followUp)
        return
    stayed = bool(q.pop("stayed", False))  # the last interviewer turn was "Let's stay with the question:"
    if ev.answerType == "candidate_question":
        await _candidate_question(doc, q, turn, ev, ref, next_idx, ictx, timed_out, user_id, stayed)
        return
    if ev.answerType == "non_answer":
        _non_answer(doc, q, turn, source, stayed)
        return
    if ev.answerType == "dont_know":
        _dont_know(doc, q, turn, source, None if q.get("scaffolded") else ev.followUp, ev.transition)
        return
    _store(q, ev, ref)
    wants = ev.followUp and not q.get("scaffolded") and _followups(q) < cfg.FOLLOWUP_SAFETY_CAP
    out_of_time = timed_out or (wants and topic_time_left(q) <= 0)  # moving on BECAUSE of time
    may_follow = wants and not out_of_time
    curiosity = ev.answerType == "good" and not q.get("curiosityAsked")
    if may_follow and (ev.answerType in ("partial", "off_topic") or curiosity):
        q["curiosityAsked"] = bool(q.get("curiosityAsked")) or curiosity
        if ev.answerType in ("partial", "off_topic"):  # a probe that was needed (the prompting penalty)
            q["probesNeeded"] = int(q.get("probesNeeded") or 0) + 1
        q["turns"].append(_new_turn(len(q["turns"]), "followup", ev.followUp, cfg.FOLLOWUP_TIME_LIMIT_SEC))
        q["evaluation"]["followUpsAsked"] = _followups(q)
        return
    await _close(doc, q, ev, ref, next_idx, ictx, time_up_line(doc) if out_of_time else ev.transition, user_id)


async def _candidate_question(doc: dict, q: dict, turn: dict, ev, ref: str, next_idx: Optional[int], ictx: dict,
                              timed_out: bool, user_id: str, stayed: bool = False) -> None:
    """The candidate asked the interviewer: the brief reply, then the question again (a "reply" turn) — or, out of time,
    the reply followed by a time-up line. After MAX_CANDIDATE_QUESTIONS replies: "Let's stay with the question:" + the
    question again (no reply); one more right after that moves on. A mixed reply (part answer + question) is evaluated
    too."""
    if ev.containsAnswer:
        _store(q, ev, ref)
    else:
        turn["answer"]["candidateQuestion"] = True  # not scored: no Language / Delivery from it
    if stayed:  # a 4th question in a row instead of an answer → move on kindly (no reply)
        q["candidateQuestions"] = int(q.get("candidateQuestions") or 0) + 1
        if not q.get("evaluation"):
            q["evaluation"] = _zero_evaluation(q, turn["answer"]["source"], no_clear_answer=True)
        await _close(doc, q, ev, ref, next_idx, ictx, STAY_MOVE_ON, user_id)
        return
    reply = ev.followUp
    if timed_out or topic_time_left(q) <= 0:
        await _close(doc, q, ev, ref, next_idx, ictx, " ".join(x for x in (reply, time_up_line(doc)) if x), user_id)
        return
    asked = int(q.get("candidateQuestions") or 0)
    q["candidateQuestions"] = asked + 1
    reask = _reask_prompt(q)
    if reply and asked < cfg.MAX_CANDIDATE_QUESTIONS:
        _ask(q, "reply", f"{reply} {reask}", _reask_limit(q))
        return
    _ask(q, "reply", f"{STAY_WITH_QUESTION} {reask}", _reask_limit(q))  # no AI explanation
    q["stayed"] = asked >= cfg.MAX_CANDIDATE_QUESTIONS


# ── complete / abandon ──────────────────────────────────────────────────────
async def _write_report(db, doc: dict, user_id: str) -> dict:
    try:
        rep, prompt_ref = await generation.report(doc, user_id)
        report = {"status": "done", "summary": rep.summary, "strengths": rep.strengths, "improvements": rep.improvements,
                  "promptRef": prompt_ref}
    except LLMError as exc:
        logger.warning("interview report failed session=%s code=%s", doc["_id"], exc.code)
        report = {"status": "failed", "code": exc.code}
    await db[SESSIONS].update_one({"_id": doc["_id"]}, {"$set": {"report": report}})
    doc["report"] = report
    return doc


def _visuals(q: dict) -> List[dict]:
    return [t["answer"].get("visual") for t in q["turns"]
            if _real(t.get("answer")) and t["answer"]["source"] == "speech" and t["answer"].get("visual")]


def _scoring_entry(q: dict) -> dict:
    """One question as scoring.overall expects it (an "answer"): the evaluation + speech (and visual) over all turns."""
    ev = q["evaluation"]
    text, _seconds, spoken = _spoken(q)
    visuals = _visuals(q)
    presence = [v for v in (scoring.presence(m) for m in visuals) if v is not None]
    turn_answers = [t["answer"] for t in q["turns"] if _real(t.get("answer")) and t["answer"]["source"] == "speech"]
    # Delivery: every spoken answer except clarification requests and questions to the interviewer
    delivery_turns = [t["answer"] for t in q["turns"] if t.get("answer") and t["answer"]["source"] == "speech"
                      and not t["answer"]["skipped"] and not t["answer"].get("clarifyRequest")
                      and not t["answer"].get("candidateQuestion")]
    return {"qIdx": q["idx"], "source": "speech" if spoken else "text", "skipped": bool(ev.get("skipped")),
            "text": text, "scores": ev.get("scores") or {}, "wpm": ev.get("wpm"), "fillerCount": ev.get("fillerCount"),
            "presence": sum(presence) / len(presence) if presence else None, "visuals": visuals,
            "turnAnswers": turn_answers, "deliveryTurns": delivery_turns, "answerType": ev.get("answerType"),
            "dontKnow": bool(ev.get("dontKnow")), "noClearAnswer": bool(ev.get("noClearAnswer"))}


async def complete(db, user_id: str, session_id: str) -> dict:
    doc = await _own(db, user_id, session_id)
    if doc["status"] == "completed":
        if (doc.get("report") or {}).get("status") == "failed":  # calling complete again retries the report
            doc = await _write_report(db, doc, user_id)
        return public_view(doc)
    _open(doc)
    failed = [q["idx"] for q in doc["questions"] if q.get("evalStatus") in ("failed", "pending")]
    if failed:
        raise InterviewError(409, "EVALUATION_PENDING", "Some answers are not evaluated yet. Retry them first.",
                             data={"qIdx": failed})
    source = "speech" if doc["mode"] == "video" else "text"
    for q in doc["questions"]:  # never answered / never written → skipped (0); an open follow-up → the latest stands
        if not q.get("evaluation"):
            q["evaluation"] = _zero_evaluation(q, source)
        penalty = scoring.prompting_penalty(q.get("probesNeeded"), cfg.PROMPTING_PENALTY_PER_PROBE, cfg.PROMPTING_PENALTY_MAX)
        if penalty and not q["evaluation"].get("skipped"):
            q["evaluation"]["scores"] = scoring.penalised(q["evaluation"]["scores"], penalty)
        q["evaluation"]["promptingPenalty"] = penalty if not q["evaluation"].get("skipped") else 0
        q["status"] = "done"
        if not q.get("transition"):
            q["transition"] = pick_transition(doc, q.get("lastTransition"))
    entries = [_scoring_entry(q) for q in doc["questions"]]
    totals = scoring.overall(doc["questions"], entries, doc["mode"])
    if doc["mode"] != "text":  # the Confidence parts, overall and per question (for the report)
        breakdown = scoring.confidence_breakdown(doc["questions"], entries)
        per_question = breakdown.pop("perQuestion")
        doc["confidenceBreakdown"] = breakdown
        for q in doc["questions"]:
            if q["idx"] in per_question:
                q["evaluation"]["confidenceParts"] = per_question[q["idx"]]
    else:
        doc["confidenceBreakdown"] = None
    spoken = [t["answer"] for q in doc["questions"] for t in q["turns"]
              if _real(t.get("answer")) and t["answer"]["source"] == "speech"]
    doc["speech"] = scoring.pace(spoken)  # the overall pace over every spoken answer (None without speech)
    doc["visual"] = scoring.presence_summary([v for q in doc["questions"] for v in _visuals(q)])
    done = await db[SESSIONS].find_one_and_update(
        {"_id": doc["_id"], "status": "in_progress"},
        {"$set": {"questions": doc["questions"], "overall": totals, "speech": doc["speech"], "visual": doc["visual"],
                  "confidenceBreakdown": doc["confidenceBreakdown"],
                  "status": "completed",
                  "completedAt": now()}},
        return_document=True)
    if not done:
        raise InterviewError(409, "INTERVIEW_COMPLETED", "This interview is already completed.")
    logger.info("interview completed session=%s total=%s followups=%d", doc["_id"], totals["total"],
                sum(q["evaluation"].get("followUpsAsked") or 0 for q in doc["questions"]))
    done = await _write_report(db, done, user_id)
    return public_view(done)


async def abandon(db, user_id: str, session_id: str) -> dict:
    doc = await _own(db, user_id, session_id)
    _open(doc)
    await db[SESSIONS].update_one({"_id": doc["_id"], "status": "in_progress"}, {"$set": {"status": "abandoned"}})
    doc["status"] = "abandoned"
    return public_view(doc)


# ── internal (Module 9 / account deletion) ──────────────────────────────────
async def summary_for(db, user_id: str) -> dict:
    await expire_stale(db, user_id)
    completed = [d async for d in db[SESSIONS].find({"userId": user_id, "status": "completed"},
                                                    {"overall": 1, "completedAt": 1, "roleId": 1, "roleTitle": 1, "domain": 1,
                                                     "mode": 1})
                 .sort("completedAt", -1)]
    latest = completed[0] if completed else None
    return {
        "completed": len(completed),
        "lastCompletedAt": _aware(latest["completedAt"]) if latest else None,
        "latest": ({**_role(latest), **(latest.get("overall") or {})} if latest else None),
        "trend": [d["overall"]["total"] for d in reversed(completed[:5]) if d.get("overall")],
        "byRole": _by_role(completed),
        "history": [{"sessionId": str(d["_id"]), "completedAt": _aware(d["completedAt"]), **_role(d),
                     "mode": d.get("mode"), **_categories(d)}
                    for d in reversed(completed[:SUMMARY_HISTORY])],
    }


# Module 9 (Career Readiness Dashboard): per-role numbers and the recent history, from completed interviews only.
SUMMARY_HISTORY = 20  # history: the last 20 completed interviews, oldest first
SUMMARY_ROLE_LAST_N = 3  # byRole.avgLast3Total: the mean total of the role's last 3 completed interviews
_CATEGORIES = ("technical", "communication", "problemSolving", "confidence", "total")


def _categories(doc: dict) -> dict:
    overall = doc.get("overall") or {}
    return {k: overall.get(k) for k in _CATEGORIES}


def _by_role(completed: List[dict]) -> List[dict]:
    """One entry per roleId (newest interview first in `completed`); interviews without a roleId (created before
    roles existed) are left out, because they cannot be joined to a career."""
    groups: Dict[str, List[dict]] = {}
    for d in completed:
        if d.get("roleId"):
            groups.setdefault(d["roleId"], []).append(d)
    out = []
    for role_id, docs in groups.items():
        totals = [d["overall"]["total"] for d in docs[:SUMMARY_ROLE_LAST_N]
                  if isinstance((d.get("overall") or {}).get("total"), (int, float))]
        out.append({**_role(docs[0]), "roleId": role_id, "completed": len(docs),
                    "lastCompletedAt": _aware(docs[0]["completedAt"]),
                    "avgLast3Total": round(sum(totals) / len(totals), 1) if totals else None,
                    "latest": _categories(docs[0])})
    return out


async def delete_user(db, user_id: str) -> int:
    return (await db[SESSIONS].delete_many({"userId": user_id})).deleted_count


async def delete_account(db, user_id: str) -> dict:
    """Account deleted (audit 2026-12-05 batch 1): the user's interviews and every user-linked LLM record in
    interview_db — cached outputs, usage records, the user's quota counters. Global counters stay. Idempotent."""
    from app.services.llm import cache as llm_cache
    from app.services.llm.limits import LIMITS
    from app.services.llm.usage import USAGE

    ref = llm_cache.user_ref(user_id)
    return {
        "deleted": await delete_user(db, user_id),
        "llm_cache": await llm_cache.delete_user(db, ref),
        "llm_usage": (await db[USAGE].delete_many({"user_ref": ref})).deleted_count,
        "llm_limits": (await db[LIMITS].delete_many({"_id": {"$regex": f"^user:{ref}:"}})).deleted_count,
        "limit_resets": (await db[LIMIT_RESETS].delete_many({"userId": user_id})).deleted_count,
    }
