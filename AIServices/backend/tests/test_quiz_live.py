"""Module 7: opt-in check against the REAL provider with the assessment key (never part of the normal run).

    pytest -m llm_live tests/test_quiz_live.py      (needs GEMINI_API_KEY_ASSESSMENT in AIServices/backend/.env)

Assembles one full quiz for "Python" (sub-topics + 2 generation batches), then the same quiz for a second user (must
come from the topic cache and the bank with no LLM call), and grades one short answer, using the test
database (ai_db_test) and the project's real limit values. Prints counts, scores and timings only: never a key and
never the questions. Rate limiting: on LLM_RATE_LIMITED the test waits the advised delay and resumes (questions
already generated stay in the bank, so only missing slots are asked for again).
"""

import asyncio
import time

import pytest

from app.config.settings import settings
from app.services.llm import client as llm_client
from app.services.llm.client import LLMClient
from app.services.llm.errors import LLMRateLimited
from app.services.llm.providers.gemini import GeminiProvider
from app.services.quiz import assemble, bank, grading
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture

pytestmark = pytest.mark.llm_live


async def _with_waits(make, tries=3):
    for attempt in range(tries):
        try:
            return await make()
        except LLMRateLimited as exc:
            if attempt == tries - 1 or (exc.retry_after or 0) > 90:
                raise
            await asyncio.sleep((exc.retry_after or 30) + 1)


async def test_live_full_python_quiz_and_one_grade(real_db):  # noqa: F811
    if not settings.GEMINI_API_KEY_ASSESSMENT or settings.LLM_PROVIDER != "gemini":
        pytest.skip("GEMINI_API_KEY_ASSESSMENT is not set for the Gemini provider")
    await llm_client.ensure_llm_indexes(real_db)
    await bank.ensure_quiz_indexes(real_db)
    await grading.ensure_grade_indexes(real_db)
    assessment = GeminiProvider(settings.GEMINI_API_KEY_ASSESSMENT, settings.LLM_MODEL, settings.LLM_BASE_URL)
    llm_client.use_llm_client(LLMClient(None, db=real_db, providers={"assessment": assessment}))

    started = time.perf_counter()
    quiz = await _with_waits(lambda: assemble.assemble(skill="Python", user_id="llm-live-quiz", db=real_db))
    quiz_s = time.perf_counter() - started
    qs = quiz["questions"]
    assert len(qs) == 20 and quiz["blueprint"]["types"] == {"mcq": 16, "short": 4}
    assert quiz["blueprint"]["difficulty"] == {"easy": 6, "medium": 8, "hard": 6}
    assert 4 <= len(quiz["subtopics"]) <= 8
    assert all(len(q["options"]) == 4 and 0 <= q["correct_index"] < 4 for q in qs if q["type"] == "mcq")
    assert all(2 <= len(q["key_points"]) <= 5 for q in qs if q["type"] == "short")

    # user B, same skill: topics from the cache and all 20 questions from the bank → no LLM call at all
    calls_before = await real_db["llm_usage"].count_documents({})
    other = await assemble.assemble(skill="Python", user_id="llm-live-quiz-b", db=real_db)
    assert await real_db["llm_usage"].count_documents({}) == calls_before
    assert other["subtopics_source"] == "cache" and other["reused"] == 20 and other["generated"] == 0
    assert {q["id"] for q in other["questions"]} == {q["id"] for q in qs}

    short = next(q for q in qs if q["type"] == "short")
    model_answer = " ".join(short["key_points"])  # an answer made of the key points should cover most of them
    req = grading.GradeRequest.model_validate({"attempt_id": "live-1", "items": [
        {"question_id": short["id"], "answer_text": model_answer[:1000]}]})
    started = time.perf_counter()
    graded = await _with_waits(lambda: grading.grade(req, "llm-live-quiz", real_db))
    grade_s = time.perf_counter() - started
    item = graded["items"][0]
    assert 0.0 <= item["score"] <= 1.0 and item["total"] == len(short["key_points"]) and item["feedback"]

    usage = [d async for d in real_db["llm_usage"].find({}, {"feature": 1, "status": 1, "key_profile": 1, "attempts": 1})]
    assert {d["key_profile"] for d in usage} == {"assessment"}
    print(f"\nlive quiz: {len(quiz['subtopics'])} sub-topics, {len(qs)} questions in {quiz_s:.1f} s; "
          f"user B: reused={other['reused']} generated={other['generated']} new LLM calls=0; "
          f"grade: score={item['score']} covered={item['covered']}/{item['total']} in {grade_s:.1f} s; "
          f"calls={[(d['feature'], d['status'], d.get('attempts')) for d in usage]}")


async def test_live_role_assembly_four_skills_then_a_second_user(real_db, caplog):  # noqa: F811
    """Role assessment with the real assessment key: 4 skills on an empty bank (at most 2 batched calls), then a second
    user on the same skills (expected: 0 calls, all reused). Prints counts and check names only."""
    import logging
    import re
    from collections import Counter

    from app.services.quiz import role

    if not settings.GEMINI_API_KEY_ASSESSMENT or settings.LLM_PROVIDER != "gemini":
        pytest.skip("GEMINI_API_KEY_ASSESSMENT is not set for the Gemini provider")
    await llm_client.ensure_llm_indexes(real_db)
    await bank.ensure_quiz_indexes(real_db)
    assessment = GeminiProvider(settings.GEMINI_API_KEY_ASSESSMENT, settings.LLM_MODEL, settings.LLM_BASE_URL)
    llm_client.use_llm_client(LLMClient(None, db=real_db, providers={"assessment": assessment}))
    caplog.set_level(logging.WARNING, logger="app.services.llm.client")

    skills = ["Python", "SQL", "Docker", "Git"]
    started = time.perf_counter()
    first = await _with_waits(lambda: role.assemble_role(skills=skills, user_id="llm-live-role-a", db=real_db))
    first_s = time.perf_counter() - started
    usage_a = [d async for d in real_db["llm_usage"].find({}, {"feature": 1, "status": 1, "attempts": 1, "key_profile": 1})]
    assert {d["key_profile"] for d in usage_a} == {"assessment"} and {d["feature"] for d in usage_a} == {"quiz_generate"}
    assert len(usage_a) <= 2
    per_skill = {s: Counter(q["difficulty"] for q in first["questions"] if q["skill"] == s) for s in skills}
    assert all(q["type"] == "mcq" and len(q["options"]) == 4 and 0 <= q["correct_index"] < 4 for q in first["questions"])

    second = await _with_waits(lambda: role.assemble_role(skills=skills, user_id="llm-live-role-b", db=real_db))
    usage_b = await real_db["llm_usage"].count_documents({})
    assert usage_b == len(usage_a) and second["reused"] == len(first["questions"]) and second["generated"] == 0

    rejected = sorted({m for r in caplog.records if "output rejected" in r.getMessage()
                       for m in re.findall(r"(?:checks|where)=\S+", r.getMessage())})
    print(f"\nlive role: user A calls={[(d['status'], d.get('attempts')) for d in usage_a]} in {first_s:.1f} s; "
          f"questions={len(first['questions'])} unfilled={first['unfilled']} "
          f"per skill={ {s: dict(c) for s, c in per_skill.items()} }; rejected={rejected or 'none'}; "
          f"user B: new calls={usage_b - len(usage_a)} reused={second['reused']} generated={second['generated']}")
