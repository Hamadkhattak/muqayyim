"""Module 7 Part 4b: role assessment assembly (POST /internal/quiz/assemble_role) with the fake provider and embedder.

Calls of 5 questions, at most 3 at a time and within the shared rate limiter; per skill 1 easy / 1 medium / 1 hard MCQ;
cached sub-topics or "general"; a full reuse costs 0 calls; unseen questions first; the validation retry, then
QUIZ_GENERATION_FAILED; a slot lost to a near-duplicate or a timed-out call is filled in the next round; the route's
auth and validation; there is no warm-up endpoint (questions are generated when an assessment starts)."""

import json

import httpx
import pytest
from fastapi import FastAPI

from app.config.settings import settings
from app.services.quiz import role
from app.services.llm.errors import LLMRateLimited, LLMTimeout
from app.services.quiz.questions import QuizGenerationFailed
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture (used by the quiz fixture)
from tests.test_quiz import USER, batch_answer, data_section, question_for, quiz  # noqa: F401 — helpers + fixture

SKILLS = ["Python", "Docker", "SQL", "React", "Git", "Linux", "AWS", "Kubernetes", "Java", "TypeScript"]


def always(fn, n=40):
    return [fn] * n


async def test_ten_empty_skills_in_calls_of_five_with_the_difficulty_split(quiz):  # noqa: F811
    quiz.assessment.push(*always(batch_answer))
    out = await role.assemble_role(skills=SKILLS, user_id=USER)
    assert len(quiz.assessment.requests) == 6 and quiz.provider.requests == []
    assert [len(data_section(r.prompt, "slots")) for r in quiz.assessment.requests] == [5] * 6
    assert out["generated"] == 30 and out["reused"] == 0 and out["unfilled"] == 0 and len(out["questions"]) == 30
    for skill in out["skills"]:
        qs = [q for q in out["questions"] if q["skill_key"] == skill["skill_key"]]
        assert sorted(q["difficulty"] for q in qs) == ["easy", "hard", "medium"]
        assert {q["weight"] for q in qs} == {1, 2, 3} and {q["type"] for q in qs} == {"mcq"}
        assert {q["subtopic"] for q in qs} == {"general"} and skill["subtopics_source"] == "general"
    q = out["questions"][0]
    assert len(q["options"]) == 4 and 0 <= q["correct_index"] < 4 and q["explanation"]
    assert out["prompt_refs"] == {"questions": ["quiz_role@v1"]}
    # parallel calls reach the provider in any order: find the one with slot 1
    sent = next(x for r in quiz.assessment.requests for x in data_section(r.prompt, "slots") if x["slot"] == 1)
    assert sent["skill"] == "Python" and set(sent) == {"slot", "type", "difficulty", "subtopic", "skill"}
    assert USER not in quiz.assessment.sent_text
    assert await quiz.db["quiz_questions"].count_documents({}) == 30


async def test_cached_topics_are_used_without_a_topic_call(quiz):  # noqa: F811
    await quiz.db["skill_topics"].insert_one({"skill_key": "python", "skill": "Python", "subtopics": ["Decorators", "Generators"]})
    quiz.assessment.push(*always(batch_answer))
    out = await role.assemble_role(skills=["Python"], user_id=USER)
    assert len(quiz.assessment.requests) == 1  # one batched call, no topic call
    assert [q["subtopic"] for q in out["questions"]] == ["Decorators", "Generators", "Decorators"]
    assert out["skills"][0]["subtopics_source"] == "cache"


async def test_full_reuse_costs_no_call_and_unseen_questions_come_first(quiz):  # noqa: F811
    quiz.assessment.push(*always(batch_answer))
    first = await role.assemble_role(skills=SKILLS[:4], user_id=USER)
    calls = len(quiz.assessment.requests)
    other = await role.assemble_role(skills=SKILLS[:4], user_id="u2")  # another user: the whole quiz from the bank
    assert len(quiz.assessment.requests) == calls and other["reused"] == 12 and other["generated"] == 0
    assert {q["id"] for q in other["questions"]} == {q["id"] for q in first["questions"]}
    again = await role.assemble_role(skills=SKILLS[:4], user_id=USER)  # USER has seen all of them: new ones
    assert again["generated"] == 12 and not ({q["id"] for q in again["questions"]} & {q["id"] for q in first["questions"]})
    assert len(quiz.assessment.requests) == calls + 3  # 12 slots: calls of 5, 5 and 2
    mixed = await role.assemble_role(skills=SKILLS[:5], user_id="u2")  # 4 skills' unseen (second set) + 1 new skill
    assert mixed["reused"] == 12 and mixed["generated"] == 3


async def test_full_quiz_questions_of_any_subtopic_are_reused(quiz):  # noqa: F811
    from app.services.quiz import assemble
    quiz.assessment.push(*always(batch_answer))
    await assemble.assemble(skill="SQL", user_id=USER, hint_subtopics=["Joins", "Indexes"])  # 16 MCQ in the bank
    calls = len(quiz.assessment.requests)
    out = await role.assemble_role(skills=["SQL"], user_id="u2")
    assert len(quiz.assessment.requests) == calls and out["reused"] == 3
    assert {q["subtopic"] for q in out["questions"]} <= {"Joins", "Indexes"}


async def test_validation_retry_then_quiz_generation_failed(quiz):  # noqa: F811
    def bad(request):
        return json.dumps({"questions": [question_for(s) | {"correct_index": 7} for s in data_section(request.prompt, "slots")]})
    quiz.assessment.push(bad, batch_answer)
    out = await role.assemble_role(skills=["Go"], user_id=USER)
    assert len(out["questions"]) == 3 and len(quiz.assessment.requests) == 2
    assert "exactly one correct option" in quiz.assessment.requests[1].prompt
    quiz.assessment.push(bad, bad)
    with pytest.raises(QuizGenerationFailed):
        await role.assemble_role(skills=["Rust"], user_id=USER)


async def test_a_slot_lost_to_a_duplicate_is_filled_by_the_second_call(quiz):  # noqa: F811
    quiz.assessment.push(*always(batch_answer))
    await role.assemble_role(skills=["Ruby"], user_id=USER)
    existing = await quiz.db["quiz_questions"].find_one({"skill_key": "ruby", "difficulty": "easy"})
    quiz.assessment.script.clear()

    def dup_easy(request):
        specs = data_section(request.prompt, "slots")
        return json.dumps({"questions": [question_for(s, existing["stem"] if s["difficulty"] == "easy" and s["skill"] == "Ruby"
                                                      else None) for s in specs]})
    quiz.assessment.push(dup_easy, dup_easy, batch_answer)
    out = await role.assemble_role(skills=["Ruby", "Perl"], user_id=USER)  # Ruby all seen → 6 new slots
    assert out["unfilled"] == 0 and len(out["questions"]) == 6
    # 1 (first quiz) + round 1: 2 calls (5 + 1 slots; Ruby's easy slot refused as a duplicate) + round 2: 1 call (1 slot)
    assert len(quiz.assessment.requests) == 4
    assert sorted(len(data_section(r.prompt, "slots")) for r in quiz.assessment.requests[1:]) == [1, 1, 5]
    quiz.assessment.push(dup_easy, dup_easy)
    out = await role.assemble_role(skills=["Ruby"], user_id="u3")  # u3: the bank has unseen Ruby questions → reuse
    assert out["reused"] == 3


async def test_route_auth_and_validation(quiz, monkeypatch):  # noqa: F811
    from app.routes import quiz_routes
    monkeypatch.setattr(settings, "INTERNAL_API_KEY", "k-role")
    app = FastAPI()
    app.include_router(quiz_routes.router)
    url, headers = "/internal/quiz/assemble_role", {"X-Internal-Key": "k-role", "X-User-Id": USER}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        assert (await c.post(url, json={"skills": ["Go"]}, headers={"X-User-Id": USER})).status_code == 401
        assert (await c.post(url, json={"skills": ["Go"]}, headers={**headers, "X-Internal-Key": "x"})).status_code == 403
        assert (await c.post(url, json={"skills": ["Go"]}, headers={"X-Internal-Key": "k-role"})).status_code == 400
        assert (await c.post(url, json={"skills": []}, headers=headers)).status_code == 422
        assert (await c.post(url, json={"skills": [f"S{i}" for i in range(11)]}, headers=headers)).status_code == 422
        assert (await c.post(url, json={"skills": ["Go"], "user": "x"}, headers=headers)).status_code == 422
        quiz.assessment.push(*always(batch_answer))
        ok = await c.post(url, json={"skills": ["Go", "Docker"]}, headers=headers)
        assert ok.status_code == 200 and len(ok.json()["data"]["questions"]) == 6


# ── calls of 5, in parallel within the limiter; timeouts; the warm-up ───────────────────────────────────────────────
async def test_calls_run_in_parallel_but_at_most_three_at_a_time(quiz):  # noqa: F811
    import asyncio
    state = {"now": 0, "max": 0}
    real_generate = quiz.assessment.generate

    async def slow(request, timeout_s):
        state["now"] += 1
        state["max"] = max(state["max"], state["now"])
        await asyncio.sleep(0.02)
        try:
            return await real_generate(request, timeout_s)
        finally:
            state["now"] -= 1
    quiz.assessment.generate = slow
    quiz.assessment.push(*always(batch_answer))
    out = await role.assemble_role(skills=SKILLS, user_id=USER)
    assert len(out["questions"]) == 30 and state["max"] == role.PARALLEL


async def test_the_shared_rate_limiter_still_decides(quiz, monkeypatch):  # noqa: F811
    from app.services.llm import limits
    monkeypatch.setattr(settings, "LLM_RPM", 3)  # effective 2 per minute (the test clock does not move)
    quiz.assessment.push(*always(batch_answer))
    out = await role.assemble_role(skills=SKILLS, user_id=USER)
    assert len(quiz.assessment.requests) == 2  # only 2 calls got a slot; the others were refused before the provider
    assert len(out["questions"]) == 10 and out["unfilled"] == 20
    minute = (await quiz.db["llm_limits"].find_one({"_id": {"$regex": "^assessment:rpm:"}}))
    assert minute["count"] == limits.effective(3) == 2
    quiz.assessment.script.clear()
    with pytest.raises(LLMRateLimited):  # nothing at all could be filled → the limiter's own error
        await role.assemble_role(skills=["Elixir"], user_id=USER)


async def test_a_timed_out_call_is_an_empty_round(quiz):  # noqa: F811
    from app.services.llm.errors import ProviderTimeout
    quiz.assessment.push(ProviderTimeout(), batch_answer)
    out = await role.assemble_role(skills=["Go"], user_id=USER)
    assert len(out["questions"]) == 3 and len(quiz.assessment.requests) == 2
    quiz.assessment.push(ProviderTimeout(), ProviderTimeout(), ProviderTimeout())
    with pytest.raises(LLMTimeout):  # every round timed out and nothing was seen before
        await role.assemble_role(skills=["Haskell"], user_id=USER)


async def test_there_is_no_warm_up_endpoint(quiz, monkeypatch):  # noqa: F811
    from app.routes import quiz_routes
    monkeypatch.setattr(settings, "INTERNAL_API_KEY", "k-role")
    app = FastAPI()
    app.include_router(quiz_routes.router)
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        res = await c.post("/internal/quiz/warm_role", json={"skills": ["Go"]}, headers={"X-Internal-Key": "k-role", "X-User-Id": USER})
    assert res.status_code == 404
    assert not hasattr(role, "warm_role") and not hasattr(role, "start_warm")
