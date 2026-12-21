"""
Module 7 evaluation (Part 6a): skill quizzes, role assessments, a question review sample and a grading sample.

    AIServices/backend/venv/Scripts/python.exe scripts/eval/module7_eval.py            # steps 1-5 (real Gemini)
    AIServices/backend/venv/Scripts/python.exe scripts/eval/module7_eval.py --score    # after filling the CSVs

Safety: everything runs in a throwaway database (EVAL_DB, dropped at the end) — the question bank, sub-topics, seen
lists and the LLM client's limit counters, cache and usage records. No real user data is read or written; the
curated roles are read from AIServices/backend/app/data/curated_roles.json. Calls use the assessment key profile and
are paced by the existing limiter: when it refuses (LLM_RATE_LIMITED), the script waits the advised delay and
continues (generated questions stay in the bank); waits are reported separately from build times. The console shows
counts and timings only — question text goes only into the review / grading CSVs for human reviewers.

Outputs (docs/evaluation/):
  module7_results.md / module7_results.json    tables for steps 1-2 (raw JSON alongside)
  module7_review.csv                           24 questions (3 per skill) with empty review columns
  module7_grading.csv                          4 short-answer questions × 3 empty answer rows (good / partial / wrong)
  module7_grading_questions.json               those questions (stem + key points) so --score can grade them
"""

import argparse
import asyncio
import csv
import json
import logging
import random
import re
import sys
import time
from collections import Counter
from datetime import datetime, timezone
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
BACKEND = ROOT / "AIServices" / "backend"
sys.path.insert(0, str(BACKEND))

from motor.motor_asyncio import AsyncIOMotorClient  # noqa: E402

from app.config import database as database_module  # noqa: E402
from app.config.settings import settings  # noqa: E402
from app.services.embeddings.model import get_manager  # noqa: E402
from app.services.llm import client as llm_client  # noqa: E402
from app.services.llm.client import LLMClient  # noqa: E402
from app.services.llm.errors import LLMError, LLMRateLimited, LLMTimeout, LLMUnavailable  # noqa: E402
from app.services.llm.providers.gemini import GeminiProvider  # noqa: E402
from app.services.quiz import assemble, bank, grading, role  # noqa: E402

EVAL_DB = "ai_db_eval_module7"
OUT = ROOT / "docs" / "evaluation"
SKILLS = ["Python", "SQL", "React", "Docker", "Git", "Android Studio", "Linux", "Machine Learning"]
ROLES = ["game-developer", "data-analyst", "full-stack-developer"]  # 8, 10 and 15 required skills (cap 10)
SEED = 7
MAX_WAITS = 6
TRANSIENT_RETRIES = 2  # a timeout / provider error is retried (after a pause) and reported as a first-try failure

log_lines = []


class Capture(logging.Handler):
    """Keeps the counts-only log lines of the quiz modules ("quiz batch" / "quiz assembled")."""

    def emit(self, record):
        msg = record.getMessage()
        if msg.startswith(("quiz batch", "quiz assembled")):
            log_lines.append(msg)


def parse_counts(line: str) -> dict:
    return {k: int(v) for k, v in re.findall(r"(\w+)=(\d+)", line)}


async def usage_since(db, since):
    return [u async for u in db.llm_usage.find({"at": {"$gte": since}}).sort("at", 1)]


transient_log = []  # (label, error code) of every first-try failure that a retry recovered or not


async def paced(make, label):
    """Run `make()`. On the limiter's refusal wait the advised delay and try again (counted as waiting). A timeout or a
    provider error (LLM_TIMEOUT / LLM_UNAVAILABLE) is what a user would see as a failed start: it is recorded, then
    retried up to TRANSIENT_RETRIES times after a pause (what a user pressing "try again" would get)."""
    waited, retries = 0.0, 0
    for _ in range(MAX_WAITS + TRANSIENT_RETRIES):
        try:
            started = time.perf_counter()
            result = await make()
            return result, time.perf_counter() - started, waited, None
        except LLMRateLimited as exc:
            delay = max(5, int(exc.retry_after or 30)) + 1
            print(f"  [{label}] rate limited by the limiter: waiting {delay} s")
            await asyncio.sleep(delay)
            waited += delay
        except (LLMTimeout, LLMUnavailable) as exc:
            transient_log.append((label, exc.code))
            if retries >= TRANSIENT_RETRIES:
                return None, 0.0, waited, exc.code
            retries += 1
            print(f"  [{label}] {exc.code}: retrying after 10 s ({retries}/{TRANSIENT_RETRIES})")
            await asyncio.sleep(10)
            waited += 10
        except LLMError as exc:
            return None, 0.0, waited, exc.code
    return None, 0.0, waited, "LLM_RATE_LIMITED"


async def setup():
    client = AsyncIOMotorClient(settings.MONGODB_URL, serverSelectionTimeoutMS=3000)
    await client.drop_database(EVAL_DB)
    db = client[EVAL_DB]
    database_module.database = db
    await bank.ensure_quiz_indexes(db)
    await grading.ensure_grade_indexes(db)
    await llm_client.ensure_llm_indexes(db)
    if not settings.GEMINI_API_KEY_ASSESSMENT:
        raise SystemExit("GEMINI_API_KEY_ASSESSMENT is not set")
    manager = get_manager()
    await asyncio.to_thread(manager.load_sync)
    provider = GeminiProvider(settings.GEMINI_API_KEY_ASSESSMENT, settings.LLM_MODEL, settings.LLM_BASE_URL)
    llm_client.use_llm_client(LLMClient(None, db=db, providers={"assessment": provider}))
    for name in ("app.services.quiz.assemble", "app.services.quiz.role"):
        lg = logging.getLogger(name)
        lg.setLevel(logging.INFO)
        lg.addHandler(Capture())
    return client, db


def calls_of(usage):
    real = [u for u in usage if u["status"] not in ("cached", "disabled", "key_missing")]
    return {"calls": len(real), "provider_attempts": sum(u.get("attempts", 0) for u in real),
            "by_status": dict(Counter(u["status"] for u in usage)),
            "latency_ms": [u.get("latency_ms", 0) for u in real], "output_tokens": sum(u.get("output_tokens", 0) for u in real)}


# ── 1. skill quizzes ──────────────────────────────────────────────────────────────────────────────────────────────
async def eval_skill(db, skill):
    row = {"skill": skill}
    t0 = datetime.now(timezone.utc)
    log_lines.clear()
    before = len(transient_log)
    user_a, user_b = f"eval-a-{skill.lower().replace(' ', '-')}", f"eval-b-{skill.lower().replace(' ', '-')}"
    out, secs, waited, error = await paced(lambda: assemble.assemble(skill=skill, user_id=user_a, db=db), skill)
    first_try_errors = [code for _, code in transient_log[before:]]
    usage = calls_of(await usage_since(db, t0))
    summary = parse_counts(next((x for x in reversed(log_lines) if x.startswith("quiz assembled")), ""))
    row.update(success=out is not None, error=error, first_try_ok=out is not None and not first_try_errors,
               first_try_errors=first_try_errors, seconds=round(secs, 1), waited_s=round(waited), **usage,
               generated=summary.get("generated", 0), near_duplicates=summary.get("near_duplicates", 0),
               check_rejections=summary.get("check_rejections", 0), timeouts=summary.get("timeouts", 0),
               fallback_other_subtopic=summary.get("fallback_other_subtopic", 0),
               fallback_seen=summary.get("fallback_seen", 0), unfilled=summary.get("unfilled", 0),
               batches=len([x for x in log_lines if x.startswith("quiz batch")]))
    if out:
        qs = out["questions"]
        types = Counter(q["type"] for q in qs)
        diff = Counter(q["difficulty"] for q in qs)
        per_sub = Counter(q["subtopic"] for q in qs)
        row.update(questions=len(qs), subtopics=len(out["subtopics"]),
                   split_ok=types == {"mcq": 16, "short": 4}, difficulty_ok=diff == {"easy": 6, "medium": 8, "hard": 6},
                   subtopics_min2=all(per_sub.get(s, 0) >= 2 for s in out["subtopics"]))
    # a second user, same skill
    t1 = datetime.now(timezone.utc)
    out_b, secs_b, waited_b, error_b = await paced(lambda: assemble.assemble(skill=skill, user_id=user_b, db=db), skill)
    usage_b = calls_of(await usage_since(db, t1))
    row.update(second_success=out_b is not None, second_error=error_b, second_seconds=round(secs_b, 1),
               second_calls=usage_b["calls"], second_reused=(out_b or {}).get("reused", 0),
               second_generated=(out_b or {}).get("generated", 0))
    return row


# ── 2. role assessments ───────────────────────────────────────────────────────────────────────────────────────────
def role_skills(role_doc, cap=10):
    """Core's rule for a user who holds none of them: essential first, then the rest, in order; any-of → the first."""
    rows = role_doc["required_skills"]
    ordered = [r for r in rows if r.get("importance") == "essential"] + [r for r in rows if r.get("importance") != "essential"]
    out = []
    for r in ordered:
        name = (r.get("any_of") or [r["skill"]])[0]
        if name.lower() not in {x.lower() for x in out}:
            out.append(name)
    return out[:cap]


async def eval_role(db, role_doc):
    skills = role_skills(role_doc)
    row = {"role": role_doc["title"], "required_skills": len(role_doc["required_skills"]), "assessed_skills": len(skills)}
    await asyncio.sleep(max(0, 61 - datetime.now(timezone.utc).second))  # a fresh limiter minute for a fair cold build
    t0 = datetime.now(timezone.utc)
    log_lines.clear()
    before = len(transient_log)
    rid = role_doc["id"]
    out, secs, waited, error = await paced(lambda: role.assemble_role(skills=skills, user_id=f"eval-a-{rid}", db=db), row["role"])
    first_try_errors = [code for _, code in transient_log[before:]]
    usage = calls_of(await usage_since(db, t0))
    summary = parse_counts(next((x for x in reversed(log_lines) if x.startswith("quiz assembled")), ""))
    row.update(success=out is not None, error=error, first_try_ok=out is not None and not first_try_errors,
               first_try_errors=first_try_errors, seconds=round(secs, 1), waited_s=round(waited), **usage,
               generated=summary.get("generated", 0), near_duplicates=summary.get("near_duplicates", 0),
               check_rejections=summary.get("check_rejections", 0), timeouts=summary.get("timeouts", 0),
               rate_limited=summary.get("rate_limited", 0), unfilled=(out or {}).get("unfilled"),
               questions=len((out or {}).get("questions", [])),
               per_skill=dict(Counter(q["skill"] for q in (out or {}).get("questions", []))))
    t1 = datetime.now(timezone.utc)
    out_b, secs_b, _, error_b = await paced(lambda: role.assemble_role(skills=skills, user_id=f"eval-b-{rid}", db=db), row["role"])
    row.update(second_success=out_b is not None, second_error=error_b, second_seconds=round(secs_b, 1),
               second_calls=calls_of(await usage_since(db, t1))["calls"], second_reused=(out_b or {}).get("reused", 0),
               second_unfilled=(out_b or {}).get("unfilled"))
    return row


# ── 3-4. review and grading samples ───────────────────────────────────────────────────────────────────────────────
async def export_samples(db):
    rng = random.Random(SEED)
    review, short_pool = [], []
    for skill in SKILLS:
        key = skill.lower()
        docs = [d async for d in db.quiz_questions.find({"skill_key": key}, {"embedding": 0})]
        rng.shuffle(docs)
        review += [(skill, d) for d in docs[:3]]
        short_pool += [(skill, d) for d in docs if d["type"] == "short"]
    with open(OUT / "module7_review.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["question_id", "skill", "subtopic", "type", "difficulty", "stem", "options", "correct_answer",
                    "explanation", "correct_key", "clear", "on_topic", "difficulty_ok", "notes"])
        for skill, d in review:
            options = " | ".join(f"{chr(65 + i)}) {o}" for i, o in enumerate(d.get("options") or []))
            correct = (chr(65 + d["correct_index"]) if d["type"] == "mcq" else " | ".join(d.get("key_points") or []))
            w.writerow([str(d["_id"]), skill, d.get("subtopic", ""), d["type"], d["difficulty"], d["stem"], options, correct,
                        d.get("explanation", ""), "", "", "", "", ""])
    rng.shuffle(short_pool)
    picked, seen_skills = [], set()
    for skill, d in short_pool:  # 4 short-answer questions from 4 different skills
        if skill not in seen_skills:
            picked.append((skill, d))
            seen_skills.add(skill)
        if len(picked) == 4:
            break
    with open(OUT / "module7_grading.csv", "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f)
        w.writerow(["question_id", "skill", "stem", "key_points", "answer_kind", "answer_text", "human_score"])
        for skill, d in picked:
            for kind in ("good", "partial", "wrong"):
                w.writerow([str(d["_id"]), skill, d["stem"], " | ".join(d["key_points"]), kind, "", ""])
    with open(OUT / "module7_grading_questions.json", "w", encoding="utf-8") as f:
        json.dump([{"question_id": str(d["_id"]), "skill": skill, "stem": d["stem"], "key_points": d["key_points"],
                    "subtopic": d.get("subtopic", ""), "difficulty": d["difficulty"]} for skill, d in picked], f, indent=1)
    return len(review), len(picked)


# ── 5. report ─────────────────────────────────────────────────────────────────────────────────────────────────────
def yn(v):
    return "yes" if v else "no"


def write_report(skills, roles, meta):
    lines = [
        "# Module 7 evaluation (Part 6a)", "",
        f"Run: {meta['started']} → {meta['finished']} · each case uses its own users (the per-user daily quota applies per user) · model `{meta['model']}` · assessment key profile · throwaway "
        f"database `{EVAL_DB}` (dropped) · prompts `quiz_questions@v3`, `skill_topics@v1`, `quiz_role@v1`. Raw data: "
        "`module7_results.json`. Times exclude limiter waits (shown separately).", "",
        "## 1. Skill quizzes, cold bank (user A), then a second user (user B)", "",
        "| Skill | OK | First try | Time (s) | Waited (s) | Calls (attempts) | Generated | Near-dup. | Check rej. | Timeouts | Fallback b / c | Unfilled | 16 / 4 | 6 / 8 / 6 | Sub-topics ≥ 2 | B: calls | B: reused |",
        "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|",
    ]
    for r in skills:
        lines.append(f"| {r['skill']} | {yn(r['success'])}{' (' + r['error'] + ')' if r.get('error') else ''} | "
                     f"{'yes' if r.get('first_try_ok') else 'no: ' + ', '.join(r.get('first_try_errors') or ['-'])} | {r['seconds']} | "
                     f"{r['waited_s']} | {r['calls']} ({r['provider_attempts']}) | {r['generated']} | {r['near_duplicates']} | "
                     f"{r['check_rejections']} | {r['timeouts']} | {r['fallback_other_subtopic']} / {r['fallback_seen']} | "
                     f"{r['unfilled']} | {yn(r.get('split_ok'))} | {yn(r.get('difficulty_ok'))} | {yn(r.get('subtopics_min2'))} | "
                     f"{r['second_calls']} | {r['second_reused']} |")
    ok = [r for r in skills if r["success"]]
    if ok:
        first = sum(1 for r in skills if r.get("first_try_ok"))
        lines += ["", f"First try: {first} / {len(skills)} built without a timeout / provider error (a failed first try is "
                  "what a user sees as a failed start; the script then retried, as a user pressing \"try again\" would)."]
        lines += ["", f"Totals: {len(ok)} / {len(skills)} built; mean {sum(r['seconds'] for r in ok) / len(ok):.1f} s; "
                  f"{sum(r['calls'] for r in skills)} calls for user A, {sum(r['second_calls'] for r in skills)} for user B."]
    lines += ["", "## 2. Role assessments, cold bank (user A), then a second user (user B)", "",
              "| Role | Required → assessed skills | OK | First try | Time (s) | Waited (s) | Calls (attempts) | Questions | Unfilled | Near-dup. | Check rej. | Timeouts | Rate limited | Questions per skill | B: calls | B: reused |",
              "|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|"]
    for r in roles:
        per = ", ".join(f"{k} {v}" for k, v in r["per_skill"].items())
        lines.append(f"| {r['role']} | {r['required_skills']} → {r['assessed_skills']} | {yn(r['success'])}"
                     f"{' (' + r['error'] + ')' if r.get('error') else ''} | "
                     f"{'yes' if r.get('first_try_ok') else 'no: ' + ', '.join(r.get('first_try_errors') or ['-'])} | {r['seconds']} | {r['waited_s']} | {r['calls']} "
                     f"({r['provider_attempts']}) | {r['questions']} | {r['unfilled']} | {r['near_duplicates']} | "
                     f"{r['check_rejections']} | {r['timeouts']} | {r['rate_limited']} | {per} | {r['second_calls']} | {r['second_reused']} |")
    lines += ["", "## 3–4. Human review samples", "",
              f"- `module7_review.csv`: {meta['review_rows']} questions (3 per skill) — fill correct_key, clear, on_topic, "
              "difficulty_ok with y / n.",
              f"- `module7_grading.csv`: {meta['grading_questions']} short-answer questions × 3 rows (good / partial / wrong) — "
              "write an answer_text and a human_score (0–1) per row.",
              "- Then run `module7_eval.py --score`; its results are appended below.", ""]
    (OUT / "module7_results.md").write_text("\n".join(lines), encoding="utf-8")


async def run():
    OUT.mkdir(parents=True, exist_ok=True)
    started = datetime.now(timezone.utc)
    client, db = await setup()
    try:
        skills = []
        for skill in SKILLS:
            r = await eval_skill(db, skill)
            print(f"skill {skill}: ok={r['success']} {r['seconds']} s, calls {r['calls']}, generated {r['generated']}, "
                  f"near-dup {r['near_duplicates']}, unfilled {r['unfilled']}; user B calls {r['second_calls']}")
            skills.append(r)
        roles_data = {r["id"]: r for r in json.loads((BACKEND / "app" / "data" / "curated_roles.json").read_text(encoding="utf-8"))["roles"]}
        roles = []
        for rid in ROLES:
            r = await eval_role(db, roles_data[rid])
            print(f"role {r['role']}: ok={r['success']} {r['seconds']} s, calls {r['calls']}, questions {r['questions']}, "
                  f"unfilled {r['unfilled']}; user B calls {r['second_calls']}")
            roles.append(r)
        review_rows, grading_questions = await export_samples(db)
        meta = {"started": started.isoformat(timespec="seconds"), "finished": datetime.now(timezone.utc).isoformat(timespec="seconds"),
                "model": settings.LLM_MODEL, "review_rows": review_rows, "grading_questions": grading_questions}
        (OUT / "module7_results.json").write_text(json.dumps({"meta": meta, "skills": skills, "roles": roles}, indent=1,
                                                             default=str), encoding="utf-8")
        write_report(skills, roles, meta)
        print(f"review rows {review_rows}, grading questions {grading_questions}; results in {OUT}")
    finally:
        await client.drop_database(EVAL_DB)
        print(f"{EVAL_DB} dropped")


# ── --score ───────────────────────────────────────────────────────────────────────────────────────────────────────
def bucket(score):
    return "good" if score >= 0.75 else "partial" if score >= 0.25 else "wrong"


async def score():
    review = list(csv.DictReader(open(OUT / "module7_review.csv", encoding="utf-8-sig")))
    lines = ["", "## Scoring (`--score`, " + datetime.now(timezone.utc).isoformat(timespec="seconds") + ")", "",
             "### Question review", "", "| Check | Reviewed | Yes | Pass rate |", "|---|---|---|---|"]
    for col in ("correct_key", "clear", "on_topic", "difficulty_ok"):
        vals = [r[col].strip().lower() for r in review if r[col].strip()]
        yes = sum(v in ("y", "yes") for v in vals)
        lines.append(f"| {col} | {len(vals)} | {yes} | {(100 * yes / len(vals)) if vals else 0:.0f} % |")
    rows = [r for r in csv.DictReader(open(OUT / "module7_grading.csv", encoding="utf-8-sig"))
            if r["answer_text"].strip() and r["human_score"].strip()]
    questions = {q["question_id"]: q for q in json.load(open(OUT / "module7_grading_questions.json", encoding="utf-8"))}
    if not rows:
        lines += ["", "No grading rows with answer_text and human_score yet."]
    else:
        client, db = await setup()
        try:
            from bson import ObjectId
            for qid, q in questions.items():
                await db.quiz_questions.insert_one({"_id": ObjectId(qid), "skill_key": q["skill"].lower(), "type": "short",
                                                    "difficulty": q["difficulty"], "subtopic": q["subtopic"], "stem": q["stem"],
                                                    "key_points": q["key_points"], "stem_hash": bank.stem_hash(q["stem"])})
            results = []
            for i, r in enumerate(rows):
                request = grading.GradeRequest.model_validate({"attempt_id": f"eval-{i}", "items": [
                    {"question_id": r["question_id"], "answer_text": r["answer_text"][:1000]}]})
                out, _, _, error = await paced(lambda: grading.grade(request, "eval-grader", db), "grade")
                ai = out["items"][0]["score"] if out else None
                results.append({"kind": r["answer_kind"], "human": float(r["human_score"]), "ai": ai, "error": error})
        finally:
            await client.drop_database(EVAL_DB)
        graded = [x for x in results if x["ai"] is not None]
        mae = sum(abs(x["ai"] - x["human"]) for x in graded) / len(graded) if graded else 0
        within = sum(abs(x["ai"] - x["human"]) <= 0.25 for x in graded)
        conf = Counter((bucket(x["human"]), bucket(x["ai"])) for x in graded)
        lines += ["", "### AI grading vs human", "",
                  f"{len(graded)} of {len(results)} answers graded; mean absolute error {mae:.3f}; "
                  f"within 0.25: {within} / {len(graded)} ({(100 * within / len(graded)) if graded else 0:.0f} %).", "",
                  "| Human \\ AI | good | partial | wrong |", "|---|---|---|---|"]
        for h in ("good", "partial", "wrong"):
            lines.append(f"| {h} | " + " | ".join(str(conf.get((h, a), 0)) for a in ("good", "partial", "wrong")) + " |")
        lines += ["", "Buckets: good ≥ 0.75, partial 0.25–0.74, wrong < 0.25."]
        (OUT / "module7_score.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    with open(OUT / "module7_results.md", "a", encoding="utf-8") as f:
        f.write("\n".join(lines) + "\n")
    print("scoring appended to module7_results.md")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--score", action="store_true", help="score the filled review / grading CSVs")
    args = parser.parse_args()
    asyncio.run(score() if args.score else run())
