"""Module 7 Part 2: skill quizzes in AIServices with the fake LLM provider and the fake embedder.

Key profiles (assessment features on their own key and their own global limit counters, no fallback to the default
key, existing features unchanged), the blueprint maths, sub-topics (hint / LLM / cache), question validation (named
checks), the corrective retry then QUIZ_GENERATION_FAILED, near-duplicate rejection (cosine ≥ 0.90), unseen
selection, bank reuse with zero LLM calls, practice mode, privacy of what is sent, and the internal route."""

import itertools
import json
import logging
import re
from datetime import datetime, timezone

import httpx
import numpy as np
import pytest
from fastapi import FastAPI
from pydantic import ValidationError

from app.config.settings import settings
from app.services.embeddings import model as model_module
from app.services.llm import client as llm_client
from app.services.llm import key_profiles
from app.services.llm.client import LLMClient, reject_reasons
from app.services.llm.errors import LLMKeyMissing, LLMRateLimited
from app.services.llm.providers.fake import FakeProvider
from app.services.llm.providers.gemini import GeminiProvider
from app.services.quiz import assemble, bank, blueprint, questions, topics
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture

CLOCK = datetime(2026, 12, 2, 12, 0, tzinfo=timezone.utc)
TOPICS = ["Variables and types", "Control flow", "Functions", "Closures and scope"]
USER = "user123"
_counter = itertools.count(1)


# ── helpers ───────────────────────────────────────────────────────────────────────────────────────────────────────
def data_section(prompt: str, name: str):
    match = re.search(rf"<<<DATA {name}>>>\n(.*?)\n<<<END DATA {name}>>>", prompt, re.S)
    return json.loads(match.group(1))


def question_for(spec: dict, stem: str = None) -> dict:
    n = next(_counter)
    body = {"slot": spec["slot"], "type": spec["type"], "difficulty": spec["difficulty"], "subtopic": spec["subtopic"],
            "stem": stem or f"Question number {n} on {spec['subtopic']}: which statement is right?",
            "explanation": "Because the documented behaviour says so."}
    if spec["type"] == "mcq":
        body.update(options=[f"Option A{n}", f"Option B{n}", f"Option C{n}", f"Option D{n}"], correct_index=n % 4)
    else:
        body["key_points"] = ["First point", "Second point"]
    return body


def batch_answer(request) -> str:
    """A valid answer for exactly the slots the prompt asks for."""
    return json.dumps({"questions": [question_for(s) for s in data_section(request.prompt, "slots")]})


def topics_answer(items=None) -> str:
    return json.dumps({"subtopics": items or TOPICS})


@pytest.fixture
async def quiz(real_db, monkeypatch):  # noqa: F811
    for name, value in {"LLM_RPM": 100, "LLM_TPM": 10_000_000, "LLM_RPD": 1000, "LLM_USER_DAILY_QUOTA": 50}.items():
        monkeypatch.setattr(settings, name, value)
    await llm_client.ensure_llm_indexes(real_db)
    await bank.ensure_quiz_indexes(real_db)
    default, assess = FakeProvider(model="fake-default"), FakeProvider(model="fake-assess")
    client = LLMClient(default, db=real_db, clock=lambda: CLOCK, providers={"assessment": assess})
    llm_client.use_llm_client(client)

    class Ctx:
        db, provider, assessment = real_db, default, assess
    return Ctx


def always(fn):
    """A FakeProvider step list long enough for any test: the same responder every time."""
    return [fn] * 40


# ── 0. key profiles ───────────────────────────────────────────────────────────────────────────────────────────────
def test_feature_to_profile_mapping():
    for feature in ("quiz_topics", "quiz_generate", "quiz_grade"):
        assert key_profiles.profile_for(feature) == "assessment"
    for feature in ("cv_assist", "learning_path", "learning_more", "anything_else"):
        assert key_profiles.profile_for(feature) == "default"
    assert key_profiles.key_setting("assessment") == "GEMINI_API_KEY_ASSESSMENT"
    assert key_profiles.key_setting("default") == "LLM_API_KEY"


async def test_assessment_features_use_the_assessment_provider_and_record_the_profile(quiz):
    quiz.assessment.push(topics_answer())
    out = await topics.get_or_create_topics("JavaScript", user_id=USER)
    assert out["source"] == "llm" and len(quiz.assessment.requests) == 1 and quiz.provider.requests == []
    await llm_client.get_llm_client().generate_text("cv_assist", "smoke", user_id=USER)  # an existing feature
    assert len(quiz.provider.requests) == 1 and len(quiz.assessment.requests) == 1
    docs = {d["feature"]: d async for d in quiz.db["llm_usage"].find()}
    assert docs["quiz_topics"]["key_profile"] == "assessment" and docs["quiz_topics"]["model"] == "fake-assess"
    assert docs["cv_assist"]["key_profile"] == "default" and docs["cv_assist"]["model"] == "fake-default"


def test_the_service_client_builds_one_provider_per_key(monkeypatch):
    monkeypatch.setattr(settings, "LLM_ENABLED", True)
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "LLM_API_KEY", "default-key-not-real")
    monkeypatch.setattr(settings, "GEMINI_API_KEY_ASSESSMENT", "assessment-key-not-real")
    llm_client.use_llm_client(None)
    client = llm_client.get_llm_client()
    assert isinstance(client.provider, GeminiProvider) and client.provider._key == "default-key-not-real"
    assert client.providers["assessment"]._key == "assessment-key-not-real"
    assert client.provider_for("default") is client.provider  # existing features: unchanged
    status = client.status()
    assert status["key_profiles"]["assessment"] == {"key_variable": "GEMINI_API_KEY_ASSESSMENT", "api_key_set": True,
                                                    "enabled": True}
    assert "not-real" not in json.dumps(status)  # never a key value


async def test_missing_assessment_key_is_an_error_without_fallback(real_db, monkeypatch, caplog):  # noqa: F811
    monkeypatch.setattr(settings, "LLM_ENABLED", True)
    monkeypatch.setattr(settings, "LLM_PROVIDER", "gemini")
    monkeypatch.setattr(settings, "LLM_API_KEY", "default-key-not-real")
    monkeypatch.setattr(settings, "GEMINI_API_KEY_ASSESSMENT", "")
    llm_client.use_llm_client(None)
    client = llm_client.get_llm_client()
    client._db = real_db
    assert client.providers["assessment"] is None and client.provider is not None
    caplog.set_level(logging.INFO)
    with pytest.raises(LLMKeyMissing) as err:
        await topics.get_or_create_topics("Python", user_id=USER, db=real_db)
    assert err.value.code == "ASSESSMENT_KEY_MISSING" and err.value.status == 503
    assert "default-key-not-real" not in caplog.text and "GEMINI_API_KEY_ASSESSMENT" in caplog.text
    doc = await real_db["llm_usage"].find_one({"feature": "quiz_topics"})
    assert doc["status"] == "key_missing" and doc["key_profile"] == "assessment"
    # a client whose default provider works still refuses the assessment profile (no fallback)
    fake = FakeProvider()
    with pytest.raises(LLMKeyMissing):
        await LLMClient(fake, db=real_db).generate_json("quiz_topics", "skill_topics", topics.SkillTopics,
                                                        user_id=USER, values={"skill": "x"})
    assert fake.requests == []


async def test_llm_off_is_still_disabled_for_every_profile(real_db, monkeypatch):  # noqa: F811
    from app.services.llm.errors import LLMDisabled
    monkeypatch.setattr(settings, "LLM_ENABLED", False)
    with pytest.raises(LLMDisabled):
        await LLMClient(None, db=real_db).generate_json("quiz_topics", "skill_topics", topics.SkillTopics,
                                                        user_id=USER, values={"skill": "x"})


async def test_global_limits_are_counted_per_profile_with_the_same_values(quiz, monkeypatch):
    monkeypatch.setattr(settings, "LLM_RPM", 1)  # effective 1 per minute, per profile
    client = llm_client.get_llm_client()
    await client.generate_text("cv_assist", "smoke", user_id=USER)
    quiz.assessment.push(topics_answer())
    await topics.get_or_create_topics("Go", user_id=USER)  # the default profile's full minute does not block it
    with pytest.raises(LLMRateLimited):
        await topics.get_or_create_topics("Rust", user_id=USER)
    with pytest.raises(LLMRateLimited):
        await client.generate_text("cv_assist", "smoke", user_id="other")
    ids = {d["_id"] async for d in quiz.db["llm_limits"].find()}
    minute = CLOCK.strftime("%Y%m%dT%H%M")
    assert f"rpm:{minute}" in ids and f"assessment:rpm:{minute}" in ids
    assert any(i.startswith("rpd:") for i in ids) and any(i.startswith("assessment:rpd:") for i in ids)
    assert sum(i.startswith("user:") for i in ids) == 2  # the per-user quota is one counter per user, not per profile


# ── 2. blueprint ──────────────────────────────────────────────────────────────────────────────────────────────────
@pytest.mark.parametrize("n", [1, 4, 5, 7, 8, 10])
def test_full_blueprint_maths(n):
    subtopics = [f"Topic {i}" for i in range(n)]
    slots = blueprint.full(subtopics)
    s = blueprint.summary(slots)
    assert s["total"] == 20 and s["types"] == {"mcq": 16, "short": 4}
    assert s["difficulty"] == {"easy": 6, "medium": 8, "hard": 6} and s["total_points"] == 6 * 1 + 8 * 2 + 6 * 3 == 40
    assert set(s["subtopics"]) == set(subtopics) and min(s["subtopics"].values()) >= 2
    assert s["batches"] == {1: 10, 2: 10}
    for b, group in blueprint.by_batch(slots).items():
        assert sorted(x.difficulty for x in group).count("easy") == 3 and sum(x.difficulty == "medium" for x in group) == 4
        assert sum(x.type == "short" for x in group) == 2
    assert [x.slot for x in slots] == list(range(1, 21))
    assert all(x.weight == blueprint.WEIGHTS[x.difficulty] for x in slots)


def test_blueprint_limits_and_practice():
    with pytest.raises(blueprint.BlueprintError):
        blueprint.full([f"T{i}" for i in range(11)])
    with pytest.raises(blueprint.BlueprintError):
        blueprint.full([])
    slots = blueprint.practice(["Closures", "Promises"])
    assert len(slots) == 5 and {x.type for x in slots} == {"mcq"} and {x.batch for x in slots} == {1}
    assert {x.subtopic for x in slots} == {"Closures", "Promises"}
    assert [x.difficulty for x in slots] == ["easy", "medium", "medium", "medium", "hard"]
    with pytest.raises(blueprint.BlueprintError):
        blueprint.practice([f"T{i}" for i in range(6)])


# ── 1. sub-topics ─────────────────────────────────────────────────────────────────────────────────────────────────
async def test_hint_subtopics_are_normalised_and_used_without_the_llm(quiz):
    hints = ["  Closures   and scope ", "closures and scope", "See https://example.com/x", "",
             "A very long sub-topic name that goes on and on well past the sixty character limit"]
    out = await topics.get_or_create_topics("javascript", hints, user_id=USER)
    assert out["source"] == "hint" and out["prompt_ref"] is None and out["skill"] == "JavaScript"
    assert out["subtopics"][0] == "Closures and scope" and len(out["subtopics"]) == 2
    assert len(out["subtopics"][1]) <= 60 and not out["subtopics"][1].endswith(" ")
    assert quiz.assessment.requests == [] and await quiz.db["skill_topics"].count_documents({}) == 0


async def test_llm_topics_are_cached_per_normalised_skill(quiz):
    quiz.assessment.push(topics_answer())
    first = await topics.get_or_create_topics("React.js", user_id=USER)
    again = await topics.get_or_create_topics("  react ", user_id="someone-else")
    assert first["subtopics"] == TOPICS and again["subtopics"] == TOPICS and again["source"] == "cache"
    assert len(quiz.assessment.requests) == 1
    doc = await quiz.db["skill_topics"].find_one({"skill_key": "react"})
    assert doc["prompt_ref"] == "skill_topics@v1" and doc["created_at"] is not None
    sent = quiz.assessment.sent_text
    assert "React" in sent and USER not in sent


async def test_invalid_topics_get_the_corrective_retry(quiz):
    quiz.assessment.push(topics_answer(["Basics", "basics", "Hooks", "State"]), topics_answer())
    out = await topics.get_or_create_topics("Vue", user_id=USER)
    assert out["subtopics"] == TOPICS and len(quiz.assessment.requests) == 2
    assert "repeated a sub-topic" in quiz.assessment.requests[1].prompt
    with pytest.raises(ValidationError) as err:
        topics.SkillTopics.model_validate({"subtopics": ["A b", "C d", "E f", "x" * 61]})
    assert reject_reasons(err.value) == ["too_long"]


# ── 3. validation ─────────────────────────────────────────────────────────────────────────────────────────────────
SLOTS = {1: {"slot": 1, "type": "mcq", "difficulty": "easy", "subtopic": "Functions"},
         2: {"slot": 2, "type": "short", "difficulty": "hard", "subtopic": "Closures and scope"}}
CTX = {"subtopics": TOPICS, "slots": SLOTS}


def check(mutate) -> list:
    qs = [question_for(SLOTS[1]), question_for(SLOTS[2])]
    mutate(qs)
    try:
        questions.QuestionBatch.model_validate({"questions": qs}, context=CTX)
    except ValidationError as exc:
        return reject_reasons(exc)
    return []


@pytest.mark.parametrize("mutate, reason", [
    (lambda qs: qs[0].update(correct_index=4), "correct_option_invalid"),
    (lambda qs: qs[0].update(correct_index=None), "correct_option_invalid"),
    (lambda qs: qs[0].update(options=["Same", "same", "Other", "Fourth"]), "options_not_distinct"),
    (lambda qs: qs[0].update(options=["One", "Two", "Three"]), "options_not_distinct"),
    (lambda qs: qs[0].update(subtopic="Something else"), "subtopic_unknown"),
    (lambda qs: qs.pop(1), "slot_mismatch"),
    (lambda qs: qs[1].update(difficulty="easy"), "slot_mismatch"),
    (lambda qs: qs[0].update(subtopic="Control flow"), "slot_mismatch"),
    (lambda qs: qs[0].update(stem="Read more at https://docs.example.org about this"), "url_found"),
    (lambda qs: qs[0].update(options=["See example.com", "B", "C", "D"]), "url_found"),
    (lambda qs: qs[0].update(stem="x" * 301), "too_long"),
    (lambda qs: qs[1].update(explanation="y" * 301), "too_long"),
    (lambda qs: qs[1].update(stem=qs[0]["stem"].upper()), "duplicate_stem"),
    (lambda qs: qs[1].update(key_points=["Only one"]), "schema"),
])
def test_question_validation_named_checks(mutate, reason):
    assert check(mutate) == [reason]


def test_valid_batch_and_tech_names_pass():
    assert check(lambda qs: qs[0].update(stem="What does ASP.NET Core use for Node.js style middleware?")) == []
    batch = questions.QuestionBatch.model_validate({"questions": [question_for(SLOTS[1]), question_for(SLOTS[2])]},
                                                   context=CTX)
    assert batch.questions[0].key_points is None and batch.questions[1].options is None


async def test_invalid_questions_retry_once_then_quiz_generation_failed(quiz):
    slots = blueprint.practice(["Functions"])
    bad = json.dumps({"questions": [question_for(s.spec()) | {"correct_index": 7} for s in slots]})
    quiz.assessment.push(bad, bad)
    with pytest.raises(questions.QuizGenerationFailed) as err:
        await questions.generate_batch("JavaScript", ["Functions"], slots, user_id=USER)
    assert err.value.code == "QUIZ_GENERATION_FAILED" and err.value.status == 502
    assert len(quiz.assessment.requests) == 2 and "exactly one correct option" in quiz.assessment.requests[1].prompt
    doc = await quiz.db["llm_usage"].find_one({"feature": "quiz_generate"})
    assert doc["status"] == "invalid_output" and doc["reject_reason"] == ["correct_option_invalid"]
    quiz.assessment.push(bad, batch_answer)  # the corrective retry succeeds
    by_slot, ref, checks = await questions.generate_batch("Python", ["Functions"], slots, user_id=USER)
    assert sorted(by_slot) == [1, 2, 3, 4, 5] and ref == "quiz_questions@v3"


# ── 4. near-duplicates ────────────────────────────────────────────────────────────────────────────────────────────
class VectorEmbedder:
    """Embeds each text to a unit vector with the chosen cosine to the base axis; the rest lies on an axis of its
    own, so two texts' cosine is the product of their cosines to the base (None: no base component)."""
    model_name, dimension, ready, state = "fake/controlled", 8, True, "ready"

    def __init__(self, cosines: dict):
        self.cosines = cosines
        self.axes = {t: i + 1 for i, t in enumerate(cosines)}

    def embed_texts(self, texts):
        rows = []
        for t in texts:
            c = self.cosines[t] or 0.0
            v = np.zeros(8)
            v[0], v[self.axes[t]] = c, np.sqrt(1 - c * c)
            rows.append(v)
        return np.array(rows)


def fields(stem, subtopic="Functions"):
    return {"subtopic": subtopic, "type": "mcq", "difficulty": "easy", "stem": stem, "options": ["a", "b", "c", "d"],
            "correct_index": 0, "key_points": None, "explanation": "Because."}


async def test_near_duplicates_are_rejected_against_the_bank_and_within_the_batch(real_db):  # noqa: F811
    await bank.ensure_quiz_indexes(real_db)
    emb = VectorEmbedder({"base": 1.0, "near": 0.95, "edge": 0.90, "far": 0.85, "new1": None})
    first = await bank.insert_questions(real_db, emb, "javascript", [fields("base")], "quiz_questions@v1")
    assert first[0]["_id"] is not None and len(first[0]["embedding"]) == 8
    out = await bank.insert_questions(real_db, emb, "javascript",
                                      [fields("near"), fields("edge"), fields("far"), fields("new1")], "quiz_questions@v1")
    assert [d is not None for d in out] == [False, False, True, True]
    # other skills are not compared
    assert (await bank.insert_questions(real_db, emb, "python", [fields("near")], "r"))[0] is not None
    # within one batch: two new near-identical questions → the second is rejected
    emb2 = VectorEmbedder({"x1": None, "x2": None})
    emb2.embed_texts = lambda texts: np.array([[0, 0, 0, 0, 0, 0, 1.0, 0], [0, 0, 0, 0, 0, 0, 0.92, np.sqrt(1 - 0.92 ** 2)]])
    out = await bank.insert_questions(real_db, emb2, "go", [fields("x1"), fields("x2")], "r")
    assert out[0] is not None and out[1] is None
    assert await real_db["quiz_questions"].count_documents({"skill_key": "javascript"}) == 3


async def test_assembly_regenerates_slots_lost_to_duplicates_once_then_fails(quiz):
    quiz.assessment.push(*always(batch_answer))
    await assemble.assemble(skill="Kotlin", user_id=USER, mode="practice", weak_subtopics=["Coroutines"])
    existing = await quiz.db["quiz_questions"].find_one({"skill_key": "kotlin"})
    quiz.assessment.script.clear()

    def one_duplicate(request):  # slot 1 repeats a bank question word for word
        specs = data_section(request.prompt, "slots")
        return json.dumps({"questions": [question_for(s, existing["stem"] if s["slot"] == 1 else None) for s in specs]})
    quiz.assessment.push(one_duplicate, batch_answer)
    out = await assemble.assemble(skill="Kotlin", user_id="u2", mode="practice", weak_subtopics=["Null safety"])
    assert out["generated"] == 5 and len(quiz.assessment.requests) == 3  # 1 (first quiz) + 2 (one extra round)
    assert data_section(quiz.assessment.requests[-1].prompt, "slots") == [blueprint.practice(["Null safety"])[0].spec()]
    assert existing["stem"] in data_section(quiz.assessment.requests[-1].prompt, "avoid")["Null safety"]
    quiz.assessment.push(one_duplicate, one_duplicate)
    with pytest.raises(questions.QuizGenerationFailed):
        await assemble.assemble(skill="Kotlin", user_id="u3", mode="practice", weak_subtopics=["Generics"])


# ── 5-6. assembly, seen tracking, bank reuse ──────────────────────────────────────────────────────────────────────
async def test_full_quiz_generates_once_then_reuses_the_bank_without_llm_calls(quiz):
    quiz.assessment.push(topics_answer(), *always(batch_answer))
    first = await assemble.assemble(skill="JavaScript", user_id=USER)
    assert len(quiz.assessment.requests) == 3  # topics + 2 batches
    assert first["generated"] == 20 and first["reused"] == 0 and len(first["questions"]) == 20
    assert first["subtopics"] == TOPICS and first["subtopics_source"] == "llm"
    assert first["prompt_refs"] == {"topics": "skill_topics@v1", "questions": ["quiz_questions@v3"]}
    assert first["blueprint"]["total_points"] == 40 and [q["slot"] for q in first["questions"]] == list(range(1, 21))
    mcq = next(q for q in first["questions"] if q["type"] == "mcq")
    short = next(q for q in first["questions"] if q["type"] == "short")
    assert len(mcq["options"]) == 4 and "correct_index" in mcq and "key_points" not in mcq
    assert len(short["key_points"]) >= 2 and "options" not in short
    for request in quiz.assessment.requests[1:]:
        assert len(data_section(request.prompt, "slots")) == 10
    seen = await quiz.db["quiz_seen"].find_one({"user_id": USER, "skill_key": "javascript"})
    assert sorted(map(str, seen["question_ids"])) == sorted(q["id"] for q in first["questions"])

    # another user: the whole quiz comes from the bank, zero LLM calls
    calls = len(quiz.assessment.requests)
    other = await assemble.assemble(skill="javascript", user_id="u2")
    assert other["reused"] == 20 and other["generated"] == 0 and len(quiz.assessment.requests) == calls
    assert {q["source"] for q in other["questions"]} == {"bank"} and other["prompt_refs"]["questions"] == []

    # the first user again: everything in the bank is seen → 20 new questions, never a seen one
    again = await assemble.assemble(skill="JavaScript", user_id=USER)
    assert again["generated"] == 20 and not ({q["id"] for q in again["questions"]} & {q["id"] for q in first["questions"]})
    assert len(quiz.assessment.requests) == calls + 2  # topics cached: only the 2 batches
    assert await quiz.db["quiz_questions"].count_documents({"skill_key": "javascript"}) == 40
    # u2 now gets the unseen 20 (the ones generated for USER's second quiz), still no LLM call
    third = await assemble.assemble(skill="JavaScript", user_id="u2")
    assert third["reused"] == 20 and {q["id"] for q in third["questions"]} == {q["id"] for q in again["questions"]}
    assert len(quiz.assessment.requests) == calls + 2
    assert quiz.provider.requests == []  # never the default key


async def test_only_missing_slots_are_generated(quiz):
    quiz.assessment.push(*always(batch_answer))
    await assemble.assemble(skill="SQL", user_id=USER, mode="practice", weak_subtopics=["Joins"])
    before = len(quiz.assessment.requests)
    out = await assemble.assemble(skill="SQL", user_id="u2", hint_subtopics=["Joins", "Indexes"])
    assert out["subtopics_source"] == "hint" and out["reused"] == 5 and out["generated"] == 15
    asked = [s for r in quiz.assessment.requests[before:] for s in data_section(r.prompt, "slots")]
    assert len(asked) == 15 and len(quiz.assessment.requests) - before == 2


async def test_practice_mode_uses_only_the_weak_subtopics(quiz):
    await quiz.db["skill_topics"].insert_one({"skill_key": "python", "skill": "Python", "subtopics": ["Decorators", "Generators"]})
    quiz.assessment.push(*always(batch_answer))
    out = await assemble.assemble(skill="Python", user_id=USER, mode="practice", weak_subtopics=["decorators", " Async IO "])
    assert out["mode"] == "practice" and out["subtopics"] == ["Decorators", "Async IO"]
    assert len(out["questions"]) == 5 and {q["type"] for q in out["questions"]} == {"mcq"}
    assert {q["subtopic"] for q in out["questions"]} == {"Decorators", "Async IO"}
    assert len(quiz.assessment.requests) == 1  # no topic call, one batch
    assert data_section(quiz.assessment.requests[0].prompt, "subtopics") == ["Decorators", "Async IO"]


async def test_nothing_about_the_user_is_sent(quiz):
    quiz.assessment.push(topics_answer(), *always(batch_answer))
    await assemble.assemble(skill="TypeScript", user_id="ayesha-raza-42")
    sent = quiz.assessment.sent_text
    assert "ayesha" not in sent.lower() and "TypeScript" in sent


async def test_embedding_model_not_ready_stops_before_llm_calls(quiz, fake_embedder):
    fake_embedder.set_ready(False)
    quiz.assessment.push(topics_answer())
    with pytest.raises(model_module.ModelNotReady):
        await assemble.assemble(skill="Rust", user_id=USER)
    assert len(quiz.assessment.requests) == 1  # the topics only


# ── 6. the internal route ─────────────────────────────────────────────────────────────────────────────────────────
async def test_route_auth_validation_and_shape(quiz, monkeypatch):
    from app.routes import quiz_routes

    monkeypatch.setattr(settings, "INTERNAL_API_KEY", "k-quiz")
    app = FastAPI()
    app.include_router(quiz_routes.router)
    headers = {"X-Internal-Key": "k-quiz", "X-User-Id": USER}
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://localhost") as c:
        url = "/internal/quiz/assemble"
        assert (await c.post(url, json={"skill": "Java"}, headers={"X-User-Id": USER})).status_code == 401
        assert (await c.post(url, json={"skill": "Java"}, headers={**headers, "X-Internal-Key": "wrong"})).status_code == 403
        assert (await c.post(url, json={"skill": "Java"}, headers={"X-Internal-Key": "k-quiz"})).status_code == 400
        assert (await c.post(url, json={"skill": "Java", "mode": "practice"}, headers=headers)).status_code == 422
        assert (await c.post(url, json={"skill": "Java", "email": "x@y.z"}, headers=headers)).status_code == 422
        assert (await c.post(url, json={"skill": "Java", "mode": "practice",
                                        "weak_subtopics": [f"T{i}" for i in range(6)]}, headers=headers)).status_code == 422
        quiz.assessment.push(topics_answer(), *always(batch_answer))
        ok = await c.post(url, json={"skill": "Java"}, headers=headers)
        assert ok.status_code == 200
        data = ok.json()["data"]
        assert len(data["questions"]) == 20 and data["skill"] == "Java" and data["blueprint"]["types"] == {"mcq": 16, "short": 4}
        quiz.assessment.script.clear()
        bad = json.dumps({"questions": []})
        quiz.assessment.push(bad, bad)
        failed = await c.post(url, json={"skill": "Java", "mode": "practice", "weak_subtopics": ["Streams"]}, headers=headers)
        assert failed.status_code == 502 and failed.json()["code"] == "QUIZ_GENERATION_FAILED"
        llm_client.use_llm_client(LLMClient(FakeProvider(), db=quiz.db))  # no assessment provider
        missing = await c.post(url, json={"skill": "Elixir"}, headers=headers)
        assert missing.status_code == 503 and missing.json()["code"] == "ASSESSMENT_KEY_MISSING"


# ── rejection logs: check names and where (slot / item), never prompt or answer text ──────────────────────────────
async def test_rejection_logs_name_the_check_and_slot_only(quiz, caplog):
    slots = blueprint.practice(["Functions"])
    secret = "SECRET-STEM-TEXT-7f3a"

    def bad(request):
        qs = [question_for(s.spec(), f"{secret} question for slot {s.slot}?") for s in slots]
        qs[2]["correct_index"] = 9  # slot 3
        return json.dumps({"questions": qs})
    quiz.assessment.push(bad, bad)
    caplog.set_level(logging.WARNING, logger="app.services.llm.client")
    with pytest.raises(questions.QuizGenerationFailed):
        await questions.generate_batch("JavaScript", ["Functions"], slots, user_id=USER)
    logged = [r.getMessage() for r in caplog.records if "output rejected" in r.getMessage()]
    assert len(logged) == 2
    assert all("checks=correct_option_invalid" in m and "where=correct_option_invalid@slot3" in m for m in logged)
    assert secret not in caplog.text and "Option A" not in caplog.text and "Functions" not in caplog.text


def test_reject_locations_fall_back_to_the_item_position():
    from app.services.llm.client import reject_locations
    from app.services.quiz import grading
    with pytest.raises(ValidationError) as err:
        grading.GradeBatch.model_validate({"items": [{"question_id": "Q", "covered_key_points": [0], "feedback": "ok"},
                                                     {"question_id": "R", "covered_key_points": [], "feedback": "x" * 201}]})
    assert reject_locations(err.value) == ["too_long@item1"]
    assert reject_locations(ValueError("not json")) == ["not_json"]


async def test_schema_errors_log_type_and_path_only_never_content(quiz, caplog):
    slots = blueprint.practice(["Functions"])
    secret = "SECRET-INPUT-91c2"

    def bad(request):
        qs = [question_for(s.spec(), f"Question for slot {s.slot} on functions?") for s in slots]
        del qs[3]["explanation"]                       # schema:missing@questions.3.explanation
        qs[1]["correct_index"] = secret               # schema:int_parsing@questions.1.correct_index (input = secret)
        qs[0][secret + " odd key with spaces"] = secret  # extra key: its name is not an identifier → "?"
        qs[2]["difficulty"] = secret                  # schema:literal_error@questions.2.difficulty
        return json.dumps({"questions": qs, "note": secret})  # schema:extra_forbidden@note
    quiz.assessment.push(bad, bad)
    caplog.set_level(logging.WARNING, logger="app.services.llm.client")
    with pytest.raises(questions.QuizGenerationFailed):
        await questions.generate_batch("JavaScript", ["Functions"], slots, user_id=USER)
    logged = [r.getMessage() for r in caplog.records if "output rejected" in r.getMessage()]
    assert len(logged) == 2
    for expected in ("schema:missing@questions.3.explanation", "schema:int_parsing@questions.1.correct_index",
                     "schema:extra_forbidden@questions.0.?", "schema:literal_error@questions.2.difficulty",
                     "schema:extra_forbidden@note"):
        assert expected in logged[0], expected
    assert secret not in caplog.text and "Input should" not in caplog.text and "Question for slot" not in caplog.text
    doc = await quiz.db["llm_usage"].find_one({"feature": "quiz_generate"})
    assert doc["reject_reason"] == ["schema"]  # usage records keep the names only


# ── a bare JSON list: accepted for quiz_generate only (seen live: schema:model_type) ─────────────────────────────
async def test_a_bare_list_is_accepted_for_quiz_generate(quiz):
    slots = blueprint.practice(["Functions"])
    quiz.assessment.push(lambda r: json.dumps([question_for(s) for s in data_section(r.prompt, "slots")]))
    by_slot, ref, checks = await questions.generate_batch("JavaScript", ["Functions"], slots, user_id=USER)
    assert sorted(by_slot) == [1, 2, 3, 4, 5] and ref == "quiz_questions@v3"
    assert len(quiz.assessment.requests) == 1  # no corrective retry needed
    assert "exactly ONE JSON object whose only key is \"questions\"" in quiz.assessment.requests[0].prompt


def test_a_bare_list_is_still_rejected_for_other_features():
    from app.services.learning.enrich import MoreRecommendations, PathEnrichment
    from app.services.llm.client import parse_json, reject_locations
    from app.services.quiz import grading
    for schema, item in ((grading.GradeBatch, {"question_id": "Q", "covered_key_points": [], "feedback": "ok"}),
                         (topics.SkillTopics, "Basics"), (PathEnrichment, {}), (MoreRecommendations, {})):
        with pytest.raises(ValidationError) as err:
            parse_json(json.dumps([item]), schema)
        assert reject_locations(err.value) == ["schema:model_type"], schema.__name__
