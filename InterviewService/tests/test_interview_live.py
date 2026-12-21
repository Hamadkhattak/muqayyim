"""Module 8: opt-in end-to-end check with the REAL Gemini interview key (never part of the normal run).

    pytest -m llm_live -k interview      (needs GEMINI_API_KEY_INTERVIEW in InterviewService/.env)

One adaptive, conversational text-mode interview for a selected career (Web Developer with its requirement skills;
Core's role lookup is replaced by that fixed role), easy: the plan + question 1, then each question written from the
previous evaluation; main answers (a strong warm-up with a specific challenge → maybe a curiosity follow-up, a vague
one → a probe, "I don't know" → a scaffold, gibberish → a clarification, one skipped), follow-up answers when asked
(one follow-up skipped), completion with the report. Prints the interviewer's follow-ups and transitions (model text;
they may paraphrase the canned answers, never real user data). Runs on interview_db_test with the real limit values (on LLM_RATE_LIMITED it waits Retry-After and posts
again). Prints counts, check names, the time and the four category scores only — never the key, questions or answers.
"""

import asyncio
import time
from pathlib import Path

import pytest
from dotenv import dotenv_values

from app.config import interview as cfg
from app.config.settings import settings
from app.services import core_client
from app.services.interview import generation, schemas, sessions
from app.services.llm import client as llm_client
from app.services.llm.client import LLMClient
from app.services.llm.errors import LLMError
from app.services.llm.providers.gemini import GeminiProvider
from tests.db_fixtures import real_db  # noqa: F401 — pytest fixture

pytestmark = pytest.mark.llm_live

USER = "test-user-llm-live"  # a dedicated test user id — never a real user (no real user id is a "test-" string)
TEST_DB = "interview_db_test"
ROLE = {"roleId": "curated:web-developer", "title": "Web Developer",
        "requirements": ["JavaScript", "React", "Node.js", "SQL", "HTTP", "Git", "CSS"]}
VAGUE = "I would just use the usual approach for that, it depends on the project really."
ANSWERS = [
    ("I built a booking website with React and Node.js. The hardest part was a race condition when two users booked "
     "the same slot at the same moment; I solved it with a unique index on the slot and a database transaction, and "
     "added a retry with a clear message for the user who lost."),  # strong + a specific challenge → curiosity?
    VAGUE,  # technical — vague, so a follow-up is likely
    "I don't know",  # → an encouraging scaffold question
    "ggjhgjhgukgjhg",  # gibberish → "Sorry, I didn't quite catch that…" (no AI call)
    None,  # skipped
    ("First I would reproduce the problem, read the console and network tab, check the server logs, narrow it down "
     "with small changes, write a failing test, fix the cause and verify the fix in staging before deploying it."),
    ("Two teammates disagreed about an API design; I set up a short call, we listed the trade-offs, agreed on "
     "criteria, tried a small prototype, picked the simpler option and documented the decision."),
]
CLARIFIED = ("I would start by measuring where the time goes, then fix the slowest part first, for example a missing "
             "database index or a large image, and check the result again with the same measurement.")
FOLLOW_UP = ("I would split it into steps: first measure the problem, then choose a concrete technique such as an "
             "index, a cache or a smaller component, and finally test it with real data and monitor the result.")


async def paced(call, waits):
    """The real per-minute limit (LLM_RPM) is kept: on LLM_RATE_LIMITED wait Retry-After and post again (a failed
    evaluation may be re-posted). waits collects the seconds waited."""
    for _ in range(6):
        try:
            return await call()
        except (sessions.InterviewError, LLMError) as exc:
            if exc.code != "LLM_RATE_LIMITED":
                raise
            waits.append(int(exc.retry_after or 30))
            await asyncio.sleep(waits[-1] + 1)
    return await call()


async def test_live_conversational_interview_end_to_end(real_db, monkeypatch):  # noqa: F811
    assert real_db.name == TEST_DB and USER.startswith("test-")  # the throwaway test database, never interview_db
    key = dotenv_values(Path(__file__).resolve().parents[1] / ".env").get("GEMINI_API_KEY_INTERVIEW")
    if not key or settings.LLM_PROVIDER != "gemini":
        pytest.skip("GEMINI_API_KEY_INTERVIEW is not set in InterviewService/.env")
    monkeypatch.setattr(settings, "GEMINI_API_KEY_INTERVIEW", key)

    async def selected_role(user_id, role_id=None):
        return [dict(ROLE)] if role_id in (None, ROLE["roleId"]) else []
    monkeypatch.setattr(core_client, "get_interview_roles", selected_role)
    await llm_client.ensure_llm_indexes(real_db)
    await sessions.ensure_indexes(real_db)
    llm_client.use_llm_client(LLMClient(GeminiProvider(key, settings.LLM_MODEL, settings.LLM_BASE_URL), db=real_db))

    started, waits, followups, skipped_followup, clarified, scaffolds = time.perf_counter(), [], 0, False, 0, 0
    created = await paced(lambda: sessions.create(real_db, USER, ROLE["roleId"], "text"), waits)
    assert created["roleTitle"] == "Web Developer"
    assert [q["category"] for q in created["questions"]] == cfg.STRUCTURE and len(created["questions"]) == 7
    sid = created["id"]
    for idx, text in enumerate(ANSWERS):
        turn = 0
        await paced(lambda: sessions.start_turn(real_db, USER, sid, idx, 0), waits)
        if text is None:
            step = await paced(lambda: sessions.answer_turn(real_db, USER, sid, idx, 0, "", "text", skipped=True), waits)
        else:
            step = await paced(lambda: sessions.answer_turn(real_db, USER, sid, idx, 0, text, "text", duration_sec=60), waits)
        while step["next"] in ("followup", "clarify", "scaffold", "rephrase", "offer"):
            turn = step["turn"]
            if step["next"] in ("clarify", "scaffold", "rephrase", "offer"):
                if step["next"] == "clarify":
                    clarified += 1
                elif step["next"] == "scaffold":
                    scaffolds += 1
                await sessions.start_turn(real_db, USER, sid, idx, turn)
                step = await paced(lambda: sessions.answer_turn(real_db, USER, sid, idx, turn, CLARIFIED, "text",
                                                                duration_sec=50), waits)
                continue
            followups += 1
            assert step["qIdx"] == idx and 0 < len(step["prompt"]) <= 300
            await sessions.start_turn(real_db, USER, sid, idx, turn)
            if not skipped_followup and turn == 1 and idx >= 3:  # skip one follow-up: ends the question
                skipped_followup = True
                step = await sessions.answer_turn(real_db, USER, sid, idx, turn, "", "text", skipped=True)
            else:
                step = await paced(lambda: sessions.answer_turn(real_db, USER, sid, idx, turn, FOLLOW_UP, "text",
                                                                duration_sec=45), waits)
        assert step["next"] == ("complete" if idx == 6 else "question")
        assert sum(1 for t in (await real_db["interview_sessions"].find_one({}))["questions"][idx]["turns"]
                   if t["kind"] == "followup") <= cfg.FOLLOWUP_SAFETY_CAP
    done = await paced(lambda: sessions.complete(real_db, USER, sid), waits)
    if (done.get("report") or {}).get("code") == "LLM_RATE_LIMITED":  # the report is stored as failed; complete retries it
        waits.append(61)
        await asyncio.sleep(61)
        done = await sessions.complete(real_db, USER, sid)
    seconds = time.perf_counter() - started

    assert done["status"] == "completed"
    stored = await real_db["interview_sessions"].find_one({})
    expected_text = [p for q in stored["questions"] for p in q["expectedPoints"]]
    probes = [t["prompt"] for q in stored["questions"] for t in q["turns"] if t["kind"] == "followup"]
    assert all(p not in probe for p in expected_text for probe in probes)  # never names an expected point
    assert followups >= 1, "the interviewer asked no follow-up to the vague answers"
    # the model decides now: clarifications / scaffolds are reported, not asserted
    lines = []
    for q in stored["questions"]:
        for t in q["turns"][1:]:
            lines.append(f"Q{q['idx'] + 1} {t['kind']}: {t['prompt']}")
        if q.get("transition") and q["idx"] < 6:
            lines.append(f"Q{q['idx'] + 1} transition: {q['transition']}")
    curiosity_on_q1 = any(t["kind"] == "followup" for t in stored["questions"][0]["turns"])
    later = [q["text"] or "" for q in stored["questions"][1:]]
    referenced = [i + 2 for i, t in enumerate(later) if "booking" in t.lower()]
    assert all(q["text"] for q in stored["questions"]) and len(stored["plan"]) == 7
    overall = done["overall"]
    for key_name in ("technical", "communication", "problemSolving", "total"):
        assert isinstance(overall[key_name], int) and 0 <= overall[key_name] <= 100
    assert overall["confidence"] is None  # text mode
    report = done["report"]
    assert report["status"] == "done"
    assert 3 <= len(report["strengths"]) <= 5 and 3 <= len(report["improvements"]) <= 5
    per_q = [q["evaluation"]["followUpsAsked"] for q in done["questions"]]

    usage = [u async for u in real_db["llm_usage"].find({}, {"feature": 1, "status": 1, "attempts": 1, "reject_reason": 1})]
    calls = [u for u in usage if u["status"] not in ("cached",)]
    by_feature = {f: sum(1 for u in calls if u["feature"] == f) for f in sorted({u["feature"] for u in calls})}
    checks = sorted({c for u in usage for c in (u.get("reject_reason") or [])})
    print(f"\nlive interview: gemini calls={len(calls)} {by_feature} (provider attempts {sum(u.get('attempts', 0) for u in calls)}), "
          f"follow-ups per question={per_q}, curiosity follow-up on Q1={curiosity_on_q1}, scaffolds={scaffolds}, "
          f"clarifications={clarified}, later questions referring to the booking project="
          f"{referenced or 'none'}, answer types={[q['evaluation'].get('answerType') for q in done['questions']]}, retry checks={checks or 'none'}, rate-limit waits={waits or 'none'}, "
          f"total {seconds:.1f} s; scores technical={overall['technical']} communication={overall['communication']} "
          f"problemSolving={overall['problemSolving']} confidence={overall['confidence']} (total {overall['total']})")
    print("interviewer lines:\n  " + "\n  ".join(lines))


# ── answerType accuracy on a varied scripted set (one evaluation call per answer) ──
FIXED = {
    "booking": {"idx": 1, "category": "technical",
                "text": "How would you prevent two users from booking the same time slot in a web application?",
                "expectedPoints": ["A database-level unique constraint or unique index on the slot",
                                   "A transaction or locking around the booking",
                                   "Handle the conflict error and tell the second user", "Test with concurrent requests"]},
    "letconst": {"idx": 2, "category": "technical", "text": "What is the difference between let and const in JavaScript?",
                 "expectedPoints": ["Both are block-scoped", "A const binding cannot be reassigned",
                                    "Objects held in a const can still be changed", "let allows reassignment"]},
    "conflict": {"idx": 3, "category": "behavioural", "text": "Tell me about a time you disagreed with a teammate. What did you do?",
                 "expectedPoints": ["Describes a concrete situation", "Explains how they communicated",
                                    "Describes the outcome", "Reflects on what they learned"]},
    "git": {"idx": 4, "category": "technical", "text": "Have you ever used Git branches in a team project?",
            "expectedPoints": ["Says whether they have used branches", "Describes a branching workflow",
                               "Mentions merging or pull requests", "Mentions resolving conflicts"]},
}
# (style, question, answer, accepted answerTypes — the first is the expected one)
VARIED = [
    ("strong formal", "booking", "I would enforce it in the database with a unique index on the resource and slot start, wrap "
     "the insert in a transaction, catch the duplicate-key error and tell the second user the slot was just taken; I'd also "
     "write a test that fires concurrent booking requests.", ("good",)),
    ("strong casual", "letconst", "both are block scoped. let can be reassigned later, const can't — but if a const holds an "
     "object you can still change its properties", ("good",)),
    ("strong story", "conflict", "In my last project a teammate wanted REST and I wanted GraphQL. We set up a 20 minute call, "
     "listed what the app actually needed, built a tiny prototype of each and went with REST because it was simpler for "
     "our team. I learned to argue from requirements, not preference.", ("good",)),
    ("typos", "booking", "i wud just check in the code if the slot is free befor saving it", ("partial",)),
    ("one word", "letconst", "scope", ("partial",)),
    ("short real: yes", "git", "yes", ("partial", "good")),
    ("short real: I haven't", "git", "I haven't", ("partial", "good", "dont_know")),
    ("short real: tool", "booking", "I used a unique index", ("partial",)),
    ("off-topic 1", "booking", "My favourite framework is Django because the admin panel is really handy.", ("off_topic",)),
    ("off-topic 2", "conflict", "Python is my favourite language and I like machine learning a lot.", ("off_topic",)),
    ("rephrase 1", "booking", "Sorry, can you rephrase the question?", ("clarify_request",)),
    ("rephrase 2", "letconst", "what do you mean exactly?", ("clarify_request",)),
    ("rephrase 3", "conflict", "I didn't understand, could you explain it in simpler words", ("clarify_request",)),
    ("rephrase 4", "booking", "huh? which booking, like a hotel?", ("clarify_request",)),
    ("don't know 1", "letconst", "I don't know", ("dont_know",)),
    ("don't know 2", "booking", "no idea tbh", ("dont_know",)),
    ("don't know 3", "conflict", "Hmm, I've never really been in that situation, not sure what to say", ("dont_know",)),
    ("don't know 4", "letconst", "never used javascript sorry", ("dont_know",)),
    ("gibberish 1", "booking", "asdkj qwe zxcmn plo", ("non_answer",)),
    ("gibberish 2", "letconst", "ggjhgjhgukgjhg", ("non_answer",)),
    ("gibberish 3", "conflict", "banana keyboard purple seventeen", ("non_answer",)),
]


async def test_live_answer_type_accuracy_on_a_varied_set(real_db, monkeypatch):  # noqa: F811
    assert real_db.name == TEST_DB and USER.startswith("test-")  # the throwaway test database, never interview_db
    key = dotenv_values(Path(__file__).resolve().parents[1] / ".env").get("GEMINI_API_KEY_INTERVIEW")
    if not key or settings.LLM_PROVIDER != "gemini":
        pytest.skip("GEMINI_API_KEY_INTERVIEW is not set in InterviewService/.env")
    monkeypatch.setattr(settings, "GEMINI_API_KEY_INTERVIEW", key)
    await llm_client.ensure_llm_indexes(real_db)
    llm_client.use_llm_client(LLMClient(GeminiProvider(key, settings.LLM_MODEL, settings.LLM_BASE_URL), db=real_db))
    ictx = {"role": {"title": ROLE["title"], "requirements": ROLE["requirements"]},
            "plan": [{"category": c, "topic": f"slot {i + 1}"} for i, c in enumerate(cfg.STRUCTURE)], "next_slot": None,
            "notes": [], "asked": [], "avoid": [], "used_transitions": []}
    state = {"followUpsAsked": 0, "rephrasesSoFar": 0, "clarificationAsked": False, "scaffoldAsked": False,
             "curiosityAsked": False, "topicTimeLeftSec": 360}
    rows, waits = [], []
    for style, qkey, text, accepted in VARIED:
        ev, _ref, _salvaged = await paced(lambda: generation.evaluate(ictx, FIXED[qkey], text, "text", state, USER), waits)
        rows.append((style, accepted, ev.answerType, ev.answerType in accepted, ev.followUp, ev.transition))
    hits = sum(1 for r in rows if r[3])
    print(f"\nanswerType accuracy: {hits}/{len(rows)} ({100 * hits // len(rows)} %), rate-limit waits={waits or 'none'}")
    for style, accepted, got, ok, follow, transition in rows:
        print(f"  {'OK ' if ok else 'XX '} {style:<22} expected {'/'.join(accepted):<28} got {got:<16} "
              f"next: {follow or '(move on / software line)'} | transition: {transition or '-'}")
    assert hits >= len(rows) * 0.6
