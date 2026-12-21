"""
Role assessment assembly (Module 7 Part 4b), behind POST /internal/quiz/assemble_role. Questions are generated only when
the user starts a role assessment (counted against the user's daily quota).

- Input: up to MAX_SKILLS skill names (Core picks them from the career match). Per skill: 3 MCQ slots, one easy, one
  medium, one hard (weights 1 / 2 / 3).
- Unseen bank questions first: any sub-topic of the skill, same type and difficulty, oldest first.
- No sub-topic call: a generated question uses the skill's cached sub-topics (ai_db.skill_topics) when present, in
  turn, else the sub-topic "general".
- Missing slots are generated in calls of BATCH_SIZE questions (prompt quiz_role, feature quiz_generate → the
  assessment key profile; no LLM cache), at most PARALLEL calls at a time — every call still takes its slot from the
  shared RPM / TPM / RPD limiter. Results are de-duplicated one by one after the calls of a round (cosine ≥ 0.90 and
  exact stem repeats are not stored). A call that is invalid twice, times out or is rate limited leaves its slots
  empty; then a. up to EXTRA_ROUNDS more rounds for the empty slots, c. questions of the same skill and difficulty this
  user saw longest ago (at most MAX_REUSED_SEEN, reused_seen). What is still empty is reported as `unfilled` (Core
  decides whether enough questions remain). If nothing at all was filled, the last LLM error is raised.
- Generated questions go into the shared bank; the returned ids are marked seen per skill. Answers are returned
  (internal response; Core scores). Each call and the assessment are logged as counts only.
"""

import asyncio
import logging
from typing import Dict, List, Optional

from pydantic import Field

from app.config.database import get_database
from app.services.embeddings.model import ModelNotReady, get_embedder
from app.services.llm.client import get_llm_client
from app.services.llm.errors import LLMError, LLMInvalidOutput, LLMRateLimited, LLMTimeout
from app.services.llm.prompts import data_block
from app.services.quiz import bank, blueprint, questions
from app.services.quiz import text as qtext
from app.services.quiz.blueprint import EASY, HARD, MEDIUM, MCQ, WEIGHTS, Slot
from app.services.quiz.questions import GeneratedQuestion, QuestionBatch
from app.services.quiz.topics import skill_identity

PROMPT = "quiz_role"
MAX_SKILLS, PER_SKILL = 10, 3
DIFFICULTIES = (EASY, MEDIUM, HARD)
GENERAL = "general"
BATCH_SIZE = 5  # questions per call: short answers stay well inside the provider timeout
PARALLEL = 3  # calls in flight at a time (each still passes the shared rate limiter)
EXTRA_ROUNDS = 2  # rounds after the first, for slots still empty
MAX_REUSED_SEEN = 4
logger = logging.getLogger(__name__)


class RoleQuestionBatch(QuestionBatch):
    """A role batch: up to 15 questions (half of 10 skills × 3) across skills; the same checks as QuestionBatch."""
    questions: List[GeneratedQuestion] = Field(..., min_length=1, max_length=BATCH_SIZE)


def _skills(names: List[str]) -> List[dict]:
    out, seen = [], set()
    for raw in names:
        try:
            key, name = skill_identity(raw)
        except ValueError:
            continue
        if key not in seen:
            seen.add(key)
            out.append({"skill_key": key, "skill": name})
    return out[:MAX_SKILLS]


async def _unseen(db, user_id: str, skill_key: str) -> Dict[str, List[dict]]:
    """Unseen MCQ bank questions of a skill by difficulty (any sub-topic), oldest first."""
    seen = await db[bank.SEEN].find_one({"user_id": user_id, "skill_key": skill_key}, {"question_ids": 1}) or {}
    groups: Dict[str, List[dict]] = {}
    async for doc in db[bank.QUESTIONS].find({"skill_key": skill_key, "type": MCQ, "_id": {"$nin": seen.get("question_ids", [])}},
                                             {"embedding": 0}).sort("created_at", 1):
        groups.setdefault(doc["difficulty"], []).append(doc)
    return groups


async def _generate(skill_of: Dict[int, dict], slots: List[Slot], *, user_id: str, avoid: List[str]):
    specs = [{**s.spec(), "skill": skill_of[s.slot]["skill"]} for s in slots]
    values = {"slots": data_block("slots", specs),
              "avoid": data_block("avoid", [qtext.shorten(a, questions.AVOID_CHARS) for a in avoid[:questions.MAX_AVOID]])}
    context = {"subtopics": sorted({s.subtopic for s in slots}), "slots": {s.slot: s.spec() for s in slots}}
    try:
        result = await get_llm_client().generate_json(questions.FEATURE, PROMPT, RoleQuestionBatch, user_id=user_id,
                                                      values=values, max_output_tokens=questions.MAX_OUTPUT_TOKENS,
                                                      temperature=0.5, validation_context=context, use_cache=False)
    except LLMInvalidOutput:
        raise questions.QuizGenerationFailed()
    return {q.slot: q for q in result.data.questions}, result.prompt_ref, len(result.reject_reason or [])


def _public(doc: dict, slot: Slot, skill: dict, source: str) -> dict:
    return {"id": str(doc["_id"]), "slot": slot.slot, "skill": skill["skill"], "skill_key": skill["skill_key"],
            "type": MCQ, "difficulty": doc["difficulty"], "weight": slot.weight, "subtopic": doc.get("subtopic", ""),
            "stem": doc["stem"], "options": doc["options"], "correct_index": doc["correct_index"],
            "explanation": doc.get("explanation", ""), "prompt_ref": doc.get("prompt_ref"), "source": source,
            **({"reused_seen": True} if source == "reused_seen" else {})}


async def assemble_role(*, skills: List[str], user_id: str, db=None) -> dict:
    db = db if db is not None else get_database()
    chosen_skills = _skills(skills)
    if not chosen_skills:
        raise blueprint.BlueprintError("a role assessment needs at least one skill")

    # Slots: 3 per skill (easy / medium / hard); the sub-topic from the skill's cached topics, else "general".
    slots: List[Slot] = []
    skill_of: Dict[int, dict] = {}
    for skill in chosen_skills:
        cached = await db[bank.TOPICS].find_one({"skill_key": skill["skill_key"]}, {"subtopics": 1}) or {}
        topics_list = cached.get("subtopics") or []
        skill["subtopics_source"] = "cache" if topics_list else GENERAL
        for i, difficulty in enumerate(DIFFICULTIES):
            slot = Slot(slot=len(slots) + 1, batch=1, type=MCQ, difficulty=difficulty,
                        subtopic=topics_list[i % len(topics_list)] if topics_list else GENERAL, weight=WEIGHTS[difficulty])
            slots.append(slot)
            skill_of[slot.slot] = skill

    # Unseen bank questions first.
    chosen: Dict[int, tuple] = {}
    for skill in chosen_skills:
        pools = await _unseen(db, user_id, skill["skill_key"])
        for s in slots:
            if skill_of[s.slot] is skill and pools.get(s.difficulty):
                chosen[s.slot] = (pools[s.difficulty].pop(0), "bank")
    reused = len(chosen)
    stats = {"generated": 0, "near_duplicates": 0, "check_rejections": 0, "timeouts": 0, "rate_limited": 0, "reused_seen": 0}
    last_error = None

    # Generate the missing slots: calls of BATCH_SIZE, PARALLEL at a time, then up to EXTRA_ROUNDS more rounds.
    refs = set()
    missing = [s for s in slots if s.slot not in chosen]
    if missing:
        embedder = get_embedder()
        if not embedder.ready:
            raise ModelNotReady(embedder.model_name)
        avoid = []
        for skill in chosen_skills:
            avoid += await bank.recent_stems(db, skill["skill_key"], 5)
        filled, last_error = await _fill(db, embedder, skill_of, missing, user_id=user_id, avoid=avoid, stats=stats, refs=refs)
        for slot_no, doc in filled.items():
            chosen[slot_no] = (doc, "generated")

    # c. questions this user saw longest ago (same skill and difficulty), at most MAX_REUSED_SEEN
    moved: Dict[str, list] = {}
    empty = [s for s in slots if s.slot not in chosen]
    if empty:
        taken = {str(doc["_id"]) for doc, _ in chosen.values()}
        seen_by_skill: Dict[str, List[dict]] = {}
        for s in empty:
            if stats["reused_seen"] >= MAX_REUSED_SEEN:
                break
            key = skill_of[s.slot]["skill_key"]
            if key not in seen_by_skill:
                seen_by_skill[key] = [d for d in await bank.seen_oldest_first(db, user_id, key)
                                      if str(d["_id"]) not in taken and d["type"] == MCQ]
            pick = next((d for d in seen_by_skill[key] if d["difficulty"] == s.difficulty), None)
            if pick is None:
                continue
            seen_by_skill[key].remove(pick)
            chosen[s.slot] = (pick, "reused_seen")
            moved.setdefault(key, []).append(pick["_id"])
            stats["reused_seen"] += 1

    unfilled = len([s for s in slots if s.slot not in chosen])
    logger.info("quiz assembled mode=role slots=%d bank=%d generated=%d near_duplicates=%d check_rejections=%d "
                "timeouts=%d rate_limited=%d fallback_seen=%d unfilled=%d", len(slots), reused, stats["generated"],
                stats["near_duplicates"], stats["check_rejections"], stats["timeouts"], stats["rate_limited"],
                stats["reused_seen"], unfilled)
    if not chosen:
        if missing and last_error is not None:
            raise last_error  # nothing at all: the LLM's own error (busy, timeout, …) says why
        raise questions.QuizGenerationFailed()
    ordered = [s for s in slots if s.slot in chosen]
    out = [_public(chosen[s.slot][0], s, skill_of[s.slot], chosen[s.slot][1]) for s in ordered]
    for skill in chosen_skills:
        ids = [chosen[s.slot][0]["_id"] for s in ordered if skill_of[s.slot] is skill]
        await bank.mark_seen(db, user_id, skill["skill_key"], ids, moved=moved.get(skill["skill_key"]))
    return {
        "skills": [{"skill": k["skill"], "skill_key": k["skill_key"], "subtopics_source": k["subtopics_source"],
                    "questions": sum(1 for s in ordered if skill_of[s.slot] is k)} for k in chosen_skills],
        "questions": out,
        "prompt_refs": {"questions": sorted(refs)},
        "reused": reused, "generated": stats["generated"], "reused_seen": stats["reused_seen"],
        "unfilled": len(slots) - len(ordered),
    }


def _log_call(round_no: int, call_no: int, counts: dict) -> None:
    """One generation call of a role assessment, as counts only (never a question or a skill)."""
    logger.info("quiz batch mode=role round=%d call=%d slots=%d generated=%d near_duplicates=%d check_rejections=%d "
                "timeouts=%d rate_limited=%d", round_no, call_no, counts["slots"], counts["generated"],
                counts["near_duplicates"], counts["check_rejections"], counts["timeouts"], counts["rate_limited"])


async def _fill(db, embedder, skill_of: Dict[int, dict], slots: List[Slot], *, user_id: str, avoid: List[str],
                stats: dict, refs: set):
    """Generate questions for `slots`: rounds of calls of BATCH_SIZE (PARALLEL at a time); the results of a round are
    stored one by one (near-duplicates refused). Returns ({slot number: stored doc}, the last LLM error or None)."""
    filled: Dict[int, dict] = {}
    todo = list(slots)
    last_error: Optional[LLMError] = None
    gate = asyncio.Semaphore(PARALLEL)

    async def one(batch):
        async with gate:
            try:
                return await _generate(skill_of, batch, user_id=user_id, avoid=list(avoid))
            except (questions.QuizGenerationFailed, LLMTimeout, LLMRateLimited) as exc:
                return exc

    for round_no in range(1, 2 + EXTRA_ROUNDS):
        if not todo:
            break
        batches = [todo[i:i + BATCH_SIZE] for i in range(0, len(todo), BATCH_SIZE)]
        outcomes = await asyncio.gather(*(one(b) for b in batches))
        todo = []
        for call_no, (batch, outcome) in enumerate(zip(batches, outcomes), start=1):
            counts = {"slots": len(batch), "generated": 0, "near_duplicates": 0, "check_rejections": 0, "timeouts": 0,
                      "rate_limited": 0}
            if isinstance(outcome, Exception):
                key = {questions.QuizGenerationFailed: "check_rejections", LLMTimeout: "timeouts",
                       LLMRateLimited: "rate_limited"}[type(outcome)]
                counts[key] = len(batch) if key == "check_rejections" else 1
                stats[key] = stats.get(key, 0) + counts[key]
                last_error = outcome
                todo.extend(batch)
                _log_call(round_no, call_no, counts)
                continue
            by_slot, ref, checks = outcome
            refs.add(ref)
            counts["check_rejections"] = checks
            stats["check_rejections"] = stats.get("check_rejections", 0) + checks
            for s in batch:
                q = by_slot[s.slot]
                fields = {"subtopic": s.subtopic, "type": MCQ, "difficulty": s.difficulty, "stem": q.stem,
                          "options": q.options, "correct_index": q.correct_index, "key_points": None,
                          "explanation": q.explanation}
                [doc] = await bank.insert_questions(db, embedder, skill_of[s.slot]["skill_key"], [fields], ref)
                avoid.insert(0, q.stem)
                if doc is not None:
                    filled[s.slot] = doc
                    counts["generated"] += 1
                else:
                    todo.append(s)  # a near-duplicate: tried again in the next round
                    counts["near_duplicates"] += 1
            stats["generated"] = stats.get("generated", 0) + counts["generated"]
            stats["near_duplicates"] = stats.get("near_duplicates", 0) + counts["near_duplicates"]
            _log_call(round_no, call_no, counts)
    return filled, last_error
