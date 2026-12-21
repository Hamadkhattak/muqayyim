# Module 7 evaluation (`module7_eval.py`)

Measures the skill-verification quizzes with the real assessment key (Gemini) and writes the results to
`docs/evaluation/`.

```bash
# from the repository root, with the AIServices virtual environment
AIServices/backend/venv/Scripts/python.exe scripts/eval/module7_eval.py          # steps 1-5
AIServices/backend/venv/Scripts/python.exe scripts/eval/module7_eval.py --score  # after the CSVs are filled in
```

Requirements: MongoDB running, `GEMINI_API_KEY_ASSESSMENT` set in `AIServices/backend/.env` (never printed), the
embedding model in the local cache. A run makes roughly 40–60 Gemini calls (counted against the daily request limit).

## What it does

1. **Skill quizzes, cold bank** — Python, SQL, React, Docker, Git, Android Studio, Linux, Machine Learning: success,
   time, calls, questions generated, near-duplicates, check rejections, timeouts, fallbacks, unfilled, the 16 / 4 type
   split, the 6 / 8 / 6 difficulty split, every sub-topic ≥ 2. Then a second user per skill (calls, reuse).
2. **Role assessments, cold bank** — Game Developer, Data Analyst, Full-Stack Developer (8, 10 and 15 required skills;
   at most 10 assessed): time, calls, questions per skill, unfilled; then a second user.
3. **Review sample** — `module7_review.csv`: 24 questions (3 per skill) with empty columns `correct_key`, `clear`,
   `on_topic`, `difficulty_ok` (fill with `y` / `n`).
4. **Grading sample** — `module7_grading.csv`: 4 short-answer questions × 3 rows (`good` / `partial` / `wrong`): write
   `answer_text` and a `human_score` (0–1). The questions are also saved in `module7_grading_questions.json`.
5. **Report** — `module7_results.md` (tables) and `module7_results.json` (raw).

`--score` reads the filled CSVs: review pass rates per column, AI grading of the human answers, mean absolute error,
the share within 0.25 and a good / partial / wrong confusion table (good ≥ 0.75, partial 0.25–0.74, wrong < 0.25);
appended to `module7_results.md` (raw: `module7_score.json`).

## Safety

- Everything runs in a throwaway database (`ai_db_eval_module7`, dropped at the end): question bank, sub-topics, seen
  lists, and the LLM client's limit counters, cache and usage. No real user data is read or written.
- Calls are paced by the existing limiter (same limit values): on a refusal the script waits the advised delay and
  continues; waits are reported separately from build times. Role builds start at a fresh limiter minute.
- The console shows counts and timings only; question text is written only to the review / grading files.
