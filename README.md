# Muqayyim – AI-Powered Career Guidance and Skill Assessment Platform

AI-Powered Career Guidance & Skill Assessment. Muqayyim turns a CV into a skills profile and guides a job seeker
from there: CV parsing and a CV builder, career matching with clear skill gaps, personalised learning paths, skill
verification quizzes, AI mock interviews and a career readiness dashboard, plus an admin panel. Built as a Final
Year Project using a React SPA, an Express API Gateway, a Node.js Core Service, a Python AI Service and a Python
Interview Service.

---

## Architecture

```
                 Browser ── React + Vite + Tailwind SPA (CoreServices/frontend, dev server :5174)
                                         │  every API call goes to the gateway (VITE_API_BASE_URL)
                                         ▼
┌──────────────────────────────────────────────────────────────────────────────────────┐
│ API Gateway :8080  (Express + http-proxy-middleware)                                  │
│ helmet · CORS · per-IP rate limits (login, register, reset, verify, CV upload) ·      │
│ body-size limits · upstream timeouts · X-Request-Id                                    │
└───────────────┬──────────────────────────────┬──────────────────────────┬─────────────┘
                │ /api/auth, /api/profile,      │ /api/cv, /api/embeddings  │ /api/interview
                │ /api/generated-cvs, /api/ai,  │                          │
                │ /api/career-matches,          │                          │
                │ /api/learning-paths,          │                          │
                │ /api/skill-verification,      │                          │
                │ /api/readiness, /api/admin    │                          │
                ▼                              ▼                          ▼
┌───────────────────────────┐  ┌───────────────────────────────┐  ┌─────────────────────────┐
│ CoreServices :3000        │  │ AIServices :8000              │  │ InterviewService :8100  │
│ Node.js + Express         │  │ FastAPI (Python)              │  │ FastAPI (Python)        │
│ • accounts, JWT, email    │  │ • CV parsing (spaCy, PDF/DOC/ │  │ • AI mock interviews    │
│   verification, lockout   │  │   DOCX), skill extraction     │  │   (text and voice,      │
│ • profile builder, GitHub │  │ • skill embeddings            │  │   camera presence)      │
│ • CV generator            │  │   (bge-small) + FAISS         │  │ • scoring and reports   │
│ • career matches, learning│  │   role-skill index            │  │                         │
│   paths, quizzes,         │  │   (ESCO / O*NET + curated)    │  │                         │
│   readiness (→ AI / IS)   │  │ • career matching, learning   │  │                         │
│ • admin panel, error logs │  │   paths, quiz generation,     │  │                         │
│                           │  │   CV assist (Gemini)          │  │                         │
└─────────────┬─────────────┘  └───────────────┬───────────────┘  └────────────┬────────────┘
              │      ◀── /internal/* service calls with X-Internal-Key ──▶       │
              ▼                                 ▼                               ▼
        MongoDB core_db                  MongoDB ai_db                MongoDB interview_db
     (users, profiles, CVs,        (parsed CVs, embeddings,       (interview sessions, limits)
      paths, quizzes, logs)          professions, LLM cache)

  Gemini (Google AI) is called only by AIServices and InterviewService, each AI feature group with its own
  key profile: default (LLM_API_KEY) and assessment (GEMINI_API_KEY_ASSESSMENT) in AIServices, interview
  (GEMINI_API_KEY_INTERVIEW) in InterviewService — separate keys with their own rate limits and daily quotas.
```

- **Database per service:** CoreServices owns `core_db`, AIServices `ai_db`, InterviewService `interview_db`. A
  service never reads another service's database; it calls that service's `/internal/*` API with `X-Internal-Key`.
- **Auth:** CoreServices issues the JWT (`userId`, `role`). The gateway forwards it unchanged; AIServices and
  InterviewService verify it with the shared `JWT_SECRET` and check the user with Core. The user id always comes
  from the token, never from a request body.
- **FAISS:** the role-skill index is built from the published profession data (ESCO / O*NET imports via Admin →
  Professions & Skills, plus curated roles) and saved under `ROLE_INDEX_DIR` (git-ignored).

### Gateway routes

| Prefix | Service | Module |
|---|---|---|
| `/api/auth` | CoreServices | 1 User management (accounts, email verification, password reset) |
| `/api/cv`, `/api/embeddings` | AIServices | 2 CV parsing, skill embeddings |
| `/api/profile` | CoreServices | 3 Profile builder |
| `/api/generated-cvs`, `/api/ai` | CoreServices (→ AIServices for AI assist) | 4 CV generator, AI consent |
| `/api/career-matches` | CoreServices → AIServices | 5 Career matching |
| `/api/learning-paths` | CoreServices → AIServices | 6 Learning paths |
| `/api/skill-verification` | CoreServices → AIServices | 7 Skill verification |
| `/api/interview` | InterviewService | 8 Mock interview |
| `/api/readiness` | CoreServices → AIServices, InterviewService | 9 Career readiness |
| `/api/admin` | CoreServices | 10 Admin panel |

---

## Modules

1. **User Management** — sign-up with a 6-digit email code, login with lockout, password reset and change, profile email change.
2. **CV Parsing** — upload a PDF/DOC/DOCX CV and extract skills, education, experience and certifications for review.
3. **Profile Builder** — review and edit the profile, import skills from GitHub repositories.
4. **CV Generator** — build a CV from the profile with templates and design settings, AI writing assist, PDF export.
5. **Career Matching** — semantic matching of the profile to IT roles (embeddings + FAISS) with a match % and missing skills.
6. **Learning Paths** — an ordered plan of skills to learn for a chosen role, with suggested resources and progress.
7. **Skill Verification** — AI-generated quizzes that verify a skill at a level; passed skills count as verified.
8. **AI Mock Interview** — role-based interviews in text or voice mode, with follow-up questions, scores and a report.
9. **Career Readiness Dashboard** — one readiness score per target role from verified skills, matches, interviews and learning.
10. **Admin Panel** — users, metrics and health, logs, taxonomy (ESCO / O*NET), AI usage, safe configuration, interviews.

---

## Repository Structure

```
Muqayyim/
├── README.md
├── API Gateway/              ← Express gateway (port 8080): app.js, config.js, middleware/, tests/
├── CoreServices/             ← Node.js core service (port 3000)
│   ├── server.js, app.js
│   ├── backend/              ← config, controllers, models, routes, services, admin/, migrations/
│   ├── tests/                ← Jest
│   └── frontend/             ← React + Vite SPA (port 5174): src/pages, components, services, context
├── AIServices/
│   └── backend/              ← FastAPI AI service (port 8000): app/, tests/, requirements.txt
├── InterviewService/         ← FastAPI interview service (port 8100): app/, tests/, requirements.txt
├── scripts/                  ← run_all_tests.(sh|ps1|py), migrations (e.g. migrate_email_verified.js)
└── docs/                     ← module docs, testing records (docs/testing/TEST_LOG.md, TEST_CATALOG.md)
```

---

## Prerequisites

| Tool | Version | Check |
|------|---------|-------|
| Node.js | 18+ | `node -v` |
| Python | 3.9+ | `python --version` |
| MongoDB | 6+ | `mongod --version` |

---

## Setup

### 1. Start MongoDB

```powershell
# Windows — if installed as a service
net start MongoDB
```

```bash
# macOS
brew services start mongodb-community
# Linux
sudo systemctl start mongod
```

### 2. Environment files

Copy each `.env.example` to `.env` in the same folder and fill it in. The examples list and explain every variable;
never commit a `.env` file.

| File | Main variables (names only) |
|---|---|
| `CoreServices/.env.example` | `MONGODB_URL`, `CORE_DB_NAME`, `JWT_SECRET`, `INTERNAL_API_KEY`, `VERIFICATION_CODE_SECRET` (required: Core will not start without it), `EMAIL_SERVICE`, `EMAIL_USER`, `EMAIL_PASSWORD`, `FRONTEND_URL`, `AI_SERVICE_URL`, `INTERVIEW_SERVICE_URL`, `ADMIN_SEED_*` |
| `AIServices/backend/.env.example` | `MONGODB_URL`, `AI_DB_NAME`, `JWT_SECRET`, `INTERNAL_API_KEY`, `CORE_SERVICE_URL`, `ROLE_INDEX_DIR`, `LLM_*`, `LLM_API_KEY`, `GEMINI_API_KEY_ASSESSMENT`, `AI_LIMITS_ENABLED` |
| `InterviewService/.env.example` | `MONGODB_URL`, `INTERVIEW_DB_NAME`, `JWT_SECRET`, `INTERNAL_API_KEY`, `CORE_URL`, `LLM_*`, `GEMINI_API_KEY_INTERVIEW`, `INTERVIEW_LIMITS_ENABLED` |
| `API Gateway/.env.example` | `AUTH_SERVICE_URL`, `CV_SERVICE_URL`, `INTERVIEW_SERVICE_URL`, `FRONTEND_URL`, `RATE_LIMIT_*` (defaults are fine) |
| `CoreServices/frontend/.env.example` | `VITE_API_BASE_URL` (the gateway URL; the frontend talks only to the gateway) |

- `JWT_SECRET` and `INTERNAL_API_KEY` must be the same in CoreServices, AIServices and InterviewService.
- Use separate Gemini keys for the three key profiles (ideally from separate Google projects).
- Generate secrets with `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"`.
- `AIServices/.env.example` (outside `backend/`) is an outdated subset; use `AIServices/backend/.env.example`.

### 3. Install dependencies

```powershell
# Node services
cd CoreServices; npm install
cd frontend; npm install
cd "..\..\API Gateway"; npm install

# AIServices
cd ..\AIServices\backend
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
.\venv\Scripts\python.exe -m spacy download en_core_web_sm

# InterviewService
cd ..\..\InterviewService
python -m venv venv
.\venv\Scripts\python.exe -m pip install -r requirements.txt
```

### 4. One-time data steps

- Existing accounts from before email verification: `node scripts/migrate_email_verified.js --dry-run`, then without
  `--dry-run` (marks them verified as "legacy"; idempotent, deletes nothing).
- The first admin account is created on Core's first start from `ADMIN_SEED_*`.
- Profession data and the FAISS index: import / publish ESCO or O*NET in Admin → Professions & Skills (see `AIServices/SETUP.md`).

---

## Running the Project

Five terminals, from the repository root:

```powershell
# 1. CoreServices (port 3000)
cd CoreServices; npm run dev

# 2. AIServices (port 8000; API docs at http://localhost:8000/docs)
cd AIServices\backend; .\venv\Scripts\python.exe -m uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload

# 3. InterviewService (port 8100; health at http://127.0.0.1:8100/health)
cd InterviewService; .\venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 8100

# 4. API Gateway (port 8080)
cd "API Gateway"; npm start

# 5. Frontend (port 5174; predev copies the MediaPipe wasm files into public/mediapipe/wasm)
cd CoreServices\frontend; npm run dev
```

Open **http://localhost:5174**.

| Service | URL |
|---|---|
| Frontend | http://localhost:5174 |
| API Gateway | http://localhost:8080 (health: `/health`) |
| CoreServices | http://localhost:3000 |
| AIServices | http://localhost:8000 (docs: `/docs`) |
| InterviewService | http://127.0.0.1:8100 (health: `/health`) |

---

## Tests

Run every suite and record the run (needs MongoDB and the AIServices / InterviewService venvs):

```bash
scripts/run_all_tests.sh                # Git Bash; or .\scripts\run_all_tests.ps1 in PowerShell
scripts/run_all_tests.sh --only core,gateway
```

Each run is appended to `docs/testing/test-runs.md` and `docs/testing/runs/<date>-<commit>.json`. A non-zero exit
code means a suite failed; the strict xfails listed in `docs/testing/TEST_LOG.md` are not failures. The change
history of tests is in `docs/testing/TEST_LOG.md` and the requirement → test map in `docs/testing/TEST_CATALOG.md`.

Latest run (`2026-12-06T123137-d9f0610`, all suites) — **PASS**:

| Suite | Result |
|---|---|
| AIServices pytest | 773 passed, 1 skipped, 7 deselected |
| AIServices pytest -m slow (real model) | 2 passed, 2 xfailed |
| InterviewService pytest | 134 passed, 2 deselected |
| CoreServices Jest | 467 passed (38 suites) |
| API Gateway Jest | 102 passed (13 suites) |
| Frontend (node --test + Vitest) | 429 passed (85 node + 344 Vitest) |

---

## Troubleshooting

| Problem | Fix |
|---------|-----|
| Core exits with "VERIFICATION_CODE_SECRET is not set" | Add it to `CoreServices/.env` (at least 32 characters; see `.env.example`) |
| `401` / "session ended" right after login | `JWT_SECRET` differs between the services |
| `503` "service unavailable" notices | The service behind that route is not running (see the gateway routes table) |
| Login says to verify the email | Enter the code from the email on the verify page, or use "Resend code" |
| Career matching or quizzes say the role index is missing | Publish profession data in Admin → Professions & Skills so the FAISS index is built |
| AI features say they are off | Give AI consent in Profile, and check the `LLM_*` / Gemini key variables of that service |
