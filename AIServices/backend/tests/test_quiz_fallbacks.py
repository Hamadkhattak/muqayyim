"""Module 7 fix: quiz generation on narrow skills (fake provider and embedder).

No LLM cache for quiz generation (a retry is a fresh request) while grading keeps it (and a cache hit costs no user
quota); the "do not repeat" list per needed sub-topic; the fallbacks in order — a. up to 2 extra rounds, b. another
sub-topic at the same type and difficulty, c. questions the user saw longest ago (at most 4, reused_seen) —; failure
only when every step fails; role assessments use a and c; the logs hold counts only."""

import json
import logging

import pytest

from app.services.embeddings.model import get_embedder
from app.services.llm import client as llm_client
from app.services.llm.client import LLMClient
from app.services.llm.providers.fake import FakeProvider
from app.services.quiz import assemble, bank, blueprint, questions, role
from app.services.quiz import text as qtext
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture (used by the quiz fixture)
from tests.test_quiz import CLOCK, USER, batch_answer, data_section, question_for, quiz  # noqa: F401

SKILL = "Kotlin"
KEY = "kotlin"


def stored(subtopic, type_, difficulty, stem):
    body = {"subtopic": subtopic, "type": type_, "difficulty": difficulty, "stem": stem, "explanation": "Because.",
            "options": None, "correct_index": None, "key_points": None}
    if type_ == "mcq":
        body.update(options=[f"{stem} a", f"{stem} b", f"{stem} c", f"{stem} d"], correct_index=0)
    else:
        body["key_points"] = ["one", "two"]
    return body


async def add(db, *items):
    docs = await bank.insert_questions(db, get_embedder(), KEY, list(items), "quiz_questions@v3")
    assert all(d is not None for d in docs)
    return docs


def always_duplicate(request):
    """Every slot answered with a stem already in the bank (pre-stored as `Existing <slot>?`): all rejected."""
    return json.dumps({"questions": [question_for(s, f"Existing question {s['slot']}?") for s in data_section(request.prompt, "slots")]})


async def store_existing(db, n=20):
    # Stems the duplicate responder repeats; stored under a sub-topic no slot asks for (never picked as a question).
    await add(db, *[stored("Zeta", "short", "easy", f"Existing question {i}?") for i in range(1, n + 1)])


def gen_requests(provider):
    return [r for r in provider.requests if "SLOTS" in r.prompt or '"slot"' in r.prompt]


# ── 1. no cache for generation; grading keeps it; a cache hit costs no quota ──────────────────────────────────────
async def test_a_retry_is_a_fresh_request_and_grading_still_uses_the_cache(quiz):  # noqa: F811
    slots = blueprint.practice(["Coroutines"])
    quiz.assessment.push(batch_answer, batch_answer)
    await questions.generate_batch(SKILL, ["Coroutines"], slots, user_id=USER)
    await questions.generate_batch(SKILL, ["Coroutines"], slots, user_id=USER)  # identical inputs
    assert len(quiz.assessment.requests) == 2
    statuses = [d["status"] async for d in quiz.db["llm_usage"].find({"feature": "quiz_generate"}).sort("at", 1)]
    assert statuses == ["ok", "ok"]
    assert await quiz.db["llm_cache"].count_documents({"feature": "quiz_generate"}) == 0

    from app.services.quiz.grading import GradeBatch
    client = llm_client.get_llm_client()
    answer = json.dumps({"items": [{"question_id": "q", "covered_key_points": [0], "feedback": "ok"}]})
    quiz.assessment.push(answer)
    for _ in range(2):
        await client.generate_json("quiz_grade", "quiz_grade", GradeBatch, user_id=USER,
                                   values={"questions": "Q", "answers": "A"}, validation_context={"totals": {"q": 2}})
    assert len(quiz.assessment.requests) == 3  # the second grading call was a cache hit
    statuses = [d["status"] async for d in quiz.db["llm_usage"].find({"feature": "quiz_grade"}).sort("at", 1)]
    assert statuses == ["ok", "cached"]
    from app.services.llm import cache, limits
    user_counter = await quiz.db["llm_limits"].find_one({"_id": f"user:{cache.user_ref(USER)}:{limits.pacific_day(CLOCK)}"})
    assert user_counter["count"] == 3  # 2 generation calls + 1 grading call; the cache hit took nothing


# ── 2. the avoid list per needed sub-topic ────────────────────────────────────────────────────────────────────────
async def test_the_avoid_list_holds_the_needed_sub_topics_stems_only(quiz):  # noqa: F811
    long = "Why does a coroutine scope cancel its children when one child fails " + "x" * 200 + "?"
    await add(quiz.db, *[stored("Coroutines", "mcq", "hard", f"Coroutines question {i}?") for i in range(45)],
              stored("Coroutines", "mcq", "hard", long), stored("Generics", "mcq", "easy", "Generics question?"))
    await bank.mark_seen(quiz.db, USER, KEY, [d["_id"] async for d in quiz.db["quiz_questions"].find({}, {"_id": 1})])
    quiz.assessment.push(batch_answer)
    await assemble.assemble(skill=SKILL, user_id=USER, mode="practice", weak_subtopics=["Coroutines"])
    avoid = data_section(quiz.assessment.requests[0].prompt, "avoid")
    assert list(avoid) == ["Coroutines"]  # Generics is not needed by this batch
    assert len(avoid["Coroutines"]) == questions.AVOID_PER_SUBTOPIC
    assert all(len(x) <= questions.AVOID_SHORT_CHARS for x in avoid["Coroutines"])
    assert "quiz_questions@v3" in {d["prompt"] async for d in quiz.db["llm_usage"].find({"feature": "quiz_generate"})}


# ── 3a. up to 2 extra rounds ──────────────────────────────────────────────────────────────────────────────────────
async def test_extra_rounds_fill_slots_lost_to_duplicates(quiz):  # noqa: F811
    await store_existing(quiz.db)
    quiz.assessment.push(always_duplicate, always_duplicate, batch_answer)
    out = await assemble.assemble(skill=SKILL, user_id=USER, mode="practice", weak_subtopics=["Coroutines"])
    assert len(quiz.assessment.requests) == 3 and out["generated"] == 5
    assert out["fallback"] == {"other_subtopic": 0, "reused_seen": 0}
    # every round's avoid list also carries the stems refused earlier in this quiz
    assert "Existing question 1?" in data_section(quiz.assessment.requests[2].prompt, "avoid")["Coroutines"]


# ── 3b. another sub-topic at the same type and difficulty ─────────────────────────────────────────────────────────
async def test_a_slot_is_filled_from_another_sub_topic_with_the_same_type_and_difficulty(quiz):  # noqa: F811
    await store_existing(quiz.db)
    subtopics = ["Alpha", "Beta"]
    slots = blueprint.full(subtopics)
    gap = next(s for s in slots if s.subtopic == "Alpha" and s.type == "mcq" and s.difficulty == "easy")
    await add(quiz.db, *[stored(s.subtopic, s.type, s.difficulty, f"Bank {s.slot}?") for s in slots if s is not gap],
              stored("Beta", "mcq", "easy", "Spare Beta easy?"))
    quiz.assessment.push(always_duplicate, always_duplicate, always_duplicate)
    out = await assemble.assemble(skill=SKILL, user_id=USER, hint_subtopics=subtopics)
    assert len(quiz.assessment.requests) == 3  # the call + 2 extra rounds, all duplicates
    # Alpha has several easy MCQ slots and one question too few: one of them gets the spare Beta question
    [q] = [x for x in out["questions"] if x["source"] == "other_subtopic"]
    assert (q["subtopic"], q["type"], q["difficulty"]) == ("Beta", "mcq", "easy")
    assert out["fallback"] == {"other_subtopic": 1, "reused_seen": 0}
    assert out["blueprint"]["difficulty"] == {"easy": 6, "medium": 8, "hard": 6}  # the split stays fixed
    shown = [x["subtopic"] for x in out["questions"]]
    assert shown.count("Alpha") >= 2


async def test_other_sub_topic_prefers_the_least_filled_one(quiz):  # noqa: F811
    await store_existing(quiz.db)
    # 4 sub-topics: Alpha and Beta get 6 slots each, Gamma and Delta 4 each.
    subtopics = ["Alpha", "Beta", "Gamma", "Delta"]
    slots = blueprint.full(subtopics)
    gap = next(s for s in slots if s.subtopic == "Alpha" and s.type == "mcq" and s.difficulty == "medium")
    await add(quiz.db, *[stored(s.subtopic, s.type, s.difficulty, f"Bank {s.slot}?") for s in slots if s is not gap],
              stored("Beta", "mcq", "medium", "Spare Beta?"), stored("Beta", "mcq", "medium", "Spare Beta 2?"),
              stored("Gamma", "mcq", "medium", "Spare Gamma?"))
    quiz.assessment.push(*[always_duplicate] * 3)
    out = await assemble.assemble(skill=SKILL, user_id=USER, hint_subtopics=subtopics)
    [q] = [x for x in out["questions"] if x["source"] == "other_subtopic"]
    assert q["subtopic"] == "Gamma"  # Gamma had fewer filled slots than Beta (even though Beta has more spares)


# ── 3c. seen longest ago, at most 4 ───────────────────────────────────────────────────────────────────────────────
async def test_reuse_seen_questions_oldest_first_at_most_four_then_fail(quiz):  # noqa: F811
    await store_existing(quiz.db)
    order = ["easy", "medium", "medium", "medium", "hard"]
    old = await add(quiz.db, *[stored("Coroutines", "mcq", d, f"Seen {i} {d}?") for i, d in enumerate(order)])
    newer = await add(quiz.db, stored("Coroutines", "mcq", "medium", "Seen later medium?"))
    await bank.mark_seen(quiz.db, USER, KEY, [d["_id"] for d in old])
    await bank.mark_seen(quiz.db, USER, KEY, [d["_id"] for d in newer])
    quiz.assessment.push(*[always_duplicate] * 3)
    with pytest.raises(questions.QuizGenerationFailed):  # 5 empty slots, at most 4 may be reused → 1 left
        await assemble.assemble(skill=SKILL, user_id=USER, mode="practice", weak_subtopics=["Coroutines"])

    # One unseen bank question for the hard slot → 4 empty slots → all reused, the oldest seen first
    await add(quiz.db, stored("Coroutines", "mcq", "hard", "Fresh hard?"))
    quiz.assessment.push(*[always_duplicate] * 3)
    out = await assemble.assemble(skill=SKILL, user_id=USER, mode="practice", weak_subtopics=["Coroutines"])
    reused = [q for q in out["questions"] if q.get("reused_seen")]
    assert len(reused) == 4 and out["fallback"]["reused_seen"] == 4
    assert {q["stem"] for q in reused} == {"Seen 0 easy?", "Seen 1 medium?", "Seen 2 medium?", "Seen 3 medium?"}
    assert all(q["source"] == "reused_seen" for q in reused)
    seen = (await quiz.db["quiz_seen"].find_one({"user_id": USER, "skill_key": KEY}))["question_ids"]
    reused_ids = {str(d["_id"]) async for d in quiz.db["quiz_questions"].find({"stem": {"$in": [q["stem"] for q in reused]}})}
    assert {str(x) for x in seen[-5:]} >= reused_ids  # shown again → moved to the end of the seen order


async def test_failure_only_when_every_step_fails_and_the_log_has_counts_only(quiz, caplog):  # noqa: F811
    await store_existing(quiz.db)
    caplog.set_level(logging.INFO, logger="app.services.quiz.assemble")
    quiz.assessment.push(*[always_duplicate] * 3)
    with pytest.raises(questions.QuizGenerationFailed):
        await assemble.assemble(skill=SKILL, user_id=USER, mode="practice", weak_subtopics=["Coroutines"])
    lines = [r.getMessage() for r in caplog.records]
    batches = [x for x in lines if x.startswith("quiz batch")]
    assert len(batches) == 3 and all("slots=5 generated=0 near_duplicates=5 check_rejections=0 timeouts=0" in x for x in batches)
    summary = next(x for x in lines if x.startswith("quiz assembled"))
    assert "fallback_other_subtopic=0 fallback_seen=0 unfilled=5" in summary and "near_duplicates=15" in summary
    text = caplog.text
    for secret in ("Existing question", "Coroutines", "Kotlin", "kotlin", USER):
        assert secret not in text

    # invalid answers count as check rejections and the next round still runs
    caplog.clear()
    quiz.assessment.push("not json", "not json", batch_answer)
    out = await assemble.assemble(skill=SKILL, user_id="u2", mode="practice", weak_subtopics=["Generics"])
    assert out["generated"] == 5
    batches = [r.getMessage() for r in caplog.records if r.getMessage().startswith("quiz batch")]
    assert "check_rejections=5" in batches[0] and "generated=5" in batches[1]


# ── role: a and c only ────────────────────────────────────────────────────────────────────────────────────────────
async def test_role_extra_rounds_then_seen_reuse_capped_at_four(quiz, caplog):  # noqa: F811
    from collections import Counter
    await store_existing(quiz.db, 40)
    old = await add(quiz.db, *[stored("general", "mcq", d, f"Role seen {d} {i}?") for i in range(2) for d in ("easy", "medium", "hard")])
    await bank.mark_seen(quiz.db, USER, KEY, [d["_id"] for d in old])
    caplog.set_level(logging.INFO, logger="app.services.quiz.role")
    quiz.assessment.push(*[always_duplicate] * 3)
    out = await role.assemble_role(skills=[SKILL], user_id=USER)  # 3 slots; all 6 seen; generation always duplicates
    assert len(gen_requests(quiz.assessment)) == 3  # 1 call + 2 extra rounds
    assert out["reused_seen"] == 3 and out["unfilled"] == 0
    assert Counter(q["difficulty"] for q in out["questions"]) == {"easy": 1, "medium": 1, "hard": 1}
    assert all(q.get("reused_seen") for q in out["questions"])
    assert {q["stem"] for q in out["questions"]} == {"Role seen easy 0?", "Role seen medium 0?", "Role seen hard 0?"}
    assert any(r.getMessage().startswith("quiz assembled mode=role") for r in caplog.records)
    assert "Role seen" not in caplog.text and "Kotlin" not in caplog.text

    # cap: two skills with nothing unseen and generation always duplicated → at most 4 reused, the rest unfilled
    # Scala: the responder's stems are in its bank too (so generation is refused for both skills)
    await bank.insert_questions(quiz.db, get_embedder(), "scala",
                                [stored("Zeta", "short", "easy", f"Existing question {i}?") for i in range(1, 7)], "r")
    old_scala = await bank.insert_questions(quiz.db, get_embedder(), "scala",
                                            [stored("general", "mcq", d, f"Scala seen {d}?") for d in ("easy", "medium", "hard")], "r")
    await bank.mark_seen(quiz.db, USER, "scala", [d["_id"] for d in old_scala])
    await bank.mark_seen(quiz.db, USER, KEY, [])
    quiz.assessment.push(*[always_duplicate] * 3)
    out = await role.assemble_role(skills=[SKILL, "Scala"], user_id=USER)
    assert out["reused_seen"] == 4 and out["unfilled"] == 2


async def test_a_timed_out_round_counts_as_empty_and_the_next_round_runs(quiz, caplog):  # noqa: F811
    from app.services.llm.errors import LLMRateLimited, ProviderError, ProviderTimeout
    caplog.set_level(logging.INFO, logger="app.services.quiz.assemble")
    quiz.assessment.push(ProviderTimeout(), batch_answer)
    out = await assemble.assemble(skill=SKILL, user_id=USER, mode="practice", weak_subtopics=["Coroutines"])
    assert out["generated"] == 5 and len(quiz.assessment.requests) == 2
    batches = [r.getMessage() for r in caplog.records if r.getMessage().startswith("quiz batch")]
    assert "timeouts=1" in batches[0] and "generated=5" in batches[1]
    # a rate limit is not retried by the rounds: it stops the assembly with its own error
    quiz.assessment.push(ProviderError(429, retryable=False, retry_after=30))
    with pytest.raises(LLMRateLimited):
        await assemble.assemble(skill=SKILL, user_id="u2", mode="practice", weak_subtopics=["Generics"])
