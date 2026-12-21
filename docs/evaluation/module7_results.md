# Module 7 evaluation (Part 6a)

Run: 2026-12-03T17:16:58+00:00 → 2026-12-03T17:25:34+00:00 · each case uses its own users (the per-user daily quota applies per user) · model `gemini-3.5-flash-lite` · assessment key profile · throwaway database `ai_db_eval_module7` (dropped) · prompts `quiz_questions@v3`, `skill_topics@v1`, `quiz_role@v1`. Raw data: `module7_results.json`. Times exclude limiter waits (shown separately).

## 1. Skill quizzes, cold bank (user A), then a second user (user B)

| Skill | OK | First try | Time (s) | Waited (s) | Calls (attempts) | Generated | Near-dup. | Check rej. | Timeouts | Fallback b / c | Unfilled | 16 / 4 | 6 / 8 / 6 | Sub-topics ≥ 2 | B: calls | B: reused |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Python | yes | yes | 47.5 | 0 | 4 (5) | 20 | 0 | 0 | 1 | 0 / 0 | 0 | yes | yes | yes | 0 | 20 |
| SQL | yes | yes | 26.2 | 0 | 3 (5) | 20 | 0 | 0 | 0 | 0 / 0 | 0 | yes | yes | yes | 0 | 20 |
| React | yes | yes | 35.9 | 0 | 3 (6) | 20 | 0 | 0 | 0 | 0 / 0 | 0 | yes | yes | yes | 0 | 20 |
| Docker | yes | yes | 52.0 | 0 | 3 (6) | 20 | 0 | 0 | 0 | 0 / 0 | 0 | yes | yes | yes | 0 | 20 |
| Git | yes | yes | 53.5 | 0 | 4 (8) | 20 | 1 | 0 | 0 | 0 / 0 | 0 | yes | yes | yes | 0 | 20 |
| Android Studio | yes | yes | 26.8 | 0 | 4 (4) | 20 | 1 | 0 | 0 | 0 / 0 | 0 | yes | yes | yes | 0 | 20 |
| Linux | yes | yes | 51.8 | 0 | 3 (7) | 20 | 0 | 1 | 0 | 0 / 0 | 0 | yes | yes | yes | 0 | 20 |
| Machine Learning | yes | no: LLM_UNAVAILABLE | 13.2 | 10 | 4 (6) | 10 | 0 | 0 | 0 | 0 / 0 | 0 | yes | yes | yes | 0 | 20 |

First try: 7 / 8 built without a timeout / provider error (a failed first try is what a user sees as a failed start; the script then retried, as a user pressing "try again" would).

Totals: 8 / 8 built; mean 38.4 s; 28 calls for user A, 0 for user B.

## 2. Role assessments, cold bank (user A), then a second user (user B)

| Role | Required → assessed skills | OK | First try | Time (s) | Waited (s) | Calls (attempts) | Questions | Unfilled | Near-dup. | Check rej. | Timeouts | Rate limited | Questions per skill | B: calls | B: reused |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Game Developer | 8 → 8 | yes | yes | 44.8 | 0 | 6 (11) | 24 | 0 | 0 | 0 | 1 | 0 | Unity 3, C# 3, OpenGL 3, Game Physics 3, Game AI 3, Linear Algebra 3, Shader Programming 3, Collision detection 3 | 0 | 24 |
| Data Analyst | 10 → 10 | yes | yes | 19.1 | 0 | 5 (7) | 30 | 0 | 0 | 0 | 0 | 0 | SQL 3, Excel 3, Python 3, Pandas 3, Power BI 3, Data cleaning 3, Data Visualization 3, Matplotlib 3, Statistics 3, Regression analysis 3 | 0 | 30 |
| Full-Stack Developer | 15 → 10 | yes | yes | 32.9 | 0 | 7 (10) | 30 | 0 | 1 | 1 | 0 | 0 | HTML 3, CSS 3, JavaScript 3, React 3, Node.js 3, npm 3, PostgreSQL 3, Redis 3, REST APIs 3, Tailwind CSS 3 | 0 | 30 |

## 3–4. Human review samples

- `module7_review.csv`: 24 questions (3 per skill) — fill correct_key, clear, on_topic, difficulty_ok with y / n.
- `module7_grading.csv`: 4 short-answer questions × 3 rows (good / partial / wrong) — write an answer_text and a human_score (0–1) per row.
- Then run `module7_eval.py --score`; its results are appended below.
