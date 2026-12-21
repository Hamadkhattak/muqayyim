"""
Quiz assembly (Module 7), behind POST /internal/quiz/assemble.

1. Sub-topics: full mode → topics.get_or_create_topics (hint / cache / LLM); practice mode → the weak sub-topics
   (mapped onto the skill's known sub-topic spelling when they match; no topic call).
2. Blueprint (blueprint.full / blueprint.practice).
3. Each slot takes an unseen bank question of the same skill, sub-topic, type and difficulty (oldest first).
4. Only the slots still empty are generated: one LLM call per blueprint batch (no LLM cache: a retry always gets a
   fresh answer), with each needed sub-topic's existing stems as the "do not repeat" list; near-duplicates (cosine
   ≥ 0.90) and exact repeats are not stored. Fallbacks, in order, for slots still empty (the type and difficulty of
   every slot stay fixed):
   a. up to EXTRA_ROUNDS more generation calls for the empty slots of the batch (a round whose call timed out counts
      as a round that filled nothing; rate limits and other LLM errors stop the assembly);
   b. (full and practice) an unseen bank question of another allowed sub-topic with the same type and difficulty,
      taken from the sub-topic with the fewest filled slots, so every sub-topic keeps ≥ 2 where possible;
   c. a question this user saw longest ago (same type and difficulty, same sub-topic first), at most MAX_REUSED_SEEN
      per quiz, marked reused_seen.
   Still empty → QUIZ_GENERATION_FAILED. Questions inserted before a failure stay in the bank but are not marked seen.
5. The returned question ids are marked seen for the user (reused ones move to the end of the seen order). Answers
   are included (internal response: Core grades). Each batch and the quiz are logged as counts only.
"""

import logging
from typing import Dict, List, Optional

from app.config.database import get_database
from app.services.embeddings.model import ModelNotReady, get_embedder
from app.services.llm.errors import LLMTimeout
from app.services.quiz import bank, blueprint, questions, text as qtext, topics
from app.services.quiz.blueprint import Slot

logger = logging.getLogger(__name__)
EXTRA_ROUNDS = 2  # generation calls per batch after the first, for slots still empty
MAX_REUSED_SEEN = 4  # questions the user has seen before, per quiz (fallback c)
OTHER_SUBTOPIC, REUSED_SEEN = "other_subtopic", "reused_seen"


def _public(doc: dict, slot: Slot, source: str) -> dict:
    # A fallback question keeps its own sub-topic; an exact match shows the slot's spelling.
    subtopic = (doc.get("subtopic") or slot.subtopic) if source in (OTHER_SUBTOPIC, REUSED_SEEN) else slot.subtopic
    out = {"id": str(doc["_id"]), "slot": slot.slot, "batch": slot.batch, "type": doc["type"],
           "difficulty": doc["difficulty"], "weight": slot.weight, "subtopic": subtopic, "stem": doc["stem"],
           "explanation": doc.get("explanation", ""), "prompt_ref": doc.get("prompt_ref"), "source": source,
           **({"reused_seen": True} if source == REUSED_SEEN else {})}
    if doc["type"] == blueprint.MCQ:
        out.update(options=doc["options"], correct_index=doc["correct_index"])
    else:
        out["key_points"] = doc["key_points"]
    return out


def _fields(q: questions.GeneratedQuestion, slot: Slot) -> dict:
    """What is stored for a generated question (the slot's sub-topic spelling, not the model's)."""
    return {"subtopic": slot.subtopic, "type": q.type, "difficulty": q.difficulty, "stem": q.stem,
            "options": q.options, "correct_index": q.correct_index, "key_points": q.key_points,
            "explanation": q.explanation}


def _practice_subtopics(weak: List[str], known: List[str]) -> List[str]:
    by_key = {qtext.key(k): k for k in known}
    out, seen = [], set()
    for item in topics.normalise_hints(weak)[:blueprint.MAX_WEAK_SUBTOPICS]:
        k = qtext.key(item)
        if k not in seen:
            seen.add(k)
            out.append(by_key.get(k, item))
    return out


async def assemble(*, skill: str, user_id: str, mode: str = "full", hint_subtopics: Optional[List[str]] = None,
                   weak_subtopics: Optional[List[str]] = None, db=None) -> dict:
    db = db if db is not None else get_database()
    if mode == "practice":
        skill_key, name = topics.skill_identity(skill)
        known = await db[bank.TOPICS].find_one({"skill_key": skill_key}, {"subtopics": 1}) or {}
        subtopic_list = _practice_subtopics(weak_subtopics or [], known.get("subtopics", []))
        topic_info = {"skill_key": skill_key, "skill": name, "subtopics": subtopic_list, "source": "weak", "prompt_ref": None}
        slots = blueprint.practice(subtopic_list)
    else:
        topic_info = await topics.get_or_create_topics(skill, hint_subtopics, user_id=user_id, db=db)
        skill_key, name, subtopic_list = topic_info["skill_key"], topic_info["skill"], topic_info["subtopics"]
        slots = blueprint.full(subtopic_list)

    # 3. unseen bank questions per slot (all sub-topics are loaded once: fallback b uses the others)
    pools = await bank.unseen_by_spec(db, user_id, skill_key, None)
    chosen: Dict[int, tuple] = {}
    for s in slots:
        pool = pools.get((qtext.key(s.subtopic), s.type, s.difficulty))
        if pool:
            chosen[s.slot] = (pool.pop(0), "bank")
    reused = len(chosen)
    stats = {"generated": 0, "near_duplicates": 0, "check_rejections": 0, "timeouts": 0, OTHER_SUBTOPIC: 0, REUSED_SEEN: 0}

    # 4. generate only the missing slots, batch by batch, then the fallbacks
    question_refs = set()
    missing = [s for s in slots if s.slot not in chosen]
    if missing:
        embedder = get_embedder()
        if not embedder.ready:  # before spending LLM calls: generated questions cannot be de-duplicated yet
            raise ModelNotReady(embedder.model_name)
        rejected: Dict[str, List[str]] = {}  # stems refused in this quiz, by sub-topic key: never asked for again
        for batch_no, batch_slots in blueprint.by_batch(missing).items():
            todo = list(batch_slots)
            for round_no in range(1 + EXTRA_ROUNDS):
                keys = [qtext.key(s.subtopic) for s in todo]
                stored_stems = await bank.stems_by_subtopic(db, skill_key, keys, questions.AVOID_PER_SUBTOPIC)
                by_key = {qtext.key(x): x for x in subtopic_list}
                avoid = {by_key.get(k, k): rejected.get(k, []) + stems for k, stems in stored_stems.items()}
                counts = {"slots": len(todo), "generated": 0, "near_duplicates": 0, "check_rejections": 0, "timeouts": 0}
                try:
                    by_slot, ref, checks = await questions.generate_batch(name, subtopic_list, todo, user_id=user_id,
                                                                          avoid_by_subtopic=avoid)
                except questions.QuizGenerationFailed:  # invalid twice: every slot of the call counts as rejected
                    counts["check_rejections"] = len(todo)
                    stats["check_rejections"] += len(todo)
                    _log_batch(mode, batch_no, round_no, counts)
                    continue
                except LLMTimeout:  # a slow answer leaves the slots empty like a rejected one: the next round tries again
                    counts["timeouts"] = 1
                    stats["timeouts"] += 1
                    _log_batch(mode, batch_no, round_no, counts)
                    continue
                question_refs.add(ref)
                counts["check_rejections"] = checks
                stats["check_rejections"] += checks
                slot_of = {s.slot: s for s in todo}
                numbers = sorted(by_slot)
                items = [_fields(by_slot[n], slot_of[n]) for n in numbers]
                stored = await bank.insert_questions(db, embedder, skill_key, items, ref)
                for n, doc, item in zip(numbers, stored, items):
                    if doc is not None:
                        chosen[n] = (doc, "generated")
                        counts["generated"] += 1
                    else:
                        counts["near_duplicates"] += 1
                        rejected.setdefault(qtext.key(item["subtopic"]), []).append(item["stem"])
                stats["generated"] += counts["generated"]
                stats["near_duplicates"] += counts["near_duplicates"]
                _log_batch(mode, batch_no, round_no, counts)
                todo = [s for s in todo if s.slot not in chosen]
                if not todo:
                    break

    # b. another allowed sub-topic, same type and difficulty (not for practice: it stays on the weak sub-topics)
    allowed = {qtext.key(x) for x in subtopic_list}
    if mode == "full":
        filled = {}
        for n, (doc, _src) in chosen.items():
            filled[doc.get("subtopic_key") or qtext.key(doc.get("subtopic", ""))] = filled.get(
                doc.get("subtopic_key") or qtext.key(doc.get("subtopic", "")), 0) + 1
        for s in [x for x in slots if x.slot not in chosen]:
            options = [(k, pool) for (k, t, d), pool in pools.items()
                       if pool and t == s.type and d == s.difficulty and k != qtext.key(s.subtopic) and k in allowed]
            if not options:
                continue
            k, pool = min(options, key=lambda kp: (filled.get(kp[0], 0), -len(kp[1])))
            chosen[s.slot] = (pool.pop(0), OTHER_SUBTOPIC)
            filled[k] = filled.get(k, 0) + 1
            stats[OTHER_SUBTOPIC] += 1

    # c. questions this user saw longest ago (same type and difficulty, same sub-topic first), at most 4
    moved = []
    empty = [x for x in slots if x.slot not in chosen]
    if empty:
        taken = {str(doc["_id"]) for doc, _ in chosen.values()}
        seen = [d for d in await bank.seen_oldest_first(db, user_id, skill_key) if str(d["_id"]) not in taken]
        for s in empty:
            if len(moved) >= MAX_REUSED_SEEN:
                break
            fits = [d for d in seen if d["type"] == s.type and d["difficulty"] == s.difficulty
                    and (mode != "practice" or d.get("subtopic_key") in allowed)]
            same = [d for d in fits if d.get("subtopic_key") == qtext.key(s.subtopic)]
            pick = (same or fits or [None])[0]
            if pick is None:
                continue
            seen.remove(pick)
            chosen[s.slot] = (pick, REUSED_SEEN)
            moved.append(pick["_id"])
            stats[REUSED_SEEN] += 1

    unfilled = len([x for x in slots if x.slot not in chosen])
    logger.info("quiz assembled mode=%s slots=%d bank=%d generated=%d near_duplicates=%d check_rejections=%d timeouts=%d "
                "fallback_other_subtopic=%d fallback_seen=%d unfilled=%d", mode, len(slots), reused, stats["generated"],
                stats["near_duplicates"], stats["check_rejections"], stats["timeouts"], stats[OTHER_SUBTOPIC],
                stats[REUSED_SEEN], unfilled)
    if unfilled:
        raise questions.QuizGenerationFailed()

    # 5. mark seen, answer
    ordered = [_public(chosen[s.slot][0], s, chosen[s.slot][1]) for s in slots]
    await bank.mark_seen(db, user_id, skill_key, [chosen[s.slot][0]["_id"] for s in slots], moved=moved)
    return {
        "skill": name, "skill_key": skill_key, "mode": mode,
        "subtopics": subtopic_list, "subtopics_source": topic_info["source"],
        "blueprint": blueprint.summary(slots),
        "questions": ordered,
        "prompt_refs": {"topics": topic_info.get("prompt_ref"), "questions": sorted(question_refs)},
        "reused": reused, "generated": stats["generated"],
        "fallback": {OTHER_SUBTOPIC: stats[OTHER_SUBTOPIC], REUSED_SEEN: stats[REUSED_SEEN]},
    }


def _log_batch(mode: str, batch_no: int, round_no: int, counts: dict) -> None:
    """One generation call of a quiz, as counts only (never a question, an answer or a sub-topic)."""
    logger.info("quiz batch mode=%s batch=%d round=%d slots=%d generated=%d near_duplicates=%d check_rejections=%d "
                "timeouts=%d", mode, batch_no, round_no + 1, counts["slots"], counts["generated"], counts["near_duplicates"],
                counts["check_rejections"], counts.get("timeouts", 0))
