# InterviewService (Module 8 — Mock Interview)

FastAPI microservice on port **8100** with its own database (**interview_db**) and its own Gemini key
(`GEMINI_API_KEY_INTERVIEW`, no fallback). Phase 1 is the skeleton only: health, authentication through CoreServices,
the AI-consent check and the LLM client copied from AIServices. No interview features yet.

## Run

```powershell
cd InterviewService
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
copy .env.example .env      # then fill in INTERNAL_API_KEY, JWT_SECRET (same as CoreServices) and GEMINI_API_KEY_INTERVIEW
.\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8100
```

The API Gateway proxies `/api/interview/*` to `INTERVIEW_SERVICE_URL` (default `http://127.0.0.1:8100`).

## Endpoints

- `GET /health` — service and database state, whether the interview key is set (never its value).
- `/api/interview/*` (JWT from CoreServices **and** the current AI consent) — see `app/routes/interview.py`:
  `GET /status`, `GET /roles`, `POST /sessions`, `GET /sessions`, `GET|DELETE /sessions/{id}`,
  `POST /sessions/{id}/questions/{idx}/turns/{t}/start`, `POST /sessions/{id}/questions/{idx}/turns/{t}/answer`, `POST /sessions/{id}/complete`,
  `POST /sessions/{id}/abandon`. Answers arrive as text (typed, or transcribed in the browser); there is no audio.
- Internal (X-Internal-Key; blocked at the gateway): `GET /internal/users/{userId}/interview-summary` (Module 9),
  `DELETE /internal/users/{userId}/interviews` (account deletion; CoreServices calls it).

## Interview rules

Interviews are for the user's selected careers that are still in their matches (CoreServices
`GET /internal/users/{userId}/interview-roles`: roleId, title, up to 10 requirement skills; otherwise 403
`ROLE_NOT_SELECTED`). `app/config/interview.py`: easy / medium / hard; 7 main questions in interview order
(behavioural warm-up, 3 technical of increasing depth, 2 problem_solving, behavioural close), written one at a time
from the previous answer. The model classifies every reply (good / partial / off_topic / dont_know / clarify_request /
non_answer) and decides the next move (probe with a quoted `basedOn`, redirect, one curiosity follow-up, scaffold,
rephrase); code only enforces output guarantees (schema, no URLs, lengths, no expected point quoted, the quote is
real, no transition reused), a topic time budget (4 / 6 min) and a hidden cap of 5 follow-ups. Input without letters
is treated as empty (no AI call). 120 s per main question + 15 s grace, one in progress, expired after 2 hours.
`INTERVIEW_LIMITS_ENABLED` (default true) turns on 3 interviews per Asia/Karachi day and the per-user daily AI quota
(`INTERVIEW_USER_DAILY_QUOTA`); `INTERVIEW_BLOCK_PASTE` (default true; copied onto each new session). Prompts: `interview_questions@v5`,
`interview_answer_eval@v5` / `interview_followup_eval@v4`, `interview_next_question@v2`, `interview_report@v4`. Scoring in
`app/services/interview/scoring.py` (pure functions; formulas in its docstring). Expected points are never returned
by a public route. All API datetimes are timezone-aware UTC (`+00:00`; tz_aware Mongo client); each started,
unanswered question carries `remainingSec`, which the room counts down from. Logs hold ids, lengths, durations and check names only.

## Confidence (video mode)

Measured and shown per part on the report (text mode: N/A). Weights in `app/config/interview.py`, code in
`app/services/interview/scoring.py`:

- **Confidence** = 40 % Delivery + 40 % Presence + 20 % Language; without camera data 65 % Delivery + 35 % Language.
  It is one of the categories averaged into the overall total.
- **Delivery** (0-100) = 25 % pauses + 25 % silence + 20 % fillers + 15 % pace + 15 % skips, each 0-100:
  pauses = 100 − 25 × long pauses (> 2 s) per minute; silence = 100 up to 20 % of the answer time silent, falling to
  0 at 70 %; fillers = 100 − 20 × filler words per minute; pace = 100 at 110-160 wpm, else 100 × wpm / 110 or
  100 × 160 / wpm; skips = 100 × (1 − share of questions skipped). Pauses and silence are measured in the browser from
  the speech-recognition timing (`speechMetrics`), because the transcript hides them; a component without data is
  left out and the other weights are rescaled.
- **Presence** (0-100) = 35 % attention on screen + 25 % upright & centred + 20 % face in frame + 20 % head stability,
  from MediaPipe Face Landmarker on the candidate's device (`visualMetrics`, numbers only; at least 10 frames).
  Attention is measured relative to a 3-second calibration before question 1 (head pose and gaze within ±12° of
  the candidate's own sitting position); without calibration, fixed limits are used and the report says so.
- **Language** = the model's judgement of decisive, committed wording vs hedging (its `confidence` field).

These are behavioural indicators, not judgements of emotion or personality.

## Auth and consent

`app/middleware/auth.py` (adapted from AIServices): the JWT is checked with `JWT_SECRET`, then the user's live state is
read from CoreServices `GET /internal/users/:id/auth-state` (X-Internal-Key; cached `AUTH_CACHE_TTL_SECONDS`;
CoreServices down with no cache → 503 `AUTH_UNAVAILABLE`). `require_ai_consent` uses its `aiConsent` field → 403
`AI_CONSENT_REQUIRED` when false.

## LLM

`app/services/llm/` is copied from `AIServices/backend/app/services/llm/` (each file says so in its first line; keep in
sync manually). One key profile, `interview`; a missing key → 503 `INTERVIEW_KEY_MISSING`. `llm_limits`, `llm_cache`
and `llm_usage` live in `interview_db`. Per-user daily quota: `INTERVIEW_USER_DAILY_QUOTA` (276 = 3 × 92, the worst case of one interview).

## Tests

```powershell
.\venv\Scripts\python.exe -m pytest -q
```

Tests never reach Gemini (the adapter is blocked; `FakeProvider` is used) and use the throwaway database
`interview_db_test`. `scripts/run_all_tests` runs this suite too.
