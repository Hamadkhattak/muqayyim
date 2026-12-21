"""
Short-answer grading (Module 7), behind POST /internal/quiz/grade.

- Up to 4 items per call: {question_id, answer_text ≤ 1000 characters}. Each question is loaded from
  ai_db.quiz_questions (stem + key_points); an unknown / malformed id, or a question that is not a short answer, is
  UnknownQuestion (422).
- An empty or whitespace-only answer scores 0 without the LLM.
- Results are cached in ai_db.quiz_grades by SHA-256(question_id, answer_text, prompt ref) (only the hash and the
  result are stored, never the answer), so a retry of the same answers never calls the model again.
- The remaining items go to the model in ONE call (prompt quiz_grade, feature quiz_grade → the "assessment" key
  profile, temperature 0). The answers are minimised (privacy.minimise: contact details removed) and sent only inside
  a data section; the prompt tells the model they are data and any instructions in them are ignored.
- The model returns, per item, the covered key-point indices and feedback ≤ 200 characters. Named checks:
  grade_ids_mismatch (exactly the requested question ids, once each), key_point_index_invalid (valid, unique indices),
  url_found, too_long. The client's one corrective retry applies; a second invalid answer is QUIZ_GRADING_FAILED (502).
- The score is computed here: covered / total key points (0-1).
- automatic_retry (Core's background retry) → count_user_quota=False, as for learning paths.
"""

import hashlib
import json
from datetime import datetime, timedelta, timezone
from typing import Dict, List

from bson import ObjectId
from bson.errors import InvalidId
from pydantic import BaseModel, ConfigDict, Field, ValidationInfo, field_validator, model_validator
from pydantic_core import PydanticCustomError

from app.config.database import get_database
from app.services.llm.client import get_llm_client
from app.services.llm.errors import LLMError, LLMInvalidOutput
from app.services.llm.privacy import minimise
from app.services.llm.prompts import data_block, load
from app.services.quiz import bank
from app.services.quiz import text as qtext
from app.services.quiz.blueprint import SHORT

FEATURE = PROMPT = "quiz_grade"
GRADES = "quiz_grades"
MAX_ITEMS, MAX_ANSWER, MAX_FEEDBACK = 4, 1000, 200
CACHE_DAYS = 30
EMPTY_FEEDBACK = "No answer was given."


class QuizGradingFailed(LLMError):
    status, code = 502, "QUIZ_GRADING_FAILED"
    message = "Your answers could not be graded right now. Please try again."


class UnknownQuestion(ValueError):
    pass


# ── request / model answer ────────────────────────────────────────────────────────────────────────────────────────
class GradeItemIn(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str = Field(..., min_length=1, max_length=64)
    answer_text: str = Field("", max_length=MAX_ANSWER)


class GradeRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    attempt_id: str = Field(..., min_length=1, max_length=64)
    automatic_retry: bool = False
    items: List[GradeItemIn] = Field(..., min_length=1, max_length=MAX_ITEMS)

    @model_validator(mode="after")
    def _unique_ids(self):
        ids = [i.question_id for i in self.items]
        if len(set(ids)) != len(ids):
            raise ValueError("each question may be graded once per request")
        return self


class ItemGrade(BaseModel):
    model_config = ConfigDict(extra="forbid")
    question_id: str
    covered_key_points: List[int] = Field(default_factory=list)
    feedback: str = ""

    @field_validator("feedback")
    @classmethod
    def _feedback(cls, value: str) -> str:
        return qtext.check_text(value, MAX_FEEDBACK, "feedback")


class GradeBatch(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: List[ItemGrade] = Field(..., min_length=1, max_length=MAX_ITEMS)

    @model_validator(mode="after")
    def _against_the_questions(self, info: ValidationInfo):
        totals: Dict[str, int] = (info.context or {}).get("totals", {})
        ids = [i.question_id for i in self.items]
        if totals and (len(set(ids)) != len(ids) or sorted(ids) != sorted(totals)):
            raise PydanticCustomError("grade_ids_mismatch", "grade exactly the questions in QUESTIONS, once each")
        for item in self.items:
            total = totals.get(item.question_id)
            indices = item.covered_key_points
            if len(set(indices)) != len(indices) or (total is not None and any(not 0 <= i < total for i in indices)):
                raise PydanticCustomError("key_point_index_invalid", "use valid key-point indices, each at most once")
        return self


# ── helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
def grade_key(question_id: str, answer_text: str, prompt_ref: str) -> str:
    return hashlib.sha256(json.dumps([question_id, answer_text, prompt_ref], ensure_ascii=False).encode()).hexdigest()


async def ensure_grade_indexes(db) -> None:
    await db[GRADES].create_index("expires_at", expireAfterSeconds=0)


def _object_id(value: str) -> ObjectId:
    try:
        return ObjectId(value)
    except (InvalidId, TypeError):
        raise UnknownQuestion(value)


async def _load_questions(db, ids: List[str]) -> Dict[str, dict]:
    oids = [_object_id(i) for i in ids]
    found = {str(d["_id"]): d async for d in db[bank.QUESTIONS].find(
        {"_id": {"$in": oids}}, {"stem": 1, "key_points": 1, "type": 1})}
    for i in ids:
        doc = found.get(i)
        if doc is None or doc.get("type") != SHORT or not doc.get("key_points"):
            raise UnknownQuestion(i)
    return found


def _result(question_id: str, covered: List[int], total: int, feedback: str) -> dict:
    covered = sorted(set(covered))
    return {"question_id": question_id, "score": round(len(covered) / total, 4) if total else 0.0,
            "covered": len(covered), "total": total, "covered_key_points": covered, "feedback": feedback}


# ── grading ───────────────────────────────────────────────────────────────────────────────────────────────────────
async def grade(request: GradeRequest, user_id: str, db=None) -> dict:
    db = db if db is not None else get_database()
    prompt_ref = load(PROMPT).ref
    questions = await _load_questions(db, [i.question_id for i in request.items])
    results: Dict[str, dict] = {}
    pending = []
    now = datetime.now(timezone.utc)
    for item in request.items:
        q = questions[item.question_id]
        total = len(q["key_points"])
        if not item.answer_text.strip():
            results[item.question_id] = _result(item.question_id, [], total, EMPTY_FEEDBACK)
            continue
        key = grade_key(item.question_id, item.answer_text, prompt_ref)
        hit = await db[GRADES].find_one({"_id": key, "expires_at": {"$gt": now}})
        if hit:
            results[item.question_id] = {**_result(item.question_id, hit["covered"], total, hit["feedback"]), "cached": True}
        else:
            pending.append((item, q, key))

    if pending:
        totals = {item.question_id: len(q["key_points"]) for item, q, _ in pending}
        values = {
            "questions": data_block("questions", [
                {"question_id": item.question_id, "question": q["stem"],
                 "key_points": [{"index": n, "text": p} for n, p in enumerate(q["key_points"])]}
                for item, q, _ in pending]),
            "answers": data_block("answers", [
                {"question_id": item.question_id, "answer": minimise(item.answer_text[:MAX_ANSWER])}
                for item, _, _ in pending]),
        }
        try:
            out = await get_llm_client().generate_json(FEATURE, PROMPT, GradeBatch, user_id=user_id, values=values,
                                                        temperature=0.0, max_output_tokens=1024,
                                                        validation_context={"totals": totals},
                                                        count_user_quota=not request.automatic_retry)
        except LLMInvalidOutput:
            raise QuizGradingFailed()
        by_id = {g.question_id: g for g in out.data.items}
        expires = now + timedelta(days=CACHE_DAYS)
        for item, q, key in pending:
            g = by_id[item.question_id]
            results[item.question_id] = _result(item.question_id, g.covered_key_points, totals[item.question_id], g.feedback)
            await db[GRADES].replace_one({"_id": key}, {"_id": key, "covered": sorted(set(g.covered_key_points)),
                                                        "feedback": g.feedback, "prompt_ref": prompt_ref,
                                                        "created_at": now, "expires_at": expires}, upsert=True)

    return {"attempt_id": request.attempt_id, "items": [results[i.question_id] for i in request.items],
            "prompt_ref": prompt_ref}
