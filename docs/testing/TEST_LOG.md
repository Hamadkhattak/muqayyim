# Muqayyim — test log

The history of every test run and manual check for the project, one section per change, in order.
For the requirement-by-requirement view see [TEST_CATALOG.md](TEST_CATALOG.md). From 2026-10-15 every full
run is also appended automatically to [test-runs.md](test-runs.md) by `scripts/run_all_tests`.

**How to read the sources of each entry**

- **Reconstructed** — rebuilt afterwards only from the git history, the change notes in `docs/changes/`, the
  evaluation reports in `docs/evaluation/` and the test files. Where none of these records a number, the entry says
  **not recorded**; nothing is estimated.
- **Recorded** — the 9c entries: copied from the actual test output at the time the change was made (the work
  session's run results), not reconstructed.
- **Automatic** — from 2026-10-15 on: `docs/testing/test-runs.md` and `docs/testing/runs/*.json`.

Personal data is masked: test accounts are "test user" / "admin", ids and emails are not reproduced.

## Suite counts over time

AI = AIServices pytest (normal run), AI slow = `pytest -m slow` (real embedding model), Core = CoreServices Jest,
GW = API Gateway Jest, FE node = frontend `node --test`, FE Vitest = frontend Vitest. "—" = suite did not exist yet;
"n/r" = not recorded.

| Change | Commit | AI | AI slow | Core | GW | FE node | FE Vitest | Source |
|---|---|---|---|---|---|---|---|---|
| Baseline (before Problem 1) | `1102853`…`0b48ec1` | — | — | — | — | — | — | reconstructed |
| 01 Service separation | `344889d` | n/r | — | n/r | n/r | — | — | reconstructed |
| 02 Auth hardening | `1254517` | n/r | — | 65 | 6 | n/r | — | reconstructed |
| 03 Live auth checks | `c54171d` | 27 | — | 80 | 7 | 9 | — | reconstructed |
| 04 Gateway hardening | `a432975` | 30 | — | 83 | 35 | 14 | — | reconstructed |
| 05 Error logging | `a14b4da` | 44 | — | 115 | 42 | 14 | 6 | reconstructed |
| 06 Profile validation | `e830220` | 53 | — | 208 | 42 | 19 ¹ | 13 | reconstructed |
| 08 Parser completeness | `4254e18` | 187 + 1 skipped | — | 210 | 42 | 24 | 16 | reconstructed |
| 09a Skill embeddings | `7058c22` | 236 + 1 skipped | 1 | 220 | 46 | 25 | 20 | reconstructed |
| 09a2 Stage 1 (descriptions) | `00da5d7` | 265 | n/r | n/r | n/r | n/r | n/r | reconstructed |
| 09a2 Stage 2 (bge-small) | `92b54e6` | 289 + 1 skipped | 1 + 1 xfailed | 220 | 46 | 25 | 21 | reconstructed |
| Threshold 0.73 (benchmark v2) | `cee7507` | n/r | n/r ² | n/r | n/r | n/r | n/r | reconstructed |
| 09b Professions + FAISS index | `3483abe` | 340 + 1 skipped | n/r | 229 | n/r | n/r | n/r | reconstructed |
| 09b2 Parts 1–2 (role-skill descriptions) | `e8e57a8` | 388 + 1 skipped | n/r | n/r | n/r | n/r | n/r | reconstructed |
| 09b2 Part 3 (benchmark v3) | `49d18a3` | n/r | n/r | n/r | n/r | n/r | n/r | reconstructed |
| 09b2 Part 4 (frozen configuration) | `cc560fa` | 392 + 1 skipped | 2 + 2 xfailed | n/r | n/r | n/r | n/r | reconstructed |
| 9c Part 1 (import jobs) | `d7a0596` | 410 + 1 skipped | n/r | 229 | 46 | 25 | 21 | recorded |
| 9c Part 2 (uploads) | `47361bd` | 444 + 1 skipped | n/r | n/r | n/r | n/r | n/r | recorded |
| 9c Part 2 follow-up | `9ca7e0d` | 446 + 1 skipped | n/r | n/r | n/r | n/r | n/r | recorded |
| 9c Part 3 (preview) | `95abfad` | 461 + 1 skipped | 2 + 2 xfailed | n/r | n/r | n/r | n/r | recorded |
| 9c Part 4 (publish, snapshots) | `e5e5524` | 482 + 1 skipped | n/r | n/r | n/r | n/r | n/r | recorded |
| 9c Part 4 follow-up (async restore) | `a1060aa` | 484 + 1 skipped | n/r | n/r | n/r | n/r | n/r | recorded |
| 9c Part 5 (direct edits) | `f5cf51e` | 496 + 1 skipped | n/r | n/r | n/r | n/r | n/r | recorded |
| Vector repair after restore | `ce47708` | 498 + 1 skipped | n/r | n/r | n/r | n/r | n/r | recorded |
| 9c Part 6 (Core pass-through) | `7492aa7` | 506 + 1 skipped | n/r | 247 | n/r | n/r | n/r | recorded |
| 9c Part 7 (gateway) | `ed52928` | n/r | n/r | n/r | 62 | n/r | n/r | recorded |
| Gateway info line | `a713844` | n/r | n/r | n/r | 62 | n/r | n/r | recorded |
| Test record | `99f540a` | 506 + 1 skipped | 2 + 2 xfailed | 247 | 62 | 25 | 21 | automatic |
| 9c Part 8 (admin UI) | `30ada9f` | 508 + 1 skipped | 2 + 2 xfailed | 247 | 62 | 31 | 70 | automatic |
| 9c Part 9 (CLI tests, 09c doc) | `547792c` | 517 + 1 skipped | 2 + 2 xfailed | 247 | 62 | 31 | 70 | automatic |
| Housekeeping (gateway test timeouts, LibreOffice note) | `d199a07`, `25a8044` | 517 + 1 skipped | 2 + 2 xfailed | 247 | 62 | 31 | 70 | automatic |
| Module 5: ESCO re-import without ISCO 3521 | `3deea26` | 517 + 1 skipped ¹ | n/r | n/r | n/r | n/r | n/r | recorded |
| Module 5 Part 1 (scoring) | `ed93d73` | 535 + 1 skipped | 2 + 2 xfailed | 247 | 62 | 31 | 70 | automatic |
| Deactivation reason fix | `f0efb58` | 96 (3 files) ² | n/r | n/r | n/r | n/r | n/r | recorded |
| Module 5 Part 2 (API) | `ef001ec` | 541 + 1 skipped | 2 + 2 xfailed | 263 | 67 | 31 | 70 | automatic |
| Module 5 Part 3 (Career Matching page) | `4b59b36` | 541 + 1 skipped | 2 + 2 xfailed | 263 | 67 | 36 | 88 | automatic |
| Module 5 Part 4 (evaluation, doc) | `efd8990` | 541 + 1 skipped | 2 + 2 xfailed | 263 | 67 | 36 | 88 | automatic |
| 12 Part 1 (shared LLM client) | `84f95f5` | 573 + 1 skipped | 2 + 2 xfailed | 263 | 67 | 36 | 88 | automatic |
| 12 Part 2 (CV assist) | Part 2 commit | 584 + 1 skipped | 2 + 2 xfailed | 281 | 76 | 39 | 102 | automatic |
| Module 7 Part 2 (quiz generation, AI only) | `1bd2628` | 707 + 1 skipped | n/r | n/r | n/r | n/r | n/r | recorded |
| Module 7 Part 3 (short-answer grading, AI only) | uncommitted on `1bd2628` | 722 + 1 skipped | 2 + 2 xfailed | 310 | 82 | 46 | 124 | automatic |
| Module 7 rejection-log locations | uncommitted on `1bd2628` | 724 + 1 skipped | 2 + 2 xfailed | 310 | 82 | 46 | 124 | automatic |
| Module 7 schema-error paths, live bank reuse | uncommitted on `2f13741` | 725 + 1 skipped | 2 + 2 xfailed | 310 | 82 | 46 | 124 | automatic |
| Module 7 Part 4a (Core skill verification API, gateway route) | uncommitted on `b8313fa` | 727 + 1 skipped | 2 + 2 xfailed | 331 | 89 | 46 | 124 | automatic |
| Module 7: warm-up removed, no career limit, practise / take-quiz rule | uncommitted on `2fe5699` | 747 + 1 skipped | 2 + 2 xfailed | 356 | 89 | 51 | 170 | automatic |
| Module 7 role speed (calls of 5, warm-up) and selected careers | uncommitted on `2fe5699` | 748 + 1 skipped | 2 + 2 xfailed | 355 | 89 | 50 | 170 | automatic |
| Module 7 Part 5b (Role Assessment UI, verified badges, links) | uncommitted on `2fe5699` | 743 + 1 skipped | 2 + 2 xfailed | 351 | 89 | 50 | 166 | automatic |
| Navigation: side drawer instead of the top navbar | uncommitted on `127a0d4` | 743 + 1 skipped | 2 + 2 xfailed | 351 | 89 | 50 | 152 | automatic |
| Module 7 fix: quiz generation on narrow skills (no cache, avoid per sub-topic, fallbacks) | uncommitted on `fa96423` | 743 + 1 skipped | 2 + 2 xfailed | 351 | 89 | 50 | 142 | automatic |
| Module 7 Part 5a (Skill Verification UI: My Skills, quiz, results) | uncommitted on `96092d1` | 734 + 1 skipped | 2 + 2 xfailed | 351 | 89 | 50 | 142 | automatic |
| Module 7 Part 4b follow-up (unfilled slots, per-mode answer limit, live role check) | uncommitted on `ee4f21b` | 734 + 1 skipped | 2 + 2 xfailed | 351 | 89 | 46 | 125 | automatic |
| Module 7 Part 4b (role assessment, AI + Core) | uncommitted on `c89fa0e` | 734 + 1 skipped | 2 + 2 xfailed | 348 | 89 | 46 | 125 | automatic |
| Module 7 grading recovery (lease), deletion of learning paths with the account | uncommitted on `bc13de0` | 727 + 1 skipped | 2 + 2 xfailed | 339 | 89 | 46 | 125 | automatic |
| One AI consent for all features (version 2026-12-03) | uncommitted on `b8313fa` | 727 + 1 skipped | 2 + 2 xfailed | 334 | 89 | 46 | 125 | automatic |
| Module 7 bare-list wrap (quiz_generate), prompt v2 | uncommitted on `f2e3670` | 727 + 1 skipped | n/r | n/r | n/r | n/r | n/r | recorded |

¹ From the "Before" column of the 08 change note. ² The 09a2 note records React ↔ Python and Redux ↔ Redis as
strict xfails in the slow test but gives no run count for this commit.

## Known expected failures

| Test | Status | Why |
|---|---|---|
| `tests/test_embeddings.py` slow test, **Redux ↔ Redis** | strict `xfail` (cosine 0.744 > 0.73) | A known false positive of `BAAI/bge-small-en-v1.5` on the calibrated seed descriptions (benchmark v1). Fixing it would mean editing the 283 seed descriptions the threshold was calibrated on, which is not allowed. Strict: if a change ever pushes it below 0.73 the test reports XPASS and the note must be updated. |
| `tests/test_embeddings.py` slow test, **React ↔ Python** | strict `xfail` (cosine 0.776 > 0.73) | Found by benchmark v2 (hard negatives). Two very common developer skills whose descriptions share vocabulary. In matching it is filtered by the mutual-nearest-neighbour rule (09b live check: `mutual_nn: false`). |
| `tests/test_file_checks.py` real-LibreOffice test | skipped | LibreOffice is not installed on the development machine, so the real `.doc` conversion cannot run (08). `.doc` support is kept unchanged by decision (no removal is planned), so this skip is expected on any machine without LibreOffice. |

---

## Baseline — before Problem 1 (reconstructed)

**Commits:** `1102853` (2026-05-07) … `0b48ec1` (2026-10-12): first two modules, renaming and Module 3, fixes, the
Admin module, untracking `.env` files, Module 4 (CV generator).

**Automated tests:** none. The change note for Problem 1 introduces the Jest + supertest suites (Core, Gateway) and
"a new PyTest suite" (AI), so no automated suite existed before it.

**Manual checks:** not recorded.

## 01 — Service separation and server-owned CV status (reconstructed)

**Date / commit:** 2026-10-12 · `344889d` · note: `docs/changes/01-service-separation.md`

**Automated tests:** suite counts not recorded. New suites and groups:
- CoreServices Jest (new): `requireInternalKey` (401 / 403 incl. a length mismatch / next); `PUT /internal/users/:id/cv-status` (key checks, invalid status → 400 with the DB unchanged, valid → 200, unknown user → 404); `PATCH /api/auth/cv-status` → 404; profile updates ignore `cvStatus`; a user JWT cannot use `/internal`.
- API Gateway Jest (new, `tests/internal.test.js`): `/internal/*` → 404 and never proxied; `/api/*` still proxied.
- AIServices pytest (new): `notify_cv_status` retries with backoff (key never logged), ordered non-blocking pushes; parse flow processing → parsed / failed (corrupted PDF, extraction error); `/api/cv/latest`; internal route auth.

**Manual checks:** not recorded.

**Problems found by testing:** not recorded.

## 02 — Auth hardening (reconstructed)

**Date / commit:** 2026-10-12 · `1254517` · note: `docs/changes/02-auth-hardening.md`

**Automated tests:** Core **65** passed; Gateway **6** passed; AI and frontend not recorded.
- `passwordPolicy.test.js` — invalid/valid passwords, length bounds, frontend copy gives the same verdicts.
- `authHardening.test.js` — registration (weak → 400, duplicate → 409 incl. letter case and simultaneous), lockout (5th wrong → 423, parallel attempts can't bypass, expiry), reset clears the lock, profile email conflict → 409, change password.
- `adminUnlock.test.js` — lock state in list/detail, admin-only unlock with an AdminLog entry, create-admin policy.
- `forwarding.test.js` (Gateway) — `X-Forwarded-For` forwarded; `trust proxy` defaults to loopback.

**Manual checks:** a browser run (Edge): register checklist and 409 under the email field; change password (wrong current password inline, then success); lockout 423 banner; admin Locked badge and Unlock. Result: described as covered; no pass count recorded.

## 03 — Live auth checks (reconstructed)

**Date / commit:** 2026-10-12 · `c54171d` · note: `docs/changes/03-live-auth-checks.md`

**Automated tests:** Core **80**, AI **27**, Gateway **7**, frontend `node --test` **9** — all passed.
- `liveAuth.test.js` — token codes; suspended user → 403 on normal and admin routes; demoted admin → 403 despite the token's role; forged role claim → 403; deleted user → 401 `USER_NOT_FOUND`; password change/reset revoke old tokens (`TOKEN_REVOKED`); admin self-guards; AdminLog for suspend / reactivate / role change.
- `internalRoutes.test.js` — the internal auth-state endpoint (no key → 401, wrong key → 403, payload, unknown id → 404).
- `test_live_auth.py` — AI's verification through Core: inactive/unknown/revoked users, Core down with and without a cached state (grace period), cache TTL.
- Gateway — the internal auth-state path → 404, not proxied.
- Frontend — session error codes fire once; non-session errors don't log out; 503 `AUTH_UNAVAILABLE` notice.

**Manual checks:** not recorded.

## 04 — Gateway hardening (reconstructed)

**Date / commit:** 2026-10-12 · `a432975` · note: `docs/changes/04-gateway-hardening.md`

**Automated tests:** Gateway **35** (28 new), Core **83** (3 new), AI **30** (3 new), frontend `node --test` **14** (5 new).
- `rateLimit.test.js` — login / register / password-reset / CV-upload limits with `Retry-After` and `RateLimit` headers; other IPs and routes unaffected; `/health` and OPTIONS never limited.
- `rateLimitConfig.test.js` — `RATE_LIMIT_ENABLED=false`, configurable limits, invalid env falls back to defaults.
- `limitsAndTimeouts.test.js` — 7 MB upload → 413, 2 MB profile body → 413, 4 MB upload streamed intact, absurd declared size → 413 with `Connection: close`, hanging target → 504, target down → 502.
- `requestIdHeaders.test.js` / Core `requestId.test.js` / AI `test_request_id.py` — request IDs generated, preserved and echoed; helmet headers; `X-Powered-By` stripped; CORS.
- Frontend — 429 / 413 / 502 / 504 messages without logging out.

**Manual checks:** a live run across the three services and the browser: **20 of 20 checks passed, plus 3 for "AI down"** (request IDs in every log, helmet headers, CV upload unaffected, 7 MB → 413, lockout then 429 on the 11th attempt, the browser only calls the gateway, the 429 message shown once, AI stopped → "Service temporarily unavailable" while signed in).

## 05 — Central error logging, security events and alerts (reconstructed)

**Date / commit:** 2026-10-12 · `a14b4da` · note: `docs/changes/05-error-logging.md`

**Automated tests:** Core **115** (32 new), AI **44** (14 new), Gateway **42** (7 new), frontend **14** `node --test` + **6** Vitest (Vitest introduced).
- Core: masking (nested keys, JWT / Bearer / URL credentials, truncation, cycles); unhandled errors → clean 500 with requestId and a stored, masked entry; DB connection errors → critical; `/internal/logs` auth and validation; alerts (one email per critical error to active admins, throttling, `ALERTS_ENABLED=false`); the admin log API (merge, filters, partial results when AI is down, acknowledge → AdminLog).
- AI: masking; clean 500 with a stored entry in `ai_db_test`; DB errors → critical + alert; corrupted CV → warning; TTL index; internal log endpoints.
- Gateway: 502 / 504 reported to Core's log; unhandled errors → JSON 500; batching; spike detection.
- Frontend (`AdminLogsPage.spec.jsx`): entries from all services, filters, ISO dates, stack drawer, acknowledge, partial notice, security tab.

**Manual checks:** a live run across the three services and the browser (alerts off): **20 of 20 checks passed** (Core handler error stored with a reference, corrupted CV as an `ai_db` warning, a security event, exactly one rate-limit spike, dashboard card, merged list, filters, stack drawer and acknowledge, security tab, AI stopped → gateway 502 stored and partial notices).

## 06 — Server-side validation of profiles, CV generator and CV verification (reconstructed)

**Date / commit:** 2026-10-12 · `e830220` · note: `docs/changes/06-profile-validation.md`

**Automated tests:** Core **208** (from 115), AI **53** (from 44), Gateway **42** (unchanged), frontend Vitest **13** (from 6); frontend `node --test` **19** (from the "Before" column of the 08 note).
- `profileValidation.test.js` (54) — every FR5.1–FR5.8 rule with exact field paths, wrong types → 400 (the CastError regression), partial saves, email immutability, import-shaped payloads, existing invalid data still loads.
- `generatedCvValidation.test.js` (16) — CV generator settings, sizes, entries, `PROFILE_INCOMPLETE`.
- `profileLimits.parity.test.js` (23) and AI `test_profile_limits.py` — the shared `profileLimits.json` is identical in Core, AI and the frontend.
- AI `test_verify_validation.py` — the 422 shape, limits, values not echoed.
- Frontend — a server error on a nested field shows under that field; client checks; `PROFILE_INCOMPLETE` links.

**Changed tests:** `authHardening.test.js` used one-letter names that FR5.1 now rejects; they use two-letter names.

**Manual checks:** live check through the gateway on alternate ports (Core :3100, AI :8100, Gateway :8180): **13 of 13 passed** (name rules, the former 500 now a 400, exact error paths, date normalisation, skill de-duplication, summary-only save, email key rejected, GitHub username rule, `PROFILE_INCOMPLETE`, the AI verify 422 shape). Test users and data removed afterwards.

## 08 — CV parser completeness (reconstructed)

**Date / commit:** 2026-10-12 · `4254e18` · note: `docs/changes/08-parser-completeness.md`

**Automated tests:** AI **187 passed + 1 skipped** (from 53), Core **210**, Gateway **42**, frontend `node --test` **24**, Vitest **16**.
- `test_file_checks.py` (21) — file signatures (renamed PNG/DOCX/PDF), encrypted files, size, `NO_TEXT_FOUND`, `DOC_UNSUPPORTED` without LibreOffice, mocked conversion, temp cleanup; the real-LibreOffice test is **skipped (not installed)**.
- `test_date_parser.py` (42) — table-driven over every supported date format and invalid input.
- `test_extraction.py` (43) — experience/education dates, headers, needsReview, certifications, project heuristics.
- `test_parsed_normaliser.py` (28) — property-style: every verify error is a field the entry flags.
- `test_parse_integration.py` (2) — PDF and DOCX upload → parse → verify only on flagged fields → verified.
- Core `cvSourceParsed.test.js`; frontend `cvImport.test.js`, `ParsedSummary.spec.jsx`.

**Changed tests:** junk-byte "PDFs" now hit `INVALID_FILE_TYPE`; placeholder `%PDF` → `%PDF-1.4`; the fake extractor gained `extract_certifications`; one verify test sends dates.

**Manual checks:** live check through the gateway (Core :3100, AI :8100, Gateway :8180): **15 of 15 passed** — PNG named `.pdf`, encrypted PDF, `.doc` without LibreOffice, image-only PDF, a full PDF upload → parse → the frontend's import mapping → profile save, verify, the DOCX path. Test data removed afterwards.

## 09a — Skill embeddings (reconstructed)

**Date / commit:** 2026-10-13 · `7058c22` · note: `docs/changes/09a-skill-embeddings.md`

**Automated tests:** AI **236 passed, 1 skipped, 1 deselected (slow)**; AI slow **1 passed**; Core **220**; Gateway **46**; frontend `node --test` **25**, Vitest **20**.
- `test_embeddings.py` (49) — normalisation and aliases, the embedder (384-dim, unit length, deterministic; the real model can't load in unit tests), the vector cache, parse-time embeddings, user skill profiles (no weights, no profile vector), API, the re-embed script.
- Slow test — real model: cos(React, Next.js) > cos(React, Accounting).
- Core `skillEmbeddingSync.test.js` — merged skills pushed in order with the internal key; retries; saves never wait.
- Gateway — `/api/embeddings/*` proxied to AI; internal paths blocked.
- Frontend — `EMBEDDINGS_PENDING` / `MODEL_LOADING` never log out; the skill map card.

**Manual checks:** live check (UI :5175 → gateway :8180 → Core :3100 / AI :8100, real model): **15 of 16 passed**. The one failure was in the check script itself (Recharts splits a two-word label into two `<tspan>` elements); the label displays correctly. Evidence: save 200 in 53 ms, profile embedded 156 ms after the save, 6 unit-length 384-dim vectors, `/me/map` 31 ms, parse-time embedding about 100 ms after the response. Test data removed afterwards.

## 09a2 — Embedding model selection: curated descriptions and bge-small (reconstructed)

**Date / commits:** 2026-10-14 · `00da5d7` (Stage 1, 985 curated descriptions) · `92b54e6` (Stage 2, model switch) · note: `docs/changes/09a2-embedding-model-selection.md`

**Automated tests:** after Stage 1, AI **265**; after Stage 2, AI **289 passed, 1 skipped, 2 slow deselected**; AI slow **1 passed + 1 xfailed** (Redux ↔ Redis); Core **220**; Gateway **46**; frontend **25** / **21**.
- `test_embeddings_descriptions.py` (24) — description text, provider chain, an invalid curated file fails fast, cache identity by embedded text, re-embedding on a changed description, model/mode separation, the unknown-skills endpoint, 384 and 768 dimensions, the threshold guard, the re-embed migration.
- `test_skill_descriptions.py` — the curated file passes `check_skill_descriptions.py`; the 283 seed entries are unchanged; the file is never the CV parser's vocabulary; "linear regression" / "sanity testing" do not produce "Linear" / "Sanity".
- `test_skill_aliases.py` — every previous canonical name is an alias of the new one.

**Evaluation:** benchmark v1 (`docs/evaluation/embedding-benchmark-2026-10-13/`) — see TEST_CATALOG.

**Manual checks:** text-format check reproduces the benchmark's similarities within **0.0003** on average; model load **1.0–1.2 s** (cached), RAM **568 MB** with the model loaded, **21 ms per described skill**; re-embed run: 7 keys, dry run wrote nothing, real run embedded 7 and updated 1 profile in 0.37 s. Live check (UI :5175 → gateway :8180 → Core :3100 / AI :8100): **13 of 13 passed** (status card "bge-small-en-v1.5", "6 of 7 skills described", unknown-skills endpoint, closest pairs React ↔ Next.js 0.89). Test data removed afterwards.

## Threshold 0.72 → 0.73 after benchmark v2 (reconstructed)

**Date / commit:** 2026-10-14 · `cee7507` · note: 09a2 "Revision (v2)"

**Automated tests:** suite counts not recorded. The threshold assertions in `test_embeddings_descriptions.py` and the slow tests in `test_embeddings.py` were updated; React ↔ Python (0.776) became a second strict xfail.

**Evaluation:** benchmark v2 (`docs/evaluation/embedding-benchmark-2026-10-14/`, 337 pairs incl. 92 hard negatives) — see TEST_CATALOG.

**Manual checks:** the slow real-model test asserts cos(React, Next.js) 0.889 > 0.73 > cos(React, Accounting) 0.646 and cos(Celery, Cooking) 0.580 < 0.73.

## 09b — Profession database (O*NET + ESCO) and the FAISS role-skill index (reconstructed)

**Date / commit:** 2026-10-14 · `3483abe` · note: `docs/changes/09b-professions-and-index.md`

**Automated tests:** AI **340 passed, 1 skipped** (+51 in `test_professions.py`); Core **229** (+9 in `adminProfessions.test.js`); others not recorded.
- `test_professions.py` — dataset file and column validation (BOM, multi-line labels, `_en` and plain names), label cleaning, O*NET and ESCO selection rules, preview writes nothing, publish, deactivation of missing professions, admin overrides survive re-imports, index states / persistence / state-hash rebuild, `search_related` with controlled geometry and `mutual_nn`, CRUD routes.
- `adminProfessions.test.js` — the Core pass-through: admin-only, field mapping, AdminLog, error mapping, AI down → 503.

**Manual checks (real datasets, real model, local MongoDB):**
- Dry runs: O*NET 30 occupations (15-1299.00 excluded), 874 role skills / 171 distinct; ESCO 113 occupations, 6,762 relations, 1,313 distinct skill names, **13,939** ESCO skills (21 duplicate rows collapsed).
- Real imports: O*NET 15 s, ESCO 27 s; index **1,441** distinct role skills, build 0.41 s; files 2.2 MB + 1.3 MB; ~6 MB memory; full re-embed ~7 s.
- Services on alternate ports: index loaded from disk while the model loaded; admin pass-through create / 409 / soft delete; `/internal` → 404 through the gateway.
- Sample user React, Python, Docker, Figma: React → Python 0.776 with `mutual_nn: false` (the known false positive filtered).
- Test data removed; imported data kept.

## 09b2 Parts 1–2 — Role-skill description coverage (reconstructed)

**Date / commit:** 2026-10-15 · `e8e57a8` · note: `docs/changes/09b2-role-skill-descriptions.md`

**Automated tests:** AI **388 passed, 1 skipped** (5 of 5 full runs); professions + role-skill tests **20 of 20** loop runs (99 tests each).
- `test_role_skill_descriptions.py` — 22 alias cases, 7 "ambiguous word is not an alias" cases, ESCO and O*NET label maps, map targets described, the frozen-description exception.
- `test_index_renormalises_stale_stored_keys`.
- **Changed expectations:** description count bound ≤ 1,000 → ≤ 1,200; cleaning case "Epic Systems" → Epic EHR.

**Manual checks:** coverage measured before and after (`AIServices/eval/role_skill_coverage.py`): distinct described 12.0 % → 20.2 %, occurrences 25.9 % → 38.2 %, O*NET 80.0 % → 99.4 %, ESCO essential 4.7 % → 5.1 %. Real re-import: 23 O*NET and 66 ESCO professions updated, none added or removed; index 1,428 skills.

**Problems found by testing:**
- **Index build crashed on stale stored keys** (`KeyError: 'sas language'`) during the real re-import after an alias change → the build re-normalises stored names (fixed in `e8e57a8`).
- **Intermittent test failure** in `test_mutual_nearest_neighbour_flag` (1 in 9 runs): the stub embedder seeded unknown skills with Python's per-process `hash()` → SHA-256 seeding and orthogonal dimensions (fixed in `e8e57a8`; 20/20 and 5/5 runs after).

## 09b2 Part 3 — Benchmark v3: embedding ESCO phrase and knowledge skills (reconstructed)

**Date / commit:** 2026-10-15 · `49d18a3`

**Automated tests:** suite counts not recorded (the commit adds evaluation code and data only).

**Evaluation:** 153 hand-labelled pairs, 70 / 30 dev / held-out split; label-only ESCO text wins; guardrail not met — see TEST_CATALOG.

## 09b2 Part 4 — Frozen embedding configuration (reconstructed)

**Date / commit:** 2026-10-15 · `cc560fa`

**Automated tests:** AI **392 passed, 1 skipped**; AI slow **2 passed + 2 xfailed**.
- Threshold by kind with guards (other model, name text, ESCO description text), unknown kind → error; `search_related` reports the kind with one threshold; `test_background_credit_rate.py` (slow).

**Manual checks:**
- **0.61 mixed threshold rejected on real data:** share of undescribed role skills credited at 0.61 — web profile 60.4 %, chef profile 60.8 % (98 % of "artificial intelligence engineer"); at 0.73 — 6.0 % vs 2.8 %.
- **Background credit check:** chef 3.0 % vs web 12.2 % (ratio 0.25) → pass.
- Sample users with the real model and index: React → Python 0.776, described, not mutual → no credit.

**Problems found by testing:** the 0.61 mixed threshold (accepted on the held-out benchmark set) credited an unrelated profile as much as a related one — the benchmark negatives were not representative of real ESCO phrases. Rejected before commit.

## Housekeeping (git history only)

**Commit:** `4c69996` — removed a one-time `_gen_doc.py`, updated the 09b change notes. No tests recorded.

## 9c Part 1 — Taxonomy import jobs, lock, heartbeat (recorded)

**Date / commit:** 2026-10-15 · `d7a0596`

**Automated tests:** AI **410 passed, 1 skipped**; Core **229**; Gateway **46**; frontend **25** + **21**.
- `test_taxonomy_jobs.py` (18) — job lifecycle, illegal transitions refused, concurrent transitions (exactly one wins), background failure recorded without file contents, recovery after restart, the lock (exclusive, concurrent acquire, heartbeat renewal past the TTL, a dead holder's lock expires and can no longer renew or release a newer lock), service heartbeat, routes.

**Manual checks:** none.

## 9c Part 2 — Uploads, staging, ZIP safety, validation (recorded)

**Date / commits:** 2026-10-15 · `47361bd` · follow-up `9ca7e0d`

**Automated tests:** after `47361bd`: AI **444 passed, 1 skipped**; other suites not recorded. After `9ca7e0d`: AI **446**.
- `test_taxonomy_uploads.py` — accepted ZIPs (extra files skipped, a top-level folder), individual CSVs, version labels; validation failures stored in the job (missing files named exactly, wrong columns, not UTF-8, empty files); rejected uploads (zip-slip variants, symlinks, zip bomb, too many entries, duplicates, size limit while copying, not a ZIP); cancel; cleanup (finished, expired, orphan directories; running jobs untouched); routes.

**Manual checks:**
- Real ESCO v1.2.1 ZIP: 9.58 MB compressed, 49.39 MB uncompressed, 19 entries; uploaded 202 in 0.52 s, validated, 15 extra files ignored; rows 3,043 / 13,960 / 126,051 / 1,284 (identical to 09b).
- Follow-up, `AIServices/data/raw/` CSVs as individual parts: O*NET 1,016 / 54,269 / 31,821 rows and ESCO 3,043 / 13,960 / 126,051 / 1,284 rows, validated; ESCO without `skills_en.csv` → "Missing required file(s): skills_en.csv. ESCO needs …". Test jobs deleted.

## 9c Part 3 — Preview (FR12.5) (recorded)

**Date / commit:** 2026-10-15 · `95abfad`

**Automated tests:** AI **461 passed, 1 skipped**; AI slow **2 + 2 xfailed**; other suites not recorded.
- `test_taxonomy_preview.py` (15) — preview leaves live data untouched, staging collections carry the live indexes, diff sections (added / removed / changed / kept override / links / undescribed / categories), pagination, real checks on staged data, background warning and unavailable check, failed preview cleans up, cancel drops staged data, orphan cleanup, **UI path and CLI path give identical staged data and diff**, routes.

**Manual checks:** CLI dry runs of O*NET and ESCO on real data through the job pipeline: empty diff in every section, coverage identical (1,428 skills, 20.2 %), background check on the staged data chef 3.0 % / web 12.2 % (pass); the live index files and the newest live profession unchanged. Test jobs deleted.

**Problems found by testing:** the background check divided by zero when every role skill is described (empty sweep) → guarded; its `SystemExit` would have stopped the service from a background task → `CheckUnavailable`.

## 9c Part 4 — Publish, snapshots, restore, crash recovery (recorded)

**Date / commits:** 2026-10-15 · `e5e5524` · follow-up `a1060aa` (restore returns 202 and is polled)

**Automated tests:** after `e5e5524`: AI **482 passed, 1 skipped**; after `a1060aa`: AI **484**; other suites not recorded.
- `test_taxonomy_publish.py` — atomic swap of the staged data, identical index lists before and after, acknowledgement rule, live data changed since the preview, concurrent publish refused, rollback after a failure part-way, a rollback that cannot complete ends `failed`, **crash between the two renames recovered at startup**, recovery waits for a live lock, restore (and undoing a restore), data files restored, damaged snapshot refused, retention pools, CLI publish and its refusal, UI and CLI publishes give identical live data, routes; after `a1060aa` also polling, a restore failing part-way and a crashed restore.

**Manual checks:**
- Crash check on `ai_db_test` only: the half-swapped state (5 professions incl. 2 ESCO, 0 ESCO skills) was restored exactly at startup; job `rolled_back`; state hash OK.
- Real data, after an independent `mongodump` backup: O*NET publish from `data/raw/onet` (empty diff) and restore of the pre-publish snapshot through the running service; before / after publish / after restore identical in **all 12 measures** (counts, content hashes of every document, fingerprint, index state hash, FAISS file SHA-256, the five data files' SHA-256, coverage, background rates); profession search 200 with 21 matches. Test jobs and snapshots deleted.

**Problems found by testing:** the "live data changed" check ran before the lock was taken (found by the concurrent-publish test) → checked under the lock, fixed before commit.

## 9c Part 5 — Direct edits: profession overrides and skill taxonomy (recorded)

**Date / commits:** 2026-10-15 · `f5cf51e` · fix `ce47708`

**Automated tests:** after `f5cf51e`: AI **496 passed, 1 skipped**; after `ce47708`: AI **498**; other suites not recorded.
- `test_taxonomy_edits.py` — overrides survive re-imports and reset to the dataset value, deactivate / reactivate, refused edits leave no snapshot, **a description edit re-embeds only that skill**, **seed descriptions are read-only (409)**, alias edit and collision, create with validation, files keep their format, restoring the edit snapshot undoes edits, edits need the lock, a failed edit is undone; after `ce47708` the vector repair (with and without the model).
- **Session guard** in `tests/conftest.py`: the run fails if any real `app/data/*.json` file changed (tests use temporary copies).
- **Changed expectation:** the 09b test refusing title edits on imported professions now expects them to work as overrides.

**Manual checks** (real data, through the running service, after a fresh `mongodump` backup): a title override and its reset; a non-seed description edit (re-embedded only that skill); an alias edit; a seed edit → **409 `SEED_READ_ONLY`**; restore of the first edit snapshot. After the restore, the five data files' SHA-256, the index state hash and the FAISS file were identical to before, and `git status` showed no change under `app/data/`. Test snapshots deleted.

**Problems found by testing:** after restoring the old description, the skill had no vector for its restored text (the vector cache is not part of a snapshot) → `repair_vectors()` after every restore (`ce47708`); on the real data the re-embedded vector was bit-identical to the original (max difference 0.0). Also: the description checker took 2.4 s per call → substring pre-filter, 0.3 s, identical results.

## 9c Part 6 — Core pass-through, streamed uploads, audit (recorded)

**Date / commit:** 2026-10-15 · `7492aa7`

**Automated tests:** AI **506 passed, 1 skipped**; Core **247**; other suites not recorded.
- Core `adminTaxonomy.test.js` (18) — non-admin uploads refused before anything reaches AI, every route admin-only, uploads streamed with the verified admin id and only the allowed headers (no Authorization, no cookies), identity fields stripped, AI status/code passed through unchanged (7 cases), AI unreachable → 503, AdminLog for each action incl. refused ones, a failed log write keeps the response, a client abort stops the AI request with no job.
- AI — a spoofed `created_by` form field and body `actor` are ignored; missing or reserved admin ids refused before the body is read; a client disconnect leaves no job; `/sources`.

**Manual checks** (through the running Core → AI, temporary users): non-admin upload of the ESCO CSVs → **403 in 18 ms** with 384 KB of 42 MB sent, no job; admin upload with a spoofed form field and header → validated, `created_by` = the JWT admin; cancel; AdminLog shows `TAXONOMY_UPLOAD` (202) and `TAXONOMY_CANCEL` (200). Test job and temporary users deleted. Refused non-admin attempts record nothing beyond the request log, as for every other admin route.

## 9c Part 7 — Gateway: streamed upload, size limit, timeout, rate limit (recorded)

**Date / commits:** 2026-10-15 · `ed52928` · `a713844` (info line)

**Automated tests:** Gateway **62** (both commits); other suites not recorded.
- `taxonomyRoutes.test.js` (16) — default limits, upload streamed byte for byte, Content-Length over the limit → 413 with nothing forwarded, **every other admin route keeps 1 MB** (2 MB JSON → 413), chunked uploads counted and stopped at the limit, `Expect: 100-continue` → 413 before the body, upload timeout vs normal timeout, publish/restore rate limit (per user with a valid token, otherwise IP; forged / expired / `alg=none` tokens), `/internal/*` blocked.

**Manual checks** (gateway with the new code on :8180 → Core :3000 → AI :8000): ESCO CSVs 41 MB streamed in 1.2 s, validated, cancelled; 101 MB dummy → **413 in 7.5 ms with 0 body bytes sent** (curl's `Expect: 100-continue`) and **413 in 79 ms after 16.5 MB** without `Expect`, none of it forwarded; non-admin → 403. Test job and temporary users deleted.

**Problems found by testing:** an early 413 reached a still-sending client as a connection reset (Node closes a `Connection: close` request's socket as soon as the response is written) → the body is discarded up to 2 s / 16 MB and then answered (fixed before commit).

## Test record (recorded)

**Date:** 2026-10-15 · adds `scripts/run_all_tests.{py,ps1,sh}`, this log, `TEST_CATALOG.md`, `test-runs.md` and the
`CLAUDE.md` rule. The first automatic run is in [test-runs.md](test-runs.md).

## 9c Part 8 — Admin UI: Professions & Skills (recorded)

**Date:** 2026-10-16 · commit: see `git log` ("9c Part 8") · run: [test-runs.md](test-runs.md) entry of 2026-10-16 (Part 8 working tree)

**Automated tests** (run 2026-10-16 00:27, Part 8 working tree on `dd2fce2`, all PASS): AI **508 passed, 1 skipped**; AI slow **2 passed + 2 xfailed**; Core **247**; Gateway **62**; frontend `node --test` **31** (+6), Vitest **70** (+49). The interim run at 00:22 in test-runs.md predates the last polling fixes.
- FE `pages/admin/AdminTaxonomyPage.spec.jsx` (3) — five tabs; lock banner names the operation and the admin; lock polled every 2 s only while held.
- FE `pages/admin/taxonomy/DataSourcesTab.spec.jsx` (7) — counts and versions, O*NET / ESCO hints, attribution, upload progress and hand-over, 100 MB client check, 413 / 422 / 504 messages, disabled under the lock.
- FE `pages/admin/taxonomy/PreviewPublishTab.spec.jsx` (16) — loading / empty / error / failed / running / success, 409 messages, **publish button rules** (amber warning with chef and web rates, "I understand" required, never under the lock), polling only while running (incl. a just-uploaded job), paused while the tab is hidden.
- FE `pages/admin/taxonomy/HistoryTab.spec.jsx` (8) — snapshots, **restore dialog lists exactly what is undone and needs RESTORE typed**, 429 in the dialog, running restore polled until finished.
- FE `pages/admin/taxonomy/ProfessionsTab.spec.jsx` (8) — override markers, changed fields only, reset to dataset value, manual professions, 409 busy, disabled under the lock.
- FE `pages/admin/taxonomy/SkillTaxonomyTab.spec.jsx` (7) — seed read-only, Check, save reports re-embedding, 422 reasons, create, disabled under the lock.
- FE `pages/admin/taxonomy/taxonomyRules.test.js` (6, `node --test`) — publish rules, background warning, running states, lock label, error messages for 403 / 409 / 413 / 422 / 429 / 503 / 504, upload file checks.
- AI `test_taxonomy_jobs.py::test_lock_shows_who_holds_it`; `test_taxonomy_edits.py::test_restore_dialog_lists_every_edit_it_undoes`; extra assertions in `::test_edit_routes` (profession categories) and `test_taxonomy_publish.py` (publisher in the restore detail).

**Backend changes made for the UI:** the lock records its `actor`; edit snapshots record a `note` naming the edit; the restore detail names the publisher; the profession list returns the categories.

**Problems found by testing (fixed before commit):**
- **Restore dialog missed an edit:** `undone_by_restore` listed only edits whose snapshot was strictly newer than the restored one, but an edit snapshot is taken just before its own edit, so restoring it undoes that edit too (same for a pre-restore snapshot) → `$gte`; found by `test_restore_dialog_lists_every_edit_it_undoes`.
- **Field lost its label:** the "reset to dataset value" button sat inside the field's `<label>`; a button is labelable, so the label named the button and the input had no accessible name → label linked by `htmlFor`, tag outside it; found by `ProfessionsTab.spec.jsx`.
- **Just-uploaded job not polled:** an upload returns the job as `uploaded` and validation starts a moment later, but `uploaded` was not a polled state, so the page stayed on "Uploaded" → added; found while tracing the upload flow, test added.

**Manual check:** browser walkthrough on the running app (UI :5174 → gateway :8080 → Core :3000 → AI :8000, real data) by a project team member on 2026-10-16: **16 of 16 steps passed** (checklist below). Independent backup taken first: `~/.muqayyim/taxonomy/manual-backup-2026-10-16-part8` (mongodump of ai_db, 13 collections, plus the data and index files with SHA-256).

Walkthrough checklist (all 16 passed):
1. Restart the AI service on :8000 (the UI uses the new lock / snapshot / category fields; Core, gateway and the Vite dev server need no restart). Sign in as admin.
2. Sidebar → Professions & Skills (no longer "Soon"). Data sources: O*NET and ESCO cards show versions, profession counts, ESCO skills and last update; both attribution lines are shown.
3. Switch Source between O*NET and ESCO: the hint lists exactly the needed files, the version field changes.
4. Choose a file over 100 MB: the size message appears and Upload is disabled.
5. Upload a text file renamed `fake.zip` as ESCO: a "Not accepted" box with the reason (422); no job appears.
6. Upload the three O*NET CSVs from `AIServices/data/raw/onet` (O*NET 31.0): progress bar, then the Preview & publish tab opens; the status moves Uploaded → Validating → Validated by itself; rows 1,016 / 54,269 / 31,821.
7. DevTools → Network: job requests every 2 s while it runs, none once it is Validated; switching to another browser tab during a run pauses them.
8. Run preview: "Building preview" with progress, then Ready to publish; every diff section 0, coverage live = new, background check passed (chef 3.0 % · web 12.2 %), no amber box. **Do not publish.**
9. Open the same job in a second browser tab, then Cancel job in the first: Cancelled. In the second tab click Cancel job: a 409 "Not possible now" message.
10. Professions: search "software developers", edit the title (add " (test)"), Save: toast, "Admin override" tag, row shows "override: title".
11. Click "reset to dataset value": the title returns, the tag disappears.
12. Skill taxonomy: open React (lock icon): description read-only with the seed note; aliases editable.
13. Open Tomcat (no lock icon): change the description, Check (passes), Save: "Saved — re-embedded Tomcat".
14. History: three "Before edit" snapshots with notes (title edit, reset, Tomcat description). Restore… on the newest: the dialog lists exactly one edit (skill "Tomcat": description — by your admin user id); Restore stays disabled until RESTORE is typed.
15. Confirm: "Restoring" banner and the lock banner ("Restoring a snapshot — by …"); while it runs, Save on the Professions tab is disabled (a second tab gets "Taxonomy busy" if you are quick). When it finishes: toast, Tomcat's description is the original again.
16. Optional: sign in as a job seeker and open `/admin/professions` → redirected away.

**Clean-up and evidence after the walkthrough:** the 4 snapshots it created (3 before-edit, 1 pre-restore) were deleted with their files, as were the cancelled O*NET job and the restore record; ai_db then held no snapshots, import jobs or restores. Compared with the backup taken before the walkthrough: the SHA-256 of all five data files (`skill_descriptions.json`, `skill_aliases.json`, `skill_categories.json`, `onet_name_map.json`, `esco_name_map.json`) match; the index state hash (`efaee56a0f04…`) matches both the backup's index metadata and the hash recomputed from the live professions; the FAISS file matches; `Software Developers` has its dataset title and no override; `git status` shows no change under `app/data/`. The manual backups are kept.

## 9c Part 9 — Test-gap review, CLI tests and the 09c change note (recorded)

**Date:** 2026-10-16 · commit: see `git log` ("9c Part 9") · note: `docs/changes/09c-admin-taxonomy.md`

**Test-gap review.** Every 9c requirement and approved decision was checked against the tests (the matrix is in
TEST_CATALOG, Module 10 rows, and in the 09c note). Two gaps were found and closed:
- **The command-line importers' script layer was untested** (`scripts/_profession_cli.py`): the service functions under
  it were tested, but not the flags, exit codes, messages or what a dry run leaves behind.
- **The periodic loops were untested** (`run_recovery` every 60 s, `run_cleanup` hourly): recovery and clean-up were tested
  as single calls, but not that the loops keep running after a failed round — the recovery loop is what rescues a crashed
  CLI publish while the service keeps running.

Not added, with the reason: an automated end-to-end test across gateway → Core → AI (each hop is tested against a stub of
the next and the full chain was checked manually in Parts 6–8; recorded as a limitation in the 09c note); tests for
`scripts/run_all_tests.py` itself (outside 9c; its output was checked by hand on every run so far).

**New test file:** AI `tests/test_taxonomy_cli.py` (9) — dry run writes nothing live and cancels its job; dry run reports a
failed validation; publish refused past a failed background check without `--i-understand-background-check` (job
cancelled, nothing live); publish with the flag records the acknowledgement and takes a snapshot; "service running"
warning; refused while the lock is held; command-line flags reach the run; recovery loop and clean-up loop run
periodically and survive a failed round. 5 of 5 repeated runs passed.

**Automated tests** (run 2026-10-16 10:02 on the Part 9 working tree, `399b120` + changes, all PASS): AI **517 passed,
1 skipped** (+9); AI slow **2 passed + 2 xfailed**; Core **247**; Gateway **62**; frontend `node --test` **31**,
Vitest **70**.

**A failed run, recorded as it happened:** the run at 09:49 failed one Gateway test, `rateLimitConfig.test.js` —
"RATE_LIMIT_ENABLED=false disables every limiter" exceeded Jest's 5 s default timeout (it sends 25 requests in a row).
The machine was heavily loaded at the time (AI suite 238 s instead of ~100 s, Vitest 96 s instead of ~10 s); nothing in
the gateway changed in Part 9. Re-run alone 3 of 3 passed (2.1–2.3 s), the full gateway suite 62/62 in 5.3 s, and the
full run at 10:02 passed. **Follow-up:** this test is timing-sensitive under load; giving it a longer timeout is a
candidate for a later clean-up (not changed here: outside 9c). Done in the housekeeping round (`d199a07`).

**Manual checks:** none (documentation and tests only).

---

## 9c summary — admin taxonomy (Parts 1–9)

**Dates / commits:** 2026-10-15 … 2026-10-16 · `d7a0596`, `47361bd`, `9ca7e0d`, `95abfad`, `e5e5524`, `a1060aa`,
`f5cf51e`, `ce47708`, `7492aa7`, `ed52928`, `a713844`, `30ada9f`, `399b120`, Part 9 · note: `docs/changes/09c-admin-taxonomy.md`

**Suite totals, before 9c → after Part 9.** "Before" is AI at `cc560fa` (the last commit before 9c); the other suites as first recorded at 9c Part 1 (`d7a0596`), which changed only AI tests:

| Suite | Before | After | Added |
|---|---|---|---|
| AI pytest | 392 + 1 skipped | 517 + 1 skipped | +125 |
| AI slow | 2 + 2 xfailed | 2 + 2 xfailed | 0 |
| Core Jest | 229 | 247 | +18 |
| Gateway Jest | 46 | 62 | +16 |
| Frontend `node --test` | 25 | 31 | +6 |
| Frontend Vitest | 21 | 70 | +49 |
| **Total** | **715** | **929** | **+214** |

**New test files:** AI `test_taxonomy_jobs.py`, `test_taxonomy_uploads.py`, `test_taxonomy_preview.py`,
`test_taxonomy_publish.py`, `test_taxonomy_edits.py`, `test_taxonomy_cli.py`; Core `adminTaxonomy.test.js`; Gateway
`taxonomyRoutes.test.js`; frontend `AdminTaxonomyPage.spec.jsx`, `taxonomy/DataSourcesTab.spec.jsx`,
`PreviewPublishTab.spec.jsx`, `HistoryTab.spec.jsx`, `ProfessionsTab.spec.jsx`, `SkillTaxonomyTab.spec.jsx`,
`taxonomyRules.test.js`; plus the `tests/conftest.py` session guard (real data files never written by tests).

**Manual checks (all passed):** Part 2 real ESCO ZIP and O\*NET / ESCO CSVs validated (row counts identical to 09b);
Part 3 dry runs with an empty diff; Part 4 crash recovery on the test database and a real publish → restore identical in
12 measures; Part 5 one edit of each kind restored with identical file hashes and index state hash; Part 6 non-admin 403
before the body, spoofed identity ignored, AdminLog; Part 7 101 MB → 413 with 0 bytes sent (Expect) or after 16.5 MB;
Part 8 browser walkthrough 16/16, data identical to the backup afterwards. An independent `mongodump` backup was taken
before every manual check on the real database.

**Problems found by testing (all fixed before the commit of their part):**

| Part | Problem | Found by | Fix |
|---|---|---|---|
| 2 | A 409 response crashed: the error helper's `status` argument clashed with the job's status field | route test | the field is sent as `job_status` |
| 3 | The background check divided by zero when every role skill is described; its `SystemExit` would have stopped the service from a background task | preview tests | guarded; `CheckUnavailable` |
| 4 | "Live data changed" was checked before the lock, so a concurrent publish got the wrong refusal | concurrent-publish test | checked under the lock |
| 5 | After a restore the restored description had no vector (the vector cache is not in a snapshot) | real-data manual check | `repair_vectors()` after every restore (`ce47708`) |
| 5 | The description checker took 2.4 s per call | test timing | substring pre-filter, 0.3 s, same results |
| 7 | An early 413 reached a still-sending client as a connection reset | gateway tests (supertest) | discard up to 2 s / 16 MB, then answer |
| 8 | The restore dialog left out the restored snapshot's own edit | new AI test | `$gte` |
| 8 | A field lost its accessible label (a button inside the `<label>`) | component test | label linked by `htmlFor` |
| 8 | A just-uploaded job was not polled, so the page stayed on "Uploaded" | tracing the flow; test added | `uploaded` is a polled state |

**Known expected failures:** unchanged — the two strict xfails (Redux ↔ Redis, React ↔ Python) and the LibreOffice skip
(LibreOffice is not installed on this machine; `.doc` support is kept unchanged by decision).

---

## Housekeeping after 9c (recorded)

**Date:** 2026-10-16 · commits `d199a07` (gateway test timeouts), `25a8044` (LibreOffice note), then this record. 9c was
pushed and tagged `v0.3-admin-taxonomy` (at `547792c`) before this round.

- **Gateway tests made robust under load:** `rateLimitConfig`, `taxonomyRoutes`, `limitsAndTimeouts` and `errorReporting`
  build a gateway app per case; each now allows 30 s per test (`jest.setTimeout(30_000)`) instead of Jest's 5 s default,
  after "RATE_LIMIT_ENABLED=false disables every limiter" timed out once under heavy machine load (09:49 run). Test
  configuration only; gateway behaviour unchanged; 62/62.
- **LibreOffice note corrected:** the real-LibreOffice test is skipped because LibreOffice is not installed on this
  machine; `.doc` support is kept unchanged by decision and no removal is planned (the earlier ".doc-removal" note was
  wrong and is removed).
- **Manual backups:** `manual-backup-2026-10-15` and `manual-backup-2026-10-15-part5` deleted (outside the repository);
  `manual-backup-2026-10-16-part8` kept until Module 5 works.

**Automated tests** (run 2026-10-16 10:19 on `25a8044`, clean tree, all PASS): AI **517 passed, 1 skipped**; AI slow
**2 passed + 2 xfailed**; Core **247**; Gateway **62**; frontend `node --test` **31**, Vitest **70**.

**Manual checks:** none.

---

## Module 5 — ESCO re-import without ISCO 3521: first real use of the 9c pipeline (recorded)

**Date:** 2026-10-16 · commit: "Exclude ISCO 3521 …" (see `git log`) · decision: FR7.2 "only IT/related roles"

**Change:** `ESCO_ISCO_PREFIXES` default `251,252,351,352,2166` → `251,252,351,3522,2166` (`settings.py`, `.env.example`;
the local `.env` does not set it). `352` would also have matched 3522 (telecommunications engineering technician), which
stays. ISCO 2166 (graphic and multimedia designers) is kept.

**Procedure (9c CLI pipeline, real data from `AIServices/data/raw/esco`):** independent backup first
(`~/.muqayyim/taxonomy/manual-backup-2026-10-16-m5-reimport`, mongodump of ai_db, 13 collections, plus the data and
index files with SHA-256) → `scripts/import_esco.py --dry-run` → review → `scripts/import_esco.py` (publish with its
automatic snapshot) → rebuild of the running service's index through `POST /internal/index/rebuild`.

**Preview (dry run, job created_by `cli`, cancelled afterwards):** professions added 0, **removed 13**, changed 0;
required-skill links added 0, removed 561; new undescribed skills 0; active professions 143 → 130; admin overrides kept 0.
Background check on the staged data: chef 3.2 % vs web 12.9 % (ratio 0.248) — passed. Coverage (distinct role skills
described) live 20.2 % → staged 22.5 %; occurrences 38.2 % → 41.2 %.

**Publish:** job `d03fd1cf…` `published`, snapshot `20261016T060342-cdf333e0`. Post-publish checks: state hash OK, index
ready with **1,282** role skills (was 1,428), background check chef 3.2 % / web 12.9 % passed, coverage 22.5 % /
41.2 %.

**Verification:** exactly 13 professions inactive, all ISCO 3521 (audio-visual technician, boom operator, broadcast
technician, camera operator, performance rental technician, performance video operator, projectionist, recording studio
technician, sound designer, sound editor, sound mastering engineer, sound operator, video technician); active 130
(O\*NET 30, ESCO 100); the running service's index rebuilt (ready, 1,282, 0.32 s); `test_professions.py` 55 passed (no
test depended on the prefix list).

**Finding (not changed):** the deactivated roles carry the reason "not in ESCO v1.2.1", although they are in ESCO and
were excluded by the ISCO selection; the reason text comes from 9b's deactivation code.

**Follow-up:** the running AI service still holds the old prefix list in memory (it only matters for an ESCO upload
through the admin UI) until it is restarted.

## Module 5 Part 1 — Career matching scores (recorded)

**Date:** 2026-10-16 · commit: "Module 5 Part 1" (see `git log`) · requirements FR7.1–FR7.5, FR7.7 (gap list), FE-3/FE-4

**What was built:** `app/services/matching/` — `scoring.py` (pure: required/optional split with the top-up to 10, the
credit rule with the pair kind decided from both skills' description status, match %, duplicate-title merge, ranking,
template explanations) and `service.py` (the user's merged profile skills re-normalised through today's aliases, vectors
from the cache, `search_related` with k = every role skill, all active professions scored, a per-user cache in
`ai_db.career_matches` keyed by the algorithm version, the skills, the index state hash, the live fingerprint and the
alias / description file signatures; the stored gap list per profession for Module 6). Startup creates the cache index.

**Automated tests** (run 2026-10-16 11:11 on the Part 1 working tree, all PASS): AI **535 passed, 1 skipped** (+18);
AI slow 2 + 2 xfailed; Core 247; Gateway 62; frontend 31 + 70.
- AI `tests/test_matching.py` (18) — O\*NET required = in-demand; short lists topped up to 10 in stored order (O\*NET and
  ESCO); credit rule kinds from description status (an undescribed user skill earns nothing even when search_related
  calls the pair "described"; mixed pairs need no mutual check); best pair per role skill; match % counts required skills
  only; stale duplicate keys count once; exact-title merge across sources (higher score shown, both sources, categories
  union; an O\*NET alternative title is not merged); deterministic ranking; template explanations naming skill sources
  and the ESCO note; the service scores every profession, asks `search_related` for every role skill, uses and
  invalidates the cache (profession write, skill change), re-normalises a stale stored key through today's aliases,
  refuses pending embeddings and model mismatches, flags low matches, gives details and 404s an unknown profession; and a
  **brute-force check over the full similarity matrix** that the credits equal the rule applied pair by pair. 3 of 3
  repeated runs passed.

**Manual check (real data, read only):** `compute()` for the one existing user profile (16 skills): 130 active
professions → 126 results (the 4 expected exact-title merges: Data Scientists, Database Administrators, Software
Developers, Web Developers), 140 ms; nothing written (`career_matches` still empty). Personal skills not recorded.

¹ `test_professions.py` only (55 passed) at that commit; the full run is the Part 1 row.
² `test_professions.py`, `test_taxonomy_preview.py`, `test_taxonomy_publish.py`; the full run is the Part 2 row.

## Deactivation reason: "not in dataset" vs "excluded by role filter" (recorded)

**Date:** 2026-10-16 · commit: "Deactivation reason …" (see `git log`)

**Problem (found during the Module 5 re-import):** roles removed by the ISCO / SOC selection were recorded as
"not in ESCO v1.2.1" / "not in O\*NET 31.0", although they are in the dataset. **Fix:** the parsers return the dataset
roles the selection leaves out (`filtered_ids`); `deactivate_missing` records "excluded by role filter (ISCO selection)"
(or "(SOC selection)") for those, corrects a filtered role that is already inactive with another reason (unless an admin
disabled it), and keeps "not in <dataset version>" for roles truly absent. Both the direct import and the 9c staging
pipeline use it.

**Automated tests:** `test_professions.py`, `test_taxonomy_preview.py`, `test_taxonomy_publish.py` — 96 passed (the full
run is recorded with Module 5 Part 2).
- New: `test_a_profession_no_longer_in_the_dataset_is_marked_not_in_dataset`,
  `test_isco_filter_reason_corrects_old_records_but_not_admin_ones` (filtered → filter reason; an old wrong reason is
  corrected; an admin-disabled one is kept).
- **Changed expectation:** `test_publish_deactivates_professions_missing_from_dataset` dropped 15-2051 by the SOC
  selection and expected "not in O\*NET 31.0" — that was the bug; it now expects "excluded by role filter (SOC selection)".

**Correction of the 13 real records (9c CLI pipeline):** fresh backup `manual-backup-2026-10-16-m5-reason` (mongodump,
14 collections, plus files) → dry run: empty diff (0 added / removed / changed, 130 → 130, background check passed) →
publish (snapshot `20261016T062804-dce8767b`; state hash OK, index 1,282, background chef 3.2 % / web 12.9 % passed) →
inactive reasons now: "excluded by role filter (ISCO selection)" × 13; active 130; the running service's index rebuilt
(ready, 1,282).

## Module 5 Part 2 — Career matching API: AI routes, Core pass-through, gateway (recorded)

**Date:** 2026-10-16 · commit: "Module 5 Part 2" (see `git log`) · requirements FR7.1–FR7.7, FR7.10

**What was built:**
- AI `app/routes/matching_routes.py` — `GET /internal/matching/matches` and `GET /internal/matching/matches/{profession_id}`
  (internal key; the user is `X-User-Id`, set by Core from the verified JWT). Not-ready states have their own 503 codes
  with `Retry-After` and `retry_after_seconds`: `EMBEDDINGS_PENDING` (10 s), `MODEL_LOADING` (15 s), `INDEX_BUILDING`
  (10 s), `NO_PROFESSIONS` (60 s); `MATCHING_UNAVAILABLE` for the database or configuration; `PROFESSION_NOT_FOUND` (404)
  for a malformed, unknown or inactive id; "no skills" is a state (`state: no_skills`), not an error. Logs: a 12-character
  hash of the user id, the result count, cached or not, and the time — no skills, no ids.
- Core `GET /api/career-matches` and `GET /api/career-matches/:professionId` (`careerMatchController.js`, auth
  middleware): the user id only from the JWT, never from the URL, query, body or headers; the profession id validated
  before calling AI (404, no AI call); AI's codes and `Retry-After` passed through; anything else from AI → 503
  `MATCHING_UNAVAILABLE` with a safe message; AI unreachable → 503 `MATCHING_UNAVAILABLE`; timeout → 504
  `MATCHING_TIMEOUT`. Logs: user hash, status, result count, time.
- Gateway: `/api/career-matches` → Core with the normal limits; listed under endpoints and health.

**Automated tests** (run 2026-10-16 11:37, all PASS; the machine was loaded — AI suite 244 s): AI **541 passed,
1 skipped** (+6, incl. the 2 reason tests); AI slow 2 + 2 xfailed; Core **263** (+16); Gateway **67** (+5); frontend 31 + 70.
- AI `tests/test_matching.py` (+4) — list and detail routes, internal key and `X-User-Id` required, logs without skills;
  unknown / inactive / malformed ids → the same safe 404; "no skills" state; every not-ready code with its retry hint.
- Core `tests/careerMatches.test.js` (16) — no token → 401 with no AI call; **another user's id in the query, body or a
  header is ignored: each user gets only their own matches**; Authorization not forwarded; malformed ids → 404 without an
  AI call; AI 404 passed through; EMBEDDINGS_PENDING / MODEL_LOADING / INDEX_BUILDING / NO_PROFESSIONS → 503 with code,
  message and Retry-After; AI down → 503 MATCHING_UNAVAILABLE; AI too slow → 504 MATCHING_TIMEOUT; an AI 500 is not shown
  to the user; the log line holds the user hash, not the id or email.
- Gateway `tests/careerMatchesRoute.test.js` (5) — both paths proxied to Core with the token; the 1 MB limit applies;
  `/internal/matching/*` blocked.

**Manual check** through gateway :8180 → Core :3100 → AI :8100 (new code, real databases; the running 8080 / 3000 / 8000
services untouched), with a token for the existing real profile (16 skills; the token and id were kept out of the output):

| # | Call | Result | Time (first run) | Time (second run, machine loaded) |
|---|---|---|---|---|
| 1 | list, cold | 200, 126 results, best 57.5 %, low_match false | 467 ms (AI 163 ms) | 1,610 ms (AI 475 ms) |
| 2 | list, cached | 200, cached | 208 ms (AI 14 ms, Core 25 ms) | 838–935 ms (AI 58 ms) |
| 3 | details `onet:15-1299.07` | 200, 20 required / 10 optional / 4 gaps, 4 explanation lines | 308 ms | 1,176 ms |
| 4 | unknown `onet:99-9999.00` | 404 PROFESSION_NOT_FOUND "That career was not found." | 312 ms | 1,176 ms |
| 5 | no token | 401 NO_TOKEN | 182 ms | 765 ms |
| 6 | `/internal/matching/…` via the gateway | 404 | — | — |

Top 5 (both runs identical): Blockchain Engineers 57.5 % [O\*NET], Software Developers 55.0 % [ESCO + O\*NET merged],
Software Quality Assurance Analysts and Testers 54.2 % [O\*NET], Web and Digital Interface Designers 54.2 % [O\*NET],
Web Developers 53.3 % [ESCO + O\*NET merged]. The ~180 ms floor in the first run is there even for the 401, which never
reaches AI, so it is per-request overhead outside matching.

**Problem found by the manual check (fixed before commit):** the first design put the user id in the AI path
(`/internal/matching/users/<id>`), so uvicorn's access log recorded the raw id (12 lines). The id moved to an
`X-User-Id` header (accepted only with the internal key, like `X-Admin-Id` in 9c); after restarting the test instances
the AI and Core logs contained it 0 times. The cache entry the check created was deleted and the test instances stopped.

## Module 5 Part 3 — Career Matching page (Mockup M6) (recorded)

**Date:** 2026-10-16 · commit: "Module 5 Part 3" (see `git log`) · requirements FR7.3–FR7.10

**What was built:** `/career-matches` (`pages/CareerMatchesPage.jsx`, `pages/careers/CareerDetails.jsx`,
`pages/careers/careerRules.js`, `services/careerMatchService.js`); a "Career Matches" link in the navbar and a dashboard
quick action.
- List on the left (title, match %, source badges, category, held / related / missing counts), details on the right;
  on narrow screens the details are below the list and the page scrolls to them on selection.
- Sort by match % (either way) or title; filter by category (a merged role matches either source's category), source and
  minimum %; all in the browser on the loaded list (instant, no reload).
- At least 3 careers are always on screen (FR7.3): when the filters leave fewer, the closest other careers are added
  under "Your closest other careers".
- States: loading; no skills (links to the Profile Builder and CV upload); EMBEDDINGS_PENDING (polls every 5 s only while
  the tab is visible, with "Check now"); MODEL_LOADING / INDEX_BUILDING / NO_PROFESSIONS / MATCHING_UNAVAILABLE (own
  messages, "Try again"); MATCHING_TIMEOUT; a generic error without internal details; the low-match note when the best
  result is under 20 %; a not-found message for a career that disappeared.
- Details: required skills with an icon **and words** ("Held — from your CV", "Related — via your React (from your CV),
  similarity 0.90", "Missing"); optional skills (collapsed, not counted); the explanation; for merged roles both source
  lists with a note; the ESCO info tooltip; O\*NET / ESCO attribution per list; "Generate learning path (coming soon)"
  disabled, with the number of skills to learn; "Back to dashboard" always visible (FR7.9).
- Keyboard: ↑ / ↓ / Home / End move through the list and select; every control is labelled.

**Automated tests** (run 2026-10-16 20:50, all PASS; the machine was loaded — AI suite 252 s): AI 541 + 1 skipped; AI slow
2 + 2 xfailed; Core 263; Gateway 67; frontend `node --test` **36** (+5), Vitest **88** (+18).
- `pages/careers/careerRules.test.js` (5, node) — sorting both ways and by title; filters (merged roles match either
  category and source; minimum %); the top-up to 3; one safe view per error code, only EMBEDDINGS_PENDING polls; skill
  notes in words naming the user skill behind a related credit.
- `pages/CareerMatchesPage.spec.jsx` (18, Vitest) — loading → ranked list with the best career selected; no-skills links;
  each 503 code's message and retry; 504 and a generic error without internal text; EMBEDDINGS_PENDING polling every 5 s,
  paused while hidden, stopped when ready; the low-match note (and its absence); sorting and filtering without reloading;
  the top-up to 3; the minimum-% slider; keyboard navigation; merged details (both lists, attribution, note, disabled
  learning-path button with the gap count); held / related / missing in words; the single-source ESCO tooltip and
  attribution, and no button nested in a list row; a disappeared career.

**Problems found by testing (fixed before commit):**
- **A button inside a button:** the ESCO info button sat inside the list row's button (invalid HTML; breaks keyboard and
  screen-reader use) — React's DOM-nesting warning in the test run. The list now shows a non-interactive marker with a
  `title`; the focusable tooltip stays in the details panel; a test checks no button is nested in a row.
- **No career selected on the first frame:** the first career was selected in an effect after the list rendered, so for
  one render nothing was selected (a test failed intermittently, once in a full run under load, on `aria-current`). The
  selection is now derived during render (the chosen career if still visible, else the first); 8 of 8 repeated runs and
  the next full run passed. That earlier failed full run (20:40) is kept in test-runs.md.

**Manual check:** browser walkthrough on the running app by a project team member on 2026-10-16: **steps 1–12 passed; optional step 13 (new account without skills) not run** (that state is covered by the component test).

Walkthrough checklist (1–12 passed, 13 not run):
1. Sign in as a job seeker with skills in the profile. The navbar shows "Career Matches"; the dashboard shows a
   "Career Matches" quick action. Open it.
2. While loading, "Finding your career matches…" shows; then the ranked list (highest % first) with the first career
   selected and its details on the right.
3. Each row shows the title, match %, source badge(s) (O\*NET / ESCO, both for a merged role such as Software Developers)
   and the category; ESCO-only rows show an info marker whose hover text explains lower ESCO scores.
4. In the details: required skills each have an icon and the words Held / Related / Missing; a related skill names which
   of your skills earned it and the similarity; optional skills expand and say they are not counted.
5. Open a merged role (Software Developers or Web Developers): both the O\*NET list and the ESCO list are shown, each with
   its attribution, and the note says the higher match is shown.
6. Open an ESCO-only role: the info button next to ESCO shows the tooltip on hover and on keyboard focus; the ESCO
   attribution is at the bottom.
7. "Generate learning path (coming soon)" is disabled and the number of skills to learn is shown next to it.
8. Change "Sort by" (lowest first, title): the list reorders at once, with no loading state.
9. Filter by a category, then by source, then drag "Minimum match": the list updates at once; when fewer than 3 careers
   are left, "Your closest other careers" tops the list up to 3.
10. Click a row, then use ↑ / ↓ / Home / End: the focus and the selection move together and the details follow.
11. Narrow the browser to phone width: the details appear below the list and selecting a row scrolls to them.
12. "Back to dashboard" works from the page (and is still there in an error state, e.g. with the AI service stopped:
    "Career matching is unavailable" with "Try again" — optional).
13. Optional: with a new account without skills, the page shows "Add your skills…" with links to the Profile Builder and
    CV upload.

## Module 5 Part 4 — Evaluation and the change note (recorded)

**Date:** 2026-10-16 · commits: expectations `205bca1` (committed before running anything), then "Module 5 Part 4"
(see `git log`) · note: `docs/changes/11-career-matching.md` · data: `AIServices/eval/career_matching/`

**Evaluation (real data, read-only):** `run_eval.py` scored the 8 sanity profiles in `profiles.json` with the production
scoring code, the persisted index (1,282 role skills) and the real model; profile skills were embedded in memory (no
vector-cache writes, no `career_matches` entries — `skill_vectors` 1,500 and `career_matches` 1 before and after).

| Profile | First acceptable role (rank, %) | Top-3 | Top-5 |
|---|---|---|---|
| Web developer | Web and Digital Interface Designers (1, 58.3 %) | ✓ | ✓ |
| Backend Python | Software Developers, merged (2, 41.7 %) | ✓ | ✓ |
| Data scientist | Data Scientists, merged (1, 50.0 %) | ✓ | ✓ |
| DevOps engineer | Network and Computer Systems Administrators (6, 41.2 %) | ✗ | ✗ |
| Mobile developer | Software Developers, merged (3, 23.3 %) | ✓ | ✓ |
| UI/UX designer | Web and Digital Interface Designers (1, 58.3 %) | ✓ | ✓ |
| QA tester | Software Quality Assurance Analysts and Testers (1, 41.7 %) | ✓ | ✓ |
| Chef (control) | best IT role 15.0 % (Computer Systems Analysts) | — | — |

- **Top-3 6 / 7, top-5 6 / 7, chef 15.0 % → pass mark (top-3 ≥ 6, top-5 = 7, chef < 20 %) NOT met.** Nothing was changed.
- **Background credit check** (`eval/background_credit_rate.py`): chef 3.2 % vs web 12.9 % → PASS.
- **ESCO bias:** ESCO-only roles are 0–50 % of a profile's top 10; best ESCO-only rank 2 (UI/UX) to 13 (mobile).
- **Doubtful credits:** none of the known pairs is behind a top-5 result; judged doubtful after the run: "a different
  tool" 0–12 and "another language" 0–14 credits per profile (e.g. Git → Jira 0.80, Selenium → React 0.83,
  JavaScript → Python 0.85; chef: Cooking → Microsoft Word 0.75).
- **Failing profile — DevOps:** the top role is O\*NET Computer Systems Engineers/Architects (59.1 %; its alternative
  titles include Cloud Engineer — plausible, but not in the committed expectations, which were not changed); O\*NET has
  no DevOps occupation and ESCO cloud DevOps engineer ranks 7th (37.5 %: 1 held, 16 related through ability phrases capped
  at 0.5, 7 missing) — the ESCO bias. Mobile passes only via Software Developers (ESCO mobile application developer 5.6 %:
  generic programming phrases, no mobile tools — a missing-skills problem).
- **Options measured, none adopted** (`options.py`, patched in-process; its baseline reproduces the official background
  check exactly): (a) ESCO knowledge skills only — 6/7, 6/7, chef 15.0 %, background 3.6 / 14.9 % PASS; (b) phrases →
  tools (cosine ≥ 0.80, 178 phrases) — 6/7, 6/7, chef 15.8 %, 3.3 / 10.9 % PASS; (c) full mixed credit ≥ 0.80 — 6/7, 6/7,
  **chef 20.0 % (fails the chef mark)**, 3.2 / 12.9 % PASS; (c) ≥ 0.85 — 6/7, 6/7, chef 15.0 %, PASS. None lifts an
  acceptable DevOps role into the top 5.
- **Decision (2026-10-16): the current design is accepted** — pass mark not fully met (top-5 6/7), accepted by team decision because all three measured alternatives performed the same or worse. Official result kept: top-3 6/7 pass, top-5 6/7 fail, chef 15.0 % pass.
- **Post-hoc observation (verdict unchanged):** DevOps' #1, O\*NET Computer Systems Engineers/Architects (59.1 %), lists Cloud Engineer / Cloud Platform Engineer among its alternative titles; O\*NET has no DevOps occupation.

**Module 5 is complete** (accepted 2026-10-16).

**Automated tests** (run 2026-10-16 21:40, all PASS): AI 541 + 1 skipped; AI slow 2 + 2 xfailed; Core 263; Gateway 67;
frontend 36 + 88. (No new tests: Part 4 adds evaluation scripts and documentation.)

**Manual checks:** none beyond the evaluation.

## Module 5.1 — ESCO phrase → tool mapping, sandboxed experiment: steps A–C (recorded)

**Date:** 2026-10-16 · folder `AIServices/eval/esco_phrase_mapping/` (sandbox: no production code, data or settings
changed; nothing adopted) · report `results/report.md`

- **A.** 749 ESCO essential phrases (2,160 occurrences); 247 (33 %) have a described skill at bi-encoder cosine ≥ 0.80.
  Module 5's option (b) replaced mapped phrases with the tool, so a phrase that earned 0.5 became missing when the tool
  was not held (cloud DevOps engineer 37.5 → 29.2 %, rank 7 → 16); the Module 5 (b) row therefore understates an
  additive mapping, which step D measures.
- **B.** `BAAI/bge-reranker-base` on CPU over 14,980 pairs (top 20 per phrase): 7.7 pairs/s, ~32 min, +~1.4 GB RAM
  (peak 2,063 MB; re-measured separately after a ctypes bug gave 0 in the main run). 77 phrases have a candidate ≥ 0.8.
- **C.** 147-pair calibration set exported blind (no scores) for labelling; stopped here as briefed.
- **Automated tests:** none run (no production code changed).

## 12 Part 1 — Shared LLM client (recorded)

**Date:** 2026-10-17 · commit: "12 Part 1" (see `git log`) · note: `docs/changes/12-llm-integration.md`

**What was built:** `AIServices/backend/app/services/llm/` — one provider-agnostic client (`generate_text`,
`generate_json`) with a Gemini REST adapter and a fake adapter; settings `LLM_*` (placeholders in `.env.example`; LLM
off by default); timeouts, retries on 429 / 5xx with backoff, a global limiter at 80 % of the project's limits shared
through ai_db, a per-user daily quota (Pacific day), a 7-day cache of identical requests, JSON validation with one
corrective retry, data minimisation, delimited data blocks against prompt injection, versioned prompt files, usage
records without content, internal routes (`/internal/llm/status`, `/usage`, `/user-data`). No feature uses it yet.

**Limits used:** the project's numbers were not supplied (`RPM = __, TPM = __, RPD = __`); defaults RPM 5, TPM 100,000,
RPD 100 → effective 4 / 80,000 / 80; quota 20 per user per day.

**Automated tests** (run 2026-10-17 10:31, all PASS): AI **573 passed, 1 skipped** (+32; deselected 4 slow + 1
`llm_live`); AI slow 2 + 2 xfailed; Core 263; Gateway 67; frontend 36 + 88.
- AI `tests/test_llm.py` (32) — disabled fallback (and recorded); provider selection by settings (no key → off); the
  default client in tests is disabled; success + usage record + cache (a hit costs no provider call and no quota; never
  another user's output); usage summary per feature; per-user quota; global RPM at 80 % with roll-back of refused calls;
  daily and token limits; **concurrent calls cannot overshoot the limit**; retries on 503 / 429 honouring the provider's
  delay; no retry on other errors; timeout not retried; retries exhausted; a long retry delay reported, not slept;
  invalid JSON → corrective retry; wrong shape → retry; invalid twice → clean failure, not cached; **contact details
  (name, e-mail, phone, address, links, photo) never appear in the outgoing request** while the task's facts do;
  **prompt-injection text stays inside its data block** (spoofed delimiters defused, never in the system instruction);
  logs hold no prompt, response or user id; **consent withdrawal deletes only that user's cached outputs**; the Pacific
  day around both DST changes; the Gemini adapter's request, response and errors (MockTransport, no network); tests cannot
  reach the real provider; the internal routes (key required, never the API key in the output).
- `tests/test_llm_live.py` (1, marker `llm_live`, excluded by default) — one smoke call with the real key (not run).

**Problems found by testing (fixed before commit):**
- **PyMongo debug logging wrote cached outputs:** with the root logger at DEBUG, PyMongo's command log contained the
  cache document (the model's answer). The service logs at INFO, but one debug switch would have written CV text from
  every collection; `app/config/logging_setup.py` now pins the PyMongo loggers to WARNING; the log test runs with the
  service's logging setup at DEBUG.
- **False refusals under concurrency:** two requests creating the same new limit counter at the same moment — the
  second insert hit a duplicate key, which was read as "counter full", so only 3 of 4 allowed calls went through (an
  intermittent test failure, 3 of 8 runs). On a duplicate key the counter is now re-checked with a plain conditional
  update; 12 of 12 repeated runs passed. (A fixed clock was also added so limit tests cannot cross a minute boundary.)
- Found while writing (no test needed to fail): the startup log block had been inserted inside the database setup so
  that the taxonomy crash recovery became its `else` branch — moved before that block; data minimisation first blocked
  a plain `name` key (which would have dropped project names) and treated "2019-2023" as a phone number and "ASP.NET" /
  "socket.io" as links — narrowed (personal objects and name variants only; ≥ 10 digits; lower-case domains).

**Manual checks:** none (no key used; the live check comes with Part 2).

## 12 Part 2 — CV generator: consent, CV assist, truthfulness post-check, review (recorded)

**Date:** 2026-10-17 · commit: "12 Part 2" (see `git log`) · note: `docs/changes/12-llm-integration.md` (Part 2)

**Automated tests** (run 2026-10-17 11:13, all PASS): AI **584 passed, 1 skipped** (+11); AI slow 2 + 2 xfailed; Core
**281** (+18); Gateway **76** (+9); frontend `node --test` **39** (+3), Vitest **102** (+14).
- AI `tests/test_cv_assist.py` (11) — invented employer / skill / number / degree / certification flagged; input facts
  not flagged; aliases and exact spelling for ambiguous skills; regressions from the manual check (no name across a
  sentence end; reworded multi-word skill; Java ≠ JavaScript; JWT → "JSON" flagged); a capitalised name; the suggestion
  with flag spans; only the needed facts sent, never the name or contact details; instructions inside a CV stay data and
  an addition the input lacks is flagged; insufficient data; the route (X-User-Id required, contact fields refused with
  422, entry required) and error mapping (LLM_DISABLED 503, LLM_QUOTA_EXCEEDED 429 + Retry-After).
- Core `tests/aiAssist.test.js` (18) — consent: 401 without a token; the exact free-tier text; agree stores version and
  provider; explicit and current-version only (400 / 409); withdrawal turns AI off and deletes the cached outputs in
  AIServices; account deletion (admin) does too; status without details. CV assist: no consent → 403 with nothing sent;
  facts from the stored profile and no name / e-mail / phone / location / links / URLs forwarded (the name only as
  `redact`); entry reduced to allowed fields; unknown section or action → 400; six LLM error codes passed through with
  the retry hint; AI down or an unexpected AI error → 503 LLM_UNAVAILABLE without internal text; logs without content.
- Gateway `tests/aiRoute.test.js` (9) — `/api/ai/*` proxied to Core; 1 MB limit; `/internal/llm/*` blocked.
- Frontend `services/cvAssistService.test.js` (3, node) — the request carries allowed fields only; the agreed limit
  messages; flag segments. `components/cvgen/CvAssist.spec.jsx` (12) — the consent dialog shows the exact text, "Not now"
  changes nothing, "Agree" continues; the review step side by side with highlighted flags and reasons; Accept / Discard /
  Edit; insufficient data; quota / busy / unavailable / timeout messages with the text untouched; disabled when AI is
  unavailable; Improve needs text. `components/ai/AiConsentCard.spec.jsx` (2) — withdraw with confirmation; agree.

**Manual check (real Gemini, 2026-10-17):** see the note for the full table. Summary — generate 4,253 ms (LLM 3,138 ms,
1,212 / 88 tokens); project — generate 5,662 ms (2,045 ms, 677 / 32); project — improve 5,830 ms (2,309 ms, 722 / 60).
The real profile has no experience entries and no summary, so the experience checks and "improve summary" were not run.
Flags after the fixes: one ("JSON", from the model expanding "JWT"). **Privacy:** none of the user's 15 personal values was
in the text sent to Gemini (rebuilt exactly from the captured payloads) or in Core's payload outside `redact`; logs hold
no content. Consent given for the check and withdrawn afterwards. Generated texts are not reproduced here (personal data).

**Problems found by testing / the manual check (fixed before commit):**
- **Substring matching in the post-check:** "go" counted as present because "Django" contains it — whole-word matching
  everywhere (found by a unit test).
- **A name across a sentence end** ("Comsats University Islamabad. Proficient", flagged although the institution is in the
  profile) — names stop at sentence ends (real output).
- **Reworded multi-word skill flagged** ("inventory management" ← "managing inventory") — counted as present when all its
  words are in the input; single words stay strict (real output).
- **Withdrawal deletion is best-effort:** in the manual check the background deletion failed (the capture relay had
  been stopped), Core logged `LLM_USER_DATA_DELETE_FAILED`, and the 3 cached entries were deleted through the AIServices
  function; recorded as a limitation (retries, logged failure, 7-day expiry).
- Found while writing: the consent handlers lacked error handling — wrapped with `handleServerError`; the button / notice
  flow was simplified ('dialog' outcome) before testing.

**Manual check (browser walkthrough, 2026-10-17, tester: a project team member):** **all 12 steps pass**, including
experience Generate / Improve on an experience entry added to the profile for the walkthrough. Note: the walkthrough ran
while commit c587fbb (Part 2 fix, cv_assist v2) was being applied — the dev servers hot-reloaded the changes — so it
covers parts of both the Part 2 code and the fix. Evidence: the tester's report; screenshots not recorded.

Browser walkthrough checklist (results to be added here):
1. Restart Core, gateway and AI (new routes); sign in as a job seeker with a profile. Account page: "AI writing help —
   Off" with the exact notice.
2. CV Generator: the Generate / Improve buttons have no "Soon" badge; Improve is disabled on an empty field.
3. Click Generate on the summary: the consent dialog shows the exact free-tier text, the "never sent" list and
   "Agree" / "Not now".
4. Click "Not now": the dialog closes, the summary is unchanged, and editing, preview, PDF download and save still work.
5. Click Generate again and "Agree": a review window opens with your current text and the suggestion side by side.
6. If items are highlighted, hover one: the reason shows (e.g. "skill not in your profile"); the list below repeats them.
7. Click "Edit before accepting", change a word, click Accept: the edited text is in the editor; the CV is not saved
   until you click Save.
8. On a project, click Improve, then Discard: the description is unchanged.
9. Account page: "AI writing help — On"; click "Withdraw consent", confirm: it says Off and that saved AI suggestions are
   being deleted.
10. Back in the CV Generator, click Generate: the consent dialog appears again.
11. Optional (limit message): with `LLM_USER_DAILY_QUOTA=1` in `.env` and AI restarted, the second suggestion shows
    "AI daily limit reached, try again tomorrow. Your text was not changed."
12. Optional (outage message): stop the AI service and click Generate: "AI is unavailable. Your text was not changed."

## 12 Part 2 fix — status claims (cv_assist v2), summary quality, deletion retry list (recorded)

**Date:** 2026-10-17 · commit: "12 Part 2 fix" (see `git log`) · note: `docs/changes/12-llm-integration.md` (Status-claims fix)

**Automated tests** (run 2026-10-17 11:47, all PASS): AI **587 passed, 1 skipped** (+3); AI slow 2 + 2 xfailed; Core
**291** (+10); Gateway **76**; frontend `node --test` **39**, Vitest **102**.
- AI `tests/test_cv_assist.py` (+3, 14 total) — `test_an_in_progress_degree_described_as_completed_is_flagged` (the real
  summary with "graduate": flagged for in-progress and unknown, not for completed; "graduated", "holds", "alumnus" flagged;
  "student … expected 2027" passes); `test_seniority_and_years_of_experience_need_the_facts` (Senior / expert / "5+ years" /
  "over 2 years" / "several years" flagged; a "Lead" title and stated years kept);
  `test_education_status_reaches_the_model_and_the_summary_rules_are_v2` (status and expected year in the outgoing
  prompt, v2 rules, flag on "graduate", unknown status values refused). Changed: the invented-facts test now also expects
  "Holds" (no completed degree); regression 1 gives the education status; usage prompt `cv_assist@v2`.
- Core `tests/aiAssist.test.js` (+10, 28 total) — `educationStatus` for 7 end-date forms; a current job sent as
  `status: current`; education status in the facts (in progress with expected year / completed); the retry list (a
  deletion that keeps failing is queued with attempts and an error code only, the retry counts a failure, then deletes and
  removes the entry; a later successful deletion clears it; entries older than 8 days dropped).

**Manual checks (2026-10-17):**
- Offline re-check of the three earlier real outputs with the new post-check (the real degree has no end date stored, so
  status `unknown`): summary → "graduate" flagged ("no completed degree in your profile"); project — generate → none;
  project — improve → "JSON" (unchanged).
- One real summary — generate with v2 through gateway :8180 → Core :3100 → relay → AI :8100 (backup first:
  `~/.muqayyim/taxonomy/manual-backup-2026-10-17-llm2-fix`, ai_db + core_db users). It was served from the cache: the
  same v2 request had been made minutes earlier by the user's browser walkthrough on the dev servers, which had
  hot-reloaded the uncommitted code (usage record: 1 attempt, 1,439 / 89 tokens). Output: "Computer Science student
  pursuing a Bachelor's at [institution] …", 3 sentences, 6 of 16 skills, **no flags**. Privacy scan of the outgoing
  text: none of the 15 personal values. Consent was already on (walkthrough in progress) and was left unchanged, so the
  live withdrawal deletion was not repeated; it is covered by the Core tests.

**Problems found by testing:** the status gap itself (found by the user from the real output). While writing: the
retry list first recorded axios' generic `ERR_BAD_RESPONSE` instead of the HTTP status; it now records the status
(found by the new test).

**Follow-up check (2026-10-17, tester: a project team member):** after the education entry was given an end date
(2027-06, so Core sends `in_progress` with `expected_year` 2027), the generated summary described the degree as in
progress and mentioned the expected graduation year — the status fix works as intended. Exact output not recorded.

## Module 5.1 — role-aware ESCO phrase mapping, adopted through the import pipeline (recorded)

**Date:** 2026-10-17 · commits: "Module 5.1: …" (see `git log`) · note: `docs/changes/11-career-matching.md` (Module 5.1)

**Method, recorded honestly:**
- **Mapping.** AI-assisted (the assistant), role-aware and conservative. 846 of 2,160 (ESCO role, essential phrase)
  pairs are mapped, with 3.0 skills each on average.
- **Spot check.** A project team member checked 40 random mapped entries and found all **40 correct** (Wilson 95 % lower
  bound ≈ 91 %).
- **Not blind.** The 6 new profiles were written by the same assistant just before the mapping.
- **Small sample.**
- **Trade-off.** Three profiles moved from #1 to #2 (web developer, data scientist, game developer); they are still
  top-3 hits.

**Automated tests** (run 2026-10-17 16:46, all PASS):
- AI **598 passed, 1 skipped** (+11);
- AI slow 2 + 2 xfailed;
- Core **291**;
- Gateway **76**;
- frontend `node --test` **40** (+1), Vitest **106** (+4).

New test files and tests:
- AI `tests/test_esco_role_map.py` (11):
  - the transform: a mapped phrase becomes one group with a label, alternatives, phrase, URI and `source`; unmapped
    phrases are unchanged; no split; every ESCO skill keeps its URI; preview stats;
  - any-of credit 1.0, with the phrase itself still matched, the related fallback 0.5, and the required count and
    explanation;
  - the top-up counts a group once;
  - the validator: every rule;
  - an invalid map fails the import;
  - the real map is valid (build check via `scripts/check_esco_role_map.py`);
  - URI drift after a re-import: preview counts, drop flag, stale entries, and the validator error;
  - publishing applies the map and never edits it;
  - an unexpected drop fails the post-check and rolls back;
  - snapshot / restore include the map;
  - the cache key follows the map hash.
- FE `careerRules.test.js` (+1): group notes.
- FE `CareerMatchesPage.spec.jsx` (+1): label, "Held via Kotlin (shows: …)", missing alternatives.
- FE `ProfessionsTab.spec.jsx` (+1): adjusted requirements with the original phrase.
- FE `PreviewPublishTab.spec.jsx` (+2): role-map counts, with and without a drop.

**Manual steps on the real data (2026-10-17):**
- **Backup first.** `~/.muqayyim/taxonomy/manual-backup-2026-10-17-m51-adopt`: mongodump of ai_db plus copies of the
  data and index files.
- **Map conversion.** The sandbox map was converted to the URI-keyed `app/data/esco_role_phrase_skill_map.json`
  (`eval/esco_phrase_mapping/convert_to_uri_map.py`): 2,160 pairs became 2,160 URI entries, 846 of them mapped. The
  validator returned OK against the raw ESCO data.
- **ESCO re-import** through the normal pipeline (`scripts/import_esco.py`, actor "module-5.1-adoption"):
  - status published; snapshot `20261017T114216-52907671` taken before the swap;
  - diff: 0 added / removed / changed; active professions 130 → 130; 100 ESCO documents updated (groups and skill URIs);
  - role map: live 0 → staged 846, 1,314 reviewed and left unmapped, 0 not in the map, 0 stale;
  - post-publish: groups 846 = 846 expected, state hash OK, background chef 3.2 % vs web 12.9 % PASS.
- **Official evaluation** (`eval/career_matching/run_eval.py`, production code on the re-imported data):
  - old 8 (official): top-3 **7/7**, top-5 **7/7**, chef **15.0 %**, background PASS (Module 5: 6/7, 6/7, 15.0 %);
  - new 6 (not blind): top-3 3/6, top-5 **6/6**;
  - all 14 profiles are identical to the sandbox run: first-acceptable rank and score, top 5, ESCO-only share.
  - Results are in `results/module5.1_old8/` and `results/module5.1_new6/`; the Module 5 results are kept.

**Problems found by testing (fixed before commit):**
- `read_map`'s default argument captured the map path at import, so the redirected test map was ignored and the
  preview applied no groups. Found by the publish tests; the path is now read at call time.
- The missing-group explanation read "Kotlin, Java and Python and 1 more". Found by a unit test; it now reads
  "one of Kotlin, Java, Python or Swift".
- `run_eval.py` with relative `--out` / `--profiles` paths wrote under `AIServices/backend/` (the script changes
  directory). The stray folder was deleted and the run repeated with absolute paths.

## Module 5.2 — curated modern roles replace ESCO; exact / alias / any-of scoring (recorded)

**Date:** 2026-10-17/18 · commits `721ee99` … (see `git log`) · note: `docs/changes/11-career-matching.md` (Module 5.2)

- **Automated tests: the full suite was not re-run after the interruption.** The 2026-10-17 22:58 run is marked
  "INTERRUPTED. Not counted": the laptop slept and the AI suite timed out.
- **The new and changed tests passed individually:**
  - AI: `test_curated_skill_list.py` 23, `test_curated_import.py` 7, `test_scoring_modes.py` 5, `test_matching.py` 22,
    `test_esco_role_map.py` 11, the taxonomy and profession suites (193), and `test_background_credit_rate.py` (slow) 1
    passed;
  - Core: `careerMatches.test.js` 18;
  - frontend: careers, admin taxonomy and career-page specs (68 Vitest + 12 node, then 20 + 7 after the label change).
- **New test files:**
  - `test_curated_skill_list.py`: skill-list additions;
  - `test_curated_import.py`: validation failure, preview, publish, rollback, restore, CLI, ESCO retirement and
    re-enabling by restore;
  - `test_scoring_modes.py`: both modes, hints scoped to the role, the mode header, cache invalidation on a mode or
    dataset change.
- **Manual steps on the real data:**
  - backup `~/.muqayyim/taxonomy/manual-backup-2026-10-17-m52-adopt` (ai_db, data and index files, core `systemconfigs`);
  - curated import: published, snapshot `20261017T175232-ac8f0dc7`, 19 roles, 231 requirements, post-checks OK;
  - ESCO retirement: published, snapshot `20261017T175306-b356abae`, 100 roles retired, 49 active, post-checks OK;
  - official re-run: old 8 top-3 7/7, top-5 7/7, chef 0 %; new 6 6/6 · 6/6; test CVs 10/10 · 10/10 (not blind);
    background PASS (0 % / 0 %; legacy 5.4 % / 18.5 %). Identical to a sandbox B2 run on the same dataset.
- **Manual testing by a project team member passed.**
- **Problems found and fixed:**
  - the skill-list script re-indented `skill_aliases.json` (now written with the editor's writer);
  - the slow background test asserted the legacy rate (it now asserts the B2 metric and records 5.4 %);
  - the sandbox comparison script needed explicit modes once production had them.

## Module 6 — learning paths (FR7.7, FR8.1–FR8.9)

**Date:** 2026-10-18 · commits `30c38c5` … (see `docs/changes/13-learning-paths.md`) · test runs
`2026-10-18T162627-91512af` (ai, core, gateway, frontend) and `2026-10-18T163339-91512af` (ai-slow)

- **Automated tests (full run, all passed):**
  - AI 664 passed, 1 skipped, 5 deselected;
  - AI slow 2 passed, 2 xfailed (the strict xfails listed above);
  - Core 306 passed;
  - Gateway 82 passed;
  - frontend 167 passed (45 node + 122 Vitest).
- **New test files:**
  - AI `test_learning_structure.py`: structure, prerequisites, cap, routes, profile-skills-only snapshot and state;
  - AI `test_learning_enrich.py`: enrichment validation (URLs, hours, platforms, module set), links built by our code,
    labels, free-only filter, cache, "Suggest another resource", rejection-reason logging;
  - Core `learningPaths.test.js`: consent, create, limits, ownership, completion → profile, freshness, regenerate,
    feedback, suggest more;
  - FE `pages/learning/LearningPaths.spec.jsx`: list, path page, completion, setup dialog with consent, Part 6 UI;
  - FE `pages/learning/pathRules.test.js`: timeline, labels, errors, banner text.
- **Changed tests:** Core `aiAssist.test.js` (consent text), `profileValidation.test.js` (`learning: []`); Gateway
  `aiRoute.test.js` (learning-path proxy); FE `CareerMatchesPage.spec.jsx`, `careerRules.test.js` (Module 6);
  AI `test_curated_import.py` (clean start, see below).
- **Evaluation (structure, rules 1–5):** 24 / 24 profiles pass every rule (`AIServices/eval/learning_paths/results/`).
- **Manual check with real Gemini (rule 9), 2026-10-18:**
  - backups first: mongodump of ai_db to `~/.muqayyim/backups/m6-part7-20261018T152457` and `m6-part7b-20261018T155456`;
  - sample: **23 recommendations, 5 paths** (DevOps Engineer, Android Developer, Data Analyst, UI/UX Designer, Backend
    Developer) from 5 test-CV profiles, English, "include paid"; 8 Gemini calls in total;
  - reviewers: project team members (roles only; the reviewer column was left empty, so who reviewed which row is not
    recorded); review date 2026-10-18;
  - results (`manual_review.csv`, `results/manual_review_summary.md`):

    | Scope | Exists | Relevant | Hours plausible |
    |---|---|---|---|
    | All 23 | 19 / 23 (82.6 %) | 20 / 23 (87.0 %) | not recorded |
    | DevOps Engineer | 2 / 3 (66.7 %) | 2 / 3 (66.7 %) | not recorded |
    | Android Developer | 4 / 4 (100 %) | 4 / 4 (100 %) | not recorded |
    | UI/UX Designer | 5 / 6 (83.3 %) | 6 / 6 (100 %) | not recorded |
    | Backend Developer | 3 / 4 (75.0 %) | 3 / 4 (75.0 %) | not recorded |
    | Data Analyst | 5 / 6 (83.3 %) | 5 / 6 (83.3 %) | not recorded |
    | Without the 2 freeCodeCamp rows (21) | 19 / 21 (90.5 %) | 20 / 21 (95.2 %) | not recorded |

  - limitations: small sample (each path 1–3 modules); recommendations depend on the LLM's knowledge cutoff; hours
    are LLM estimates and were not checked.
- **Problems found by testing, with their fixes:**
  - **Urdu-Hindi:** the Urdu-Hindi path (Data Analyst) was rejected by validation on both attempts; the English paths
    passed. Decision: English only — the option was removed from the UI, the API, the schema and the prompts (v2)
    (`5666172`); the rejected path was dropped from the review set and Data Analyst was generated again in English.
  - **No rejection reason was available,** so the client now logs and stores the names of the failed checks only
    (`llm_usage.reject_reason`: `not_json`, `url_found`, `hours_out_of_range`, `module_set_mismatch`, `schema`)
    (`18e8970`). The re-generated path passed on the first attempt; no rejection reasons were seen after the change.
  - **freeCodeCamp:** both freeCodeCamp recommendations were marked not found / not relevant (the search links did not
    work), so freeCodeCamp was removed from the platforms (prompts v3, `34f1df8`).
  - **Excel turned "10-25" hours into dates** in the review file; hours are now written as "10 to 25 h", and the
    review file is merged, never overwritten.
  - **Completing a module would have marked its path stale** (the skills hash changed): paths and their snapshot now
    use profile skills only (`c9daf2f`).
  - **`test_curated_import.py` (2 tests) failed since `330424c`,** which committed `app/data/curated_roles.json`: the
    shared fixture copied it, so rollback / restore rightly restored it. The test was wrong, not the code; the tests
    now start with no curated dataset file (`91512af`).

## Module 7 Parts 2–3 — skill quizzes in AIServices: generation, question bank, grading, key profiles (recorded)

**Dates:** Part 2 2026-12-02 (commit `1bd2628`); Part 3 2026-12-03 (uncommitted on `1bd2628` when recorded) · test run
`2026-12-03T000209-1bd2628` (all suites). AIServices only; Core, Gateway and frontend unchanged.

- **Automated tests:**
  - Part 2 (AI suite only, before the commit): AI 707 passed, 1 skipped, 5 deselected (667 before Part 2); the
    other suites were not run for Part 2 (not recorded);
  - Part 3 full run (`run_all_tests`, all passed): AI 722 passed, 1 skipped, 6 deselected; AI slow 2 passed,
    2 xfailed (the strict xfails listed above); Core 310 passed; Gateway 82 passed; frontend 170 passed (46 node +
    124 Vitest).
- **New test files:**
  - AI `test_quiz.py` (Part 2, 40 tests): key profiles (selection, per-profile limit counters, missing assessment key →
    `ASSESSMENT_KEY_MISSING` with no fallback, existing features on the default key), blueprint maths, sub-topics (hint /
    LLM / cache), question validation (named checks), retry then `QUIZ_GENERATION_FAILED`, near-duplicates (cosine ≥
    0.90), unseen selection, bank reuse with zero LLM calls, practice mode, privacy, the assemble route;
  - AI `test_quiz_grading.py` (Part 3, 15 tests): grading (one call, score by code, empty answer without the LLM,
    injection text kept as data, invalid indices → retry → `QUIZ_GRADING_FAILED`, unknown id 422, result cache,
    `automatic_retry` not counted against the user quota, route auth), `quiz_seen` deleted with the account, exact
    duplicate stem skipped by the unique index, stem-hash backfill, same RPM / TPM / RPD settings with separate counters
    per key profile;
  - AI `test_quiz_live.py` (opt-in, `-m llm_live`): one full "Python" quiz and one graded answer with the real
    assessment key.
- **Limit values per key profile (from the settings at the time of the check; the same settings are read for every
  profile, counters are separate):** default and assessment each RPM 12, TPM 200 000, RPD 400 effective (provider
  values 15 / 250 000 / 500 × `LLM_LIMIT_FRACTION` 0.8); the per-user daily quota is one counter shared by both.
- **Manual / live check (2026-12-03):** `pytest -m llm_live tests/test_quiz_live.py` with `GEMINI_API_KEY_ASSESSMENT`
  set — **failed**. The first generation batch was rejected by validation (which check: not recorded, the test database
  is dropped after the run); the corrective retry got HTTP 403. A direct diagnostic call (only status, error status and
  check names printed) returned `PERMISSION_DENIED`: "The Gemini API free tier is not available for this project …
  set up billing". The sub-topic call before it had succeeded. No quiz was assembled and no answer graded live.
- **Problems found by testing, with their fixes:**
  - Part 2: two test-design errors, no code bug — the "LLM off" test needed `LLM_ENABLED=false` patched (the local
    `.env` enables the LLM), and the controlled test vectors shared one plane so "far" was a near-duplicate of "edge";
    a float tolerance (1e-6) was added so a stored float32 cosine of exactly 0.90 still counts as a duplicate;
  - Part 2 follow-ups fixed in Part 3: `quiz_seen` was not deleted with the account (now deleted by
    `DELETE /internal/embeddings/users/{id}`, which Core calls only on account deletion); two concurrent generations
    could store the same stem (now a unique `(skill_key, stem_hash)` index; a duplicate-key error skips that question);
  - open: the assessment key's Google project needs billing before the live check can pass; the rejected first batch
    must be re-checked then.

## Module 7 — rejection logs name the check and the slot; live re-check (recorded)

**Date:** 2026-12-03 · uncommitted on `1bd2628` · test run `2026-12-03T110755-1bd2628` (all suites).

- **Change:** a rejected LLM answer is logged with the check names and where they failed (`where=<check>@slot<n>`, or
  `@item<i>` = position in the answer list when no slot is known), never prompt or answer text. Quiz schemas put the
  slot number in the error context. Usage records are unchanged (names only).
- **Automated tests (all passed):** AI 724 passed, 1 skipped, 6 deselected; AI slow 2 passed, 2 xfailed; Core 310;
  Gateway 82; frontend 170 (46 node + 124 Vitest).
- **New tests:** AI `test_quiz.py::test_rejection_logs_name_the_check_and_slot_only` (check + slot logged; stem, option
  and sub-topic text absent), `::test_reject_locations_fall_back_to_the_item_position`.
- **Models:** every feature (quiz_topics, quiz_generate, quiz_grade, learning_path, …) uses `settings.LLM_MODEL`
  (env `LLM_MODEL`; at the check: `gemini-3.5-flash-lite`); only the key differs per profile.
- **Live re-check:** `pytest -m llm_live tests/test_quiz_live.py` — **failed** on the first call (feature quiz_topics,
  assessment profile, model `gemini-3.5-flash-lite`): HTTP 403, status `PERMISSION_DENIED`, no reason code in the
  error details, message "The Gemini API free tier is not available for this project … set up billing". No LLM answer
  was received, so no named check ran. The 2026-12-02 first-batch rejection remains unexplained (not recorded).

## Module 7 — schema errors logged by type and path; live check with bank reuse (recorded)

**Date:** 2026-12-03 · uncommitted on `2f13741` · test run `2026-12-03T114101-2f13741` (all suites).

- **Change:** a rejected answer's non-named schema errors are logged as `schema:<pydantic error type>@<field path>`
  (e.g. `schema:missing@questions.3.explanation`); path parts are list positions and identifier-like field names only
  (anything else is "?"); the error's input and message are never logged. `llm_usage.reject_reason` is unchanged.
  `test_quiz_live.py` now assembles the same skill for a second user and asserts 0 LLM calls, 20 reused, 0 generated,
  the same question set and cached sub-topics.
- **Automated tests (all passed):** AI 725 passed, 1 skipped, 6 deselected; AI slow 2 passed, 2 xfailed; Core 310;
  Gateway 82; frontend 170 (46 node + 124 Vitest).
- **New test:** AI `test_quiz.py::test_schema_errors_log_type_and_path_only_never_content` (missing field, wrong type
  with a secret input, odd extra key, literal error, extra top-level key: type and path logged; no input, message or
  question text).
- **Earlier live runs the same day (before this change), assessment key, model `gemini-3.5-flash-lite`:** run 1 passed
  (4 LLM calls, no rejection; 8 sub-topics; 16 MCQ + 4 short; 6 / 8 / 6; 0 near-duplicates; sample answer 1.0, 3 / 3);
  run 2 passed with 5 calls — one batch rejected as `checks=schema where=schema` (no detail yet), fixed by the
  corrective retry; no reuse between runs because the `real_db` fixture drops `ai_db_test` before and after a test.
- **Live check after this change:** `pytest -m llm_live tests/test_quiz_live.py` — **passed** (26 s). User A: 8
  sub-topics, 20 questions in 18.4 s, LLM calls quiz_topics 1, quiz_generate 1 + 2 (one batch retried), quiz_grade 1.
  **User B: 0 LLM calls, 20 reused, 0 generated, same question set, sub-topics from the cache.** Grading the sample
  answer: score 1.0, 3 / 3 key points.
- **Problem found by testing:** the retried batch logged `schema:model_type` with no path: the answer's top level was
  not a JSON object (most likely a bare list of questions instead of `{"questions": [...]}`). The corrective retry
  fixed it. Not changed yet; suggested fix: accept a bare list by wrapping it as `{"questions": [...]}` before
  validation (or state the top-level shape more explicitly in the prompt).

## Module 7 — quiz_generate accepts a bare JSON list; quiz_questions prompt v2 (recorded)

**Date:** 2026-12-03 · uncommitted on `f2e3670` · AI unit suite only (as requested; no `run_all_tests` record, no live run).

- **Change:** `QuestionBatch` (the quiz_generate schema only) wraps a top-level JSON list as `{"questions": [...]}`
  before validation; every other feature's schema still rejects a bare list (`schema:model_type`). `quiz_questions.txt`
  v2 states that the reply must be exactly one JSON object whose only key is "questions".
- **Automated tests:** AI 727 passed, 1 skipped, 6 deselected (190.7 s). Other suites not run (not recorded).
- **New tests:** AI `test_quiz.py::test_a_bare_list_is_accepted_for_quiz_generate` (one call, no corrective retry,
  prompt ref `quiz_questions@v2`), `::test_a_bare_list_is_still_rejected_for_other_features` (quiz_grade, quiz_topics,
  learning_path, learning_more schemas). Two existing assertions updated from `quiz_questions@v1` to `@v2`.
- **Problem during testing:** the first AI-suite run did not finish within 30 minutes; its output was piped through
  `tail` so the stalled test is not recorded. It was stopped and re-run with verbose output to a file: it finished
  normally in 3 min 11 s. Cause not recorded.

## Module 7 Part 4a — skill verification API in Core; gateway route (recorded)

**Date:** 2026-12-03 · uncommitted on `b8313fa` · test run `2026-12-03T125623-b8313fa` (all suites).

- **Change:** `core_db.quizattempts` (questions with answers kept server-side, option shuffle map, answers, 30-minute
  limit, status in_progress / submitted / grading / graded / expired, result); `Profile.verifiedSkills` (best full-quiz
  score per skill, Advanced / Intermediate only); `/api/skill-verification` (`GET /skills`, `POST /quizzes`,
  `GET /quizzes/:id`, `PUT /quizzes/:id/answers`, `POST /quizzes/:id/submit`), auth + AI consent on every endpoint;
  scoring in Core (`services/quizScoring.js`); background grading retry (`automatic_retry`, 3 tries); quiz attempts
  deleted with the account (admin delete). Gateway: `/api/skill-verification` proxied to Core; quiz build and submit
  get a 120 s upstream timeout (`GATEWAY_AI_TIMEOUT_MS`), everything else keeps 30 s.
- **Automated tests (all passed):** AI 727 passed, 1 skipped, 6 deselected; AI slow 2 passed, 2 xfailed; Core 331
  passed (310 before); Gateway 89 passed (82 before); frontend 170 (46 node + 124 Vitest).
- **New / changed test files:**
  - Core `skillVerification.test.js` (21 tests): consent and auth, skills list (all sources), creation without answers,
    shuffle map, skill must be in the profile, one in-progress per skill, daily limits full 3 / practice 5 (separate;
    failed build not counted; expired counted), Asia/Karachi day, practice from weak sub-topics, AI error mapping,
    owner only, no answers before grading (also while grading), autosave, 30 s grace and lazy expiry, double submit,
    scoring maths, empty short answers without AI, level boundaries, best verified score kept, practice never changes
    the level, grading retry (succeeds / gives up after 3);
  - Gateway `aiRoute.test.js`: `/api/skill-verification/*` proxied with the token, `/internal/quiz/*` blocked, long
    timeout only for quiz build / submit.
- **Problems found by testing, with their fixes:**
  - a test set `QUIZ_GRADING_RETRY_DELAYS_MS=''`, which falls back to the production delays (10 s / 60 s / 300 s), so the
    background retry waited and the next tests timed out; the test now uses `'0'` (test bug, no code change);
  - the first run of the new file was stopped while hanging and left `core_db_test` behind (duplicate test users on the
    next run); the database was dropped and the file re-run: 21 / 21 passed.
- **Not done in 4a:** account self-deletion does not exist (only admin deletion, which now removes quiz attempts);
  learning paths are still not deleted with the account (pre-existing); grading retries live in memory (a restart
  leaves an attempt "grading").

## One AI consent for all AI features — notice version 2026-12-03 (recorded)

**Date:** 2026-12-03 · uncommitted on `b8313fa` (after Module 7 Part 4a) · test run `2026-12-03T131015-b8313fa` (all
suites).

- **Change:** `AI_CONSENT_VERSION` 2026-10-18 → 2026-12-03 (`CoreServices/backend/constants/aiConsent.js`). The notice
  now lists everything sent to Google Gemini — CV and profile text, skills and learning preferences (CV writing help,
  learning paths); written quiz answers, to grade them (Skill Verification); mock interview answers, to give feedback
  (AI Mock Interview, coming soon) — and the protections in plain words: only what each feature needs, name and
  contact details never sent, a hashed reference instead of the account, every CV suggestion shown first and used
  only if accepted, withdrawal at any time, the free-tier note. Existing users are asked once; then every AI feature
  works without further prompts. Frontend: the consent dialog and the Account card use general wording ("Use
  Muqayyim's AI features?", "AI features") and list four protections; the notice itself still comes from the server.
- **Automated tests (all passed):** AI 727 passed, 1 skipped, 6 deselected; AI slow 2 passed, 2 xfailed; Core 334
  passed; Gateway 89 passed; frontend 171 (46 node + 125 Vitest).
- **New / changed tests:**
  - Core `aiConsent.test.js` (new, 3): version bumped; a 2026-10-18 consent counts as none for CV assist, learning
    paths and both quiz endpoints (and cannot be re-given); one agreement unlocks all four with no further prompt;
    withdrawal locks all four again;
  - Core `aiAssist.test.js` (notice parts and version instead of the old exact text), `learningPaths.test.js` (new
    learning-path phrase);
  - FE `components/ai/AiConsentDialog.spec.jsx` (new: general title, server text shown as given, four protections);
    `AiConsentCard.spec.jsx` (describe name), `LearningPaths.spec.jsx` (mock notice and version 2026-12-03).
- **Problems found by testing, with their fixes:** the new Core test's `afterAll` waited for the withdrawal's
  cache-deletion retries to a closed port (default delays 0 / 1 / 4 s) past the 5 s hook limit, and the next file then
  met a half-dropped `core_db_test`; the test now sets `LLM_DELETE_RETRY_DELAYS_MS='0,0'` (as `aiAssist.test.js` does).
  A spec edit lost an escaped apostrophe (syntax error); the string now uses double quotes.

## Module 7 — grading recovery after a restart; learning paths deleted with the account (recorded)

**Date:** 2026-12-03 · uncommitted on `bc13de0` · test runs `2026-12-03T133445-bc13de0` (FAIL, see below) and
`2026-12-03T134032-bc13de0` (PASS, all suites).

- **Change (Core only):** a background grading job now claims its attempt atomically (`gradingLease` {token, until},
  set by `findOneAndUpdate` only when no live lease exists) and renews the lease before each wait and each try; a job
  that loses its lease stops. The retry count continues across restarts (max 3). Core start resumes every "grading"
  attempt with retries left and no live lease (`resumePendingGrading`, called in `server.js`); `GET /quizzes/:id`
  restarts grading of such an attempt. The final move to "graded" is a conditional update, so only one grader records
  a result. The admin account deletion now also deletes the user's learning paths (with the quiz attempts).
- **Automated tests (final run, all passed):** AI 727 passed, 1 skipped, 6 deselected; AI slow 2 passed, 2 xfailed;
  Core 339 passed; Gateway 89 passed; frontend 171 (46 node + 125 Vitest).
- **New tests (Core `skillVerification.test.js`, 5):** startup resume (automatic_retry, count continues, lease
  cleared); a live lease is respected and out-of-retries attempts are not resumed; GET restarts an unowned attempt;
  concurrent resumes (startup sweep, two jobs, two GETs while the grading call is held) grade once; admin deletion
  removes the user's quiz attempts and learning paths and keeps other users'.
- **Problems found by testing, with their fixes:**
  - the first full run (`133445`) reported Core FAIL with 339 / 339 passed: Jest exited 1 because the new admin-delete
    test's background AI cache / embedding deletions retried against the closed fake AI after the file ended ("Cannot
    log after tests are done"). The test now uses zero retry delays, the fake AI answers `/internal/llm/user-data`, and
    `afterAll` waits for both background jobs; the re-run (`134032`) passed;
  - the concurrency test first awaited the winning job, which waited for a gate opened only afterwards (test hang);
    the jobs are now started without awaiting them.

## Module 7 Part 4b — role assessment (AIServices + Core) (recorded)

**Date:** 2026-12-03 · uncommitted on `c89fa0e` · test run `2026-12-03T135534-c89fa0e` (all suites).

- **Change (AI):** `POST /internal/quiz/assemble_role` {skills: ≤ 10}: per skill 3 MCQ (easy / medium / hard), unseen
  bank questions of any sub-topic first; all missing slots of all skills in at most 2 batched calls (prompt
  `quiz_role@v1`, feature quiz_generate, assessment key; at most 15 slots per call; as few calls as possible, a spare
  call fills slots lost to near-duplicates, otherwise they are reported as `unfilled`); no sub-topic call (cached
  topics, else "general"); same validation, dedup and stem-hash rules; generated questions stored in the bank; ids
  marked seen per skill.
- **Change (Core):** `QuizAttempt` mode "role" (+ professionId, roleTitle, skills with held / match status, question
  skill, result.bySkill); `POST /api/skill-verification/quizzes {mode: "role", professionId}` — the role must be one
  of the user's career matches (the career-match detail request, shared with `careerMatchController`), skills
  required first then optional in match order, at most 10, any-of → the held option else the first; 40 minutes;
  2 per role and Asia/Karachi day, failed build not counted, one in progress per role; `GET /api/skill-verification/roles`
  (matches + latest readiness + attempts left). Instant scoring on submit (no AI): readiness %, per skill strong ≥ 70 /
  partial 50–69 / gap < 50, held / missing; verified skills and levels never change. Answers schema allows 30 items.
- **Automated tests (all passed):** AI 734 passed, 1 skipped, 6 deselected; AI slow 2 passed, 2 xfailed; Core 348;
  Gateway 89; frontend 171 (46 node + 125 Vitest).
- **New test files:**
  - AI `test_quiz_role.py` (7): ≤ 2 calls for 10 empty skills (15 + 15 slots), per-skill difficulty split and weights,
    cached topics without a topic call, full reuse = 0 calls, unseen first, full-quiz questions of any sub-topic reused,
    validation retry then QUIZ_GENERATION_FAILED, a duplicate-lost slot filled by the spare call, route auth / validation;
  - Core `roleAssessment.test.js` (9): selection order / cap / any-of / user spelling, labels, role must be a match
    (404, not-ready 503 with Retry-After), 30 questions without answers and 40 minutes, the AI gets only skill names,
    one in progress, 2 per day, failed build not counted, roles separate, instant scoring maths, verified skills
    untouched, `GET /roles`, owner only, consent, matching down → clear 503.
- **Problems found by testing, with their fixes:**
  - the batch split spread slots over both calls even when one call sufficed (3 slots → 2 + 1); it now uses as few
    calls as possible and keeps the spare call for duplicate-lost slots;
  - a pydantic field named `questions` shadowed the `questions` module in a subclass annotation (import error); the
    classes are now imported directly;
  - a role submit with 30 answers was refused (answers schema max 20); raised to 30.
- **Not done:** no live (real Gemini) check of `assemble_role` yet; no UI (Part 4b is AI + Core only).

## Module 7 Part 4b follow-up — unfilled slots, per-mode answer limit, live role check (recorded)

**Date:** 2026-12-03 · uncommitted on `ee4f21b` · test run `2026-12-03T144034-ee4f21b` (all suites).

- **Change (Core):** in a role result a chosen skill with 0 questions is `not_assessed` (percent null, outside the
  readiness, which counts asked questions only); a skill with 1–2 questions is scored normally with
  `partialCoverage: true` and its question count. A build with fewer than 15 questions (or fewer than 3 per chosen
  skill when fewer than 5 skills were chosen) fails with 502 `ROLE_TOO_FEW_QUESTIONS` ("…this try was not counted"),
  no attempt is created. Answers per request: 20 for full / practice quizzes, 30 for role assessments (checked per
  mode; the schema caps at 30).
- **Automated tests (all passed):** AI 734 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Core 351;
  Gateway 89; frontend 171 (46 node + 125 Vitest).
- **New tests:** Core `roleAssessment.test.js::unfilled slots` (not_assessed / partialCoverage / readiness over asked
  questions; fewer than 15 → error, not counted; a 1-skill role still allowed), `::answers per request` (role 30 ok,
  31 refused; skill quiz 20 ok, 21 refused on save and submit); AI `test_quiz_live.py::test_live_role_assembly_four_skills_then_a_second_user`
  (opt-in, `-m llm_live`).
- **Live check (real Gemini, assessment key, model `gemini-3.5-flash-lite`), 2026-12-03:** 4 skills (Python, SQL,
  Docker, Git) on an empty test bank — **passed**: 1 batched call (status ok, 1 attempt), 6.3 s; 12 questions, 1 easy /
  1 medium / 1 hard per skill; unfilled 0; rejected checks: none; second user on the same skills: 0 new calls,
  12 reused, 0 generated.
- **Decision noted:** the 15-question minimum is lowered to 3 per chosen skill for roles with fewer than 5 skills,
  since such roles can never reach 15 questions.

## Module 7 Part 5a — Skill Verification UI: My Skills, the quiz, results (recorded)

**Date:** 2026-12-03 · uncommitted on `96092d1` · test run `2026-12-03T150056-96092d1` (all suites).

- **Change (frontend only; no backend change — every quiz response already carries `serverTime`):**
  - shared `components/Badge.jsx` (variants advanced / intermediate / developing / not_yet / neutral, `levelVariant`);
  - nav item "Skill Verification" → `/skill-verification`: tabs "My Skills" and "Role Assessment" (placeholder until
    5b), arrow-key tab navigation; without the AI consent the page shows `AiConsentCard` (new optional `onChange`
    prop, so agreeing shows the content at once);
  - My Skills: every profile skill with source chip, level badge + score, attempts left today, Verify / Resume /
    Try again / See grading, disabled with the reason at the daily limit, search above 15 skills; starting shows
    "Preparing your quiz… This can take 10–20 seconds", one request even on double clicks, error codes → clear
    messages;
  - quiz `/skill-verification/quiz/:id`: one question at a time, navigator (answered / not answered), radios, textarea
    with a 1000-character counter, autosave (1.5 s debounce, at once on navigation), resume after reload,
    beforeunload warning, confirmation listing unanswered questions, auto-submit at 0; timer from `expiresAt`
    corrected by the server clock skew; focus moves to the question;
  - grading: "Grading your answers…", polling every 5 s, after 3 minutes a "taking longer than usual" message with
    "Check again"; results: percent, level badge, verified (70 %), sub-topic bars, weak areas + "Practice weak areas",
    review (your answer, correct answer, explanation, key points covered, feedback); practice results say they do not
    change the level.
- **Automated tests (all passed):** AI 734 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Core 351;
  Gateway 89; frontend 192 (50 node + 142 Vitest; before 46 + 125).
- **New test files:** FE `pages/skillVerification/SkillVerification.spec.jsx` (17: Badge, consent gate, tabs,
  consent lost, list rows / empty / error / search, start loading + double click + navigation, start errors + resume,
  resume with clock skew, autosave debounce + on navigation + focus, beforeunload, submit confirmation, auto-submit,
  grading polling, polling stop + "Check again", results review, practice button + practice note — timer, autosave
  and polling with fake timers); FE `pages/skillVerification/quizRules.test.js` (4, `node --test`).
- **Problems found by testing, with their fixes:** the "long grading" test advanced 180 s in one step, but each poll
  schedules the next one only after React renders; the test now advances poll by poll (test fix, no code change).
- **Not done:** Role Assessment tab (Part 5b); no manual browser walkthrough yet (not recorded).

## Module 7 fix — quiz generation on narrow skills (recorded)

**Date:** 2026-12-03 · uncommitted on `fa96423` · test run `2026-12-03T154103-fa96423` (all suites).

- **Diagnosis (read-only, before the fix):** a user's 3rd full quiz for "Android Studio" failed to start with
  `QUIZ_GENERATION_FAILED` (Core logged it 8 times, 10:16–10:21; no attempt created, not counted). Not a limit (18 of
  400 assessment requests today, user 15 of 20) and not validation (no reject reasons). The user had seen 45 of the 54
  bank questions (5 sub-topics), so most slots needed generation; new questions on this narrow skill came out as
  near-duplicates (cosine ≥ 0.90), and every retry was served the same answer from the LLM cache (usage status
  "cached", same prompt), so it failed again each time.
- **Change (AIServices only):** no LLM cache for quiz generation (`generate_json(use_cache=False)` for
  quiz_questions and quiz_role; grading and topics keep it; a cache hit never took quota — checked before acquire,
  now tested); the "do not repeat" list per needed sub-topic (its newest 40 stems, 120 characters each, plus stems
  refused earlier in the same quiz); prompt `quiz_questions@v3`; fallbacks before `QUIZ_GENERATION_FAILED`, type and
  difficulty fixed: a. up to 2 extra rounds (a timed-out round counts as an empty round; rate limits still stop),
  b. (full quizzes) an unseen question of another sub-topic, from the least-filled one, c. questions the user saw
  longest ago, at most 4, marked `reused_seen` and moved to the end of the seen order; role assessments use a and c.
  Logs per batch and per quiz, counts only.
- **Automated tests (all passed):** AI 743 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Core 351;
  Gateway 89; frontend 192 (50 node + 142 Vitest).
- **New / changed tests:** AI `test_quiz_fallbacks.py` (9): fresh request on retry and no generation cache entry,
  grading still cached and the cache hit taking no quota, avoid list per sub-topic (40, shortened, only needed
  sub-topics), extra rounds, other sub-topic (same type / difficulty, least filled), seen reuse (oldest first, cap 4,
  moved to the end), failure only after every step, counts-only logs, timed-out round, rate limit stops, role a + c
  with the cap of 4; `test_quiz.py` updated (3-value `generate_batch`, prompt v3, avoid dict).
- **Live check, 2026-12-03 (real Gemini, assessment key, real bge-small), on a copy:** the Android Studio bank (54),
  its sub-topics and the test user's seen list (45) were copied into a throwaway database `ai_db_livecheck` (dropped
  afterwards; `ai_db` only read), so the real user's seen list and quota were not touched.
  - first try: batch 1 ok; batch 2 timed out (`LLM_TIMEOUT`, 15 s) and the error escaped the fallbacks → the timeout
    handling above was added;
  - second try: **passed** — batch 1: 1 slot, 1 generated; batch 2 round 1: 10 slots, 8 generated, 2 near-duplicates;
    round 2: 2 slots, 1 generated, 1 near-duplicate; round 3: 1 slot, 1 generated; quiz: 20 questions (9 unseen
    bank + 11 generated), 3 near-duplicates, 0 check rejections, 0 timeouts, fallback b 0, fallback c 0, unfilled 0;
    16 MCQ + 4 short, 6 / 8 / 6; 4 LLM calls (two of them needed provider retries).
- **Problems found by testing, with their fixes:** the role call budget was 2 + 2 calls even when the first pass needed
  one (now first-pass calls + 2); a timed-out round stopped the assembly (now an empty round); several new test
  set-ups were wrong at first (blueprint slot sharing, Scala stems not in the bank) and were corrected; a targeted
  pytest run started while `run_all_tests` was running collided on `ai_db_test` — that full run was stopped, its
  leftover processes ended, and the suites were re-run alone (no record was written for the stopped run).

## Navigation — side drawer instead of the top navbar (recorded)

**Date:** 2026-12-03 · uncommitted on `127a0d4` · test run `2026-12-03T160311-127a0d4` (all suites).

- **Change (frontend only; no page content, route or backend change):** one navigation config
  (`src/config/navigation.js`: groups Profile, Career, Assessment and the admin-only Admin group, plus Dashboard;
  items with label, path, lucide icon, optional roles); `components/Navbar.jsx` (same default export, so every page
  keeps `<Navbar />`) now renders a slim fixed top bar (64 px: logo on mobile, menu button, user menu with sign-out), a
  desktop sidebar (md and up) collapsible to icons with tooltips, the state in localStorage (`muqayyim.sidebar.collapsed`,
  failures ignored), and a mobile off-canvas drawer (backdrop; closes on Esc, backdrop click and route change; focus
  trapped while open and returned to the menu button; dialog / aria labels). The content shifts through body classes
  (`has-sidebar`, `sidebar-collapsed` in `index.css`: padding-left 16 rem / 4 rem from md up, no horizontal scroll); the
  pages' existing `pt-16` still fits the top bar.
- **Automated tests (all passed):** AI 743 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Core 351;
  Gateway 89; frontend 202 (50 node + 152 Vitest).
- **New test file:** FE `components/Navbar.spec.jsx` (10): config groups / admin-only / active rule; sidebar groups and
  active item; Admin group for admins; collapse with tooltips, persistence and restore; localStorage failure; drawer
  open + Esc + focus return; backdrop / route change / link click close it; focus trap; sign-out; layout classes
  removed on unmount. There were no Navbar tests before (page specs mock the Navbar).
- **Page check:** every page that renders the Navbar is covered by its existing spec (with the Navbar mocked) and the
  production build compiles; a manual browser walkthrough of the pages was not done (not recorded).

## Module 7 Part 5b — Role Assessment UI, verified badges, "Verify this skill" links (recorded)

**Date:** 2026-12-03 · uncommitted on `2fe5699` · test run `2026-12-03T165928-2fe5699` (all suites). Frontend only; no
backend change (every field needed was already returned).

- **Change:**
  - Role Assessment tab (`RolesTab.jsx`, GET /roles): each career match with match %, latest readiness % and date,
    attempts left today, Start / Resume / Retake (disabled with the reason at the limit), the note "Shows how ready you
    are for this role; it doesn't verify individual skills.", search and "Show all" above 25 careers; start shows
    "Preparing your assessment…", one request, and maps ROLE_NOT_MATCHED, ROLE_TOO_FEW_QUESTIONS, 503 with Retry-After
    (e.g. EMBEDDINGS_PENDING) and the daily limit to clear messages;
  - QuizPage in role mode: "<role> role assessment", the skill name on each question, MCQ only, the 40-minute timer
    from the server; role results (`RoleResults.jsx`): readiness %, per skill held / missing, strong / partial / gap /
    not assessed, a partial-coverage note, the answer review (now shared: `AnswerReview.jsx`); actions — missing or gap
    → the role's learning path (opened, or created with the existing `GeneratePathDialog`), held → "Verify this skill";
  - verified badges (display only; `components/VerifiedBadge.jsx`, keyed like the server): next to verified skills on
    the career match details (requirement or the user's own spelling; loaded once from the profile) and in the profile
    skills list (`Step6Review`, from `profile.verifiedSkills`);
  - learning path: a completed module links to `/skill-verification?skill=<name>`; the page highlights and focuses that
    skill; `?tab=roles&role=<professionId>` opens the role tab with that role highlighted.
- **Automated tests (all passed):** AI 743 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Core 351;
  Gateway 89; frontend 216 (50 node + 166 Vitest).
- **New / changed test files:** FE `pages/skillVerification/RoleAssessment.spec.jsx` (14: role rows / states / search,
  start + double click, 4 start errors, role quiz with fake timers, role results rows, actions incl. creating a path,
  badges on career details and profile, learning-path link, both query-param highlights);
  `SkillVerification.spec.jsx` (the tabs test now opens the real Role Assessment tab).
- **Problems found by testing, with their fixes:** two test fixtures were wrong at first (a search count, a missing
  `sources` field in a career detail); no code change.
- **Not done:** no manual browser walkthrough (not recorded).

## Module 7 — role assessment speed (calls of 5, warm-up) and selected careers (recorded)

**Date:** 2026-12-03 · uncommitted on `2fe5699` · test run `2026-12-03T212124-2fe5699` (all suites).

- **Diagnosis (read-only, before the change):** the two role starts at 15:55 and 15:56 ended with `LLM_TIMEOUT` from
  AIServices, shown by Core as `QUIZ_UNAVAILABLE` ("Skill quizzes are temporarily unavailable"). The Gemini call timeout
  (15 s) was hit, not the gateway (120 s) or Core (100 s). Each start's first 15-question call succeeded slowly
  (36.3 s / 3 attempts / 5086 output tokens, one `too_long` rejection; 11.9 s / 2485 tokens), the second timed out
  (25.0 s, 19.4 s); 15 questions were stored per start; per-call counts were not recorded (console logs only). The
  role path let `LLMTimeout` escape instead of treating it as an empty round.
- **Change (AIServices):** role generation in calls of 5 questions, at most 3 in flight (each still takes its slot
  from the shared RPM / TPM / RPD limiter); results stored one by one after each round (dedup unchanged); a call that is
  invalid twice, times out or is rate limited leaves its slots empty → up to 2 more rounds → seen reuse (c); if nothing
  at all is filled, the LLM error itself is returned. New `POST /internal/quiz/warm_role {skills}` → 202 at once; a
  background job fills the bank to 2 MCQ per skill and difficulty (automatic: no user quota, global limits; nothing
  marked seen; one job per skill set). Counts-only logs per call, assessment and warm-up.
- **Change (Core):** `Profile.targetRoles` + `targetRolesBackfilled`; `GET / POST /api/career-matches/targets`,
  `DELETE /api/career-matches/targets/:professionId` (auth only; selecting needs the career to be a match; fires
  warm_role with the career's skill names, fire and forget); existing learning paths are added once (backfill); a role
  assessment for a career that is not selected → 403 `ROLE_NOT_SELECTED` (not counted, nothing sent to AI); `GET /roles`
  lists only selected careers that are still matches.
- **Change (frontend):** "Select this career" / "Selected ✓ – remove" on the career details; Roles tab empty state
  "Select a career on Career Matches to unlock its assessment." with a link; "Take role assessment" on the learning
  path page; role results: missing → learning path (open / create), held + gap / partial → "Practice this skill"
  (starts the skill quiz), held + strong → "Verify this skill" unless already verified (then its badge).
- **Automated tests (all passed):** AI 748 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Core 355;
  Gateway 89; frontend 220 (50 node + 170 Vitest).
- **New / changed tests:** AI `test_quiz_role.py` (calls of 5, at most 3 in flight, limiter decides and its own error
  when nothing fills, timed-out call as an empty round, warm-up fills the bank with no seen marking and no user quota
  and the next assessments need 0 calls, duplicate warm-up ignored, warm route 202); Core `roleAssessment.test.js`
  (selected careers: select + warm call, again, not a match, remove, 401; backfill once; not selected → 403 not
  counted; /roles filtered; existing tests now select their careers); FE `RoleAssessment.spec.jsx` (actions practise /
  verify / badge / learn, empty state + link, ROLE_NOT_SELECTED message, select button, learning-path link),
  `CareerMatchesPage.spec.jsx` (select / remove).
- **Live check (real Gemini, assessment key, real bge-small), on a throwaway database (dropped):**
  - cold role build, 10 skills, empty bank: **ok in 34.0 s**, 6 calls of 5 (5.2–26.6 s each, 739–1890 output
    tokens), 30 generated, 1 check rejection fixed by the corrective retry, 0 near-duplicates, 0 timeouts, unfilled 0;
  - warm-up for 5 other skills right after: 25.1 s, 25 of 30 slots filled; 4 calls were refused as rate limited (the
    per-minute limit, already used by the cold build); the following build for another user took 0.3 s with no
    provider call: 13 bank questions, 2 slots unfilled (still the same minute) — in normal use the warm-up runs when
    a career is selected, well before an assessment.
- **Problems found by testing, with their fixes:** parallel calls reach the provider in any order (tests now find
  calls by slot); a duplicate helper repeated a stem inside one call; a test expected a placeholder route after
  "Practise" (the same quiz route loads the new quiz); an edit script stopped on an escaped apostrophe (re-run).

## Module 7 — warm-up removed, no career limit, "Practice this skill" / "Take skill quiz" (recorded)

**Date:** 2026-12-03 · uncommitted on `2fe5699` · test run `2026-12-03T214225-2fe5699` (all suites).

- **Change:** the role warm-up is gone (AIServices `warm_role` endpoint, its code and tests; Core no longer calls it
  when a career is selected; `requestWarmRole` removed). Role questions are generated only when the user starts a role
  assessment (counted against the user's quota). No limit on selected careers (the 10-career cap and TARGET_LIMIT are
  removed). Role start screen: "Preparing your assessment… this can take up to a minute." — the gateway allows 120 s
  for a quiz build, Core waits 100 s for AIServices, the browser request has no timeout. Role results, held skill with
  gap / partial: "Practice this skill" (practice mode, `fromAttemptId`) when the user has a graded full quiz of that
  skill with weak sub-topics (from GET /skills `lastFull`), otherwise "Take skill quiz" (a full quiz); this is the
  only place the button appears.
- **Automated tests (all passed):** AI 747 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Core 356;
  Gateway 89; frontend 221 (51 node + 170 Vitest).
- **Changed tests:** AI `test_quiz_role.py` (warm-up tests removed; `/internal/quiz/warm_role` now 404); Core
  `roleAssessment.test.js` (selecting makes no AI call; more than 10 careers can be selected); FE
  `RoleAssessment.spec.jsx` (the new preparing text; "Take skill quiz" → full quiz, "Practice this skill" → practice
  with `fromAttemptId`), `quizRules.test.js` (`practiceStart`).

## Module 8 — AI mock interview: InterviewService, text and video modes, scoring, wrap-up (recorded)

**Date:** 2026-12-04 (commit dates) · branch `feature/module8-interviewservice`, commits `b609a8e`, `271e494`,
`27fd544`, `784a5d9`, `3ab6aa3`, `6d1801a`, `701ac13`, `2972d58`, `e6068ec`, `13a4589`, `6ce367a`, `67864ba`,
`999ff28`, `feb8397`, `58b0489` + uncommitted Phase 6 changes on `58b0489` · test run `2026-12-04T220453-58b0489`
(all suites).

- **Change (summary; details in `docs/modules/module8_interview.md`):** new InterviewService (FastAPI :8100,
  `interview_db`, own Gemini key, auth via Core auth-state + `aiConsent`); Core `GET /internal/users/:id/interview-roles`
  (selected careers only), `aiConsent` in auth-state, interviews deleted with the account; gateway `/api/interview`
  (120 s for long POSTs); frontend text and video modes (spoken interviewer, browser speech-to-text, self-view,
  on-device MediaPipe), report page. Conversational adaptive interviewer (answer types, grounded follow-ups, rephrase,
  scaffold, candidate questions, topic time budget, time-up lines); scoring (Technical / Problem-Solving caps and
  prompting penalty, Communication, Delivery, Presence, Language, Confidence from answered questions only); busy
  handling (turn budget, `INTERVIEWER_BUSY`, answer saved first, fallback model, 60 s client timeout). Phase 6: errors to
  the admin error log (service `interview`), daily limits on by default (3 per Asia/Karachi day; per-user quota 276 =
  3 × 92 worst-case calls), candidate-question cap (3rd → "Let's stay with the question:", 4th in a row or a non-answer
  → move on), `interview` suite in `scripts/run_all_tests` with its own venv.
- **Automated tests (all passed):** AI 747 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; **Interview
  111 passed, 2 deselected** (the `llm_live` tests); Core 365; Gateway 97; frontend 299 (69 node + 230 Vitest).
- **New test files:**
  - Interview `tests/test_skeleton.py` — health, request id, auth and live user state, consent, copied LLM client, own key.
  - Interview `tests/test_interview.py` — plan, roles, limits, conversation and answer types, scoring, Confidence,
    busy handling, internal routes, privacy of logs.
  - Interview `tests/test_error_logging.py` — admin error-log entries (unhandled, busy, LLM failures), `/internal/logs`, masking.
  - Interview `tests/test_interview_live.py` — real Gemini end-to-end and answer-type accuracy (`-m llm_live`, opt-in).
  - Interview `tests/conftest.py`, `tests/db_fixtures.py` — throwaway `interview_db_test`; no real provider in tests.
  - Core `interviewRoles.test.js` — selected careers for InterviewService (internal key, filtering, 503 reasons).
  - GW `interviewRoute.test.js` — proxy, long timeout for session POSTs, `/internal/*` blocked, 502 when down.
  - FE `pages/interview/Interview.spec.jsx` — setup, room, busy countdown / retries / Save & exit, report.
  - FE `pages/interview/InterviewVoice.spec.jsx` — video mode: voice, speech answers, self-view, calibration, visual numbers.
  - FE `pages/interview/InterviewRoomTimezone.spec.jsx` — remaining time from server time across time zones.
  - FE `pages/interview/interviewRules.test.js`, `pauses.test.js`, `visual/metrics.test.js` — pure rules, pause and visual metrics.
  - FE `services/interviewService.timeout.spec.js` — 60 s `CLIENT_TIMEOUT`, retry delay from the body.
- **Changed tests:** Core `internalRoutes.test.js` (`aiConsent` in auth-state), `skillVerification.test.js` (account
  deletion asks InterviewService; InterviewService down still deletes, failure logged without details),
  `adminLogs.test.js` (fake InterviewService: merged list, filters forwarded, detail / acknowledge, partial notice, summary
  counts), `alerts.test.js` (alerts from `interview`); FE `components/embeddings/SkillEmbeddingsCard.spec.jsx` (fake timers
  instead of real waits, run 5 times: 5/5 passed).
- **Live tests (`llm_live`, real Gemini, interview key, dedicated test user, `interview_db_test`):** run several times
  during development; several runs failed with provider overload (503) and timeouts, not with test assertions. The
  per-run counts and the latest result were not recorded.
  - 2026-12-04 (reported by the developer): the `llm_live` interview tests **passed** in several runs — end-to-end runs
    took 6–22 Gemini calls and 16–127 s; the varied answer-type set scored **21/21 correct twice**; the other runs
    failed only on Gemini 503 / timeouts, never on an assertion.
- **Manual checks:** real text and video interviews in the browser (Chrome) during development; individual results not
  recorded except one: a video interview on 2026-12-04 recomputed from the stored numbers gave Confidence 60 from 3
  answered questions (per question 59 / 53 / 68) and an overall total of 27, matching the report.
  - Browser checks in Edge, 2026-12-04 (reported by the developer), **all passed**: text interview end to end; rephrase
    on request; follow-ups grounded in the answers; video mode with the spoken interviewer and a live transcript;
    self-view drag / minimise; camera light off after leaving the room.
  - Browser checks in Edge, 2026-12-05 (reported by the developer), **all passed**: scaffold question after "I don't
    know"; visual metrics react to looking away (attention on screen dropped, tip shown); Confidence breakdown
    (Delivery / Presence / Language, based on N answered questions) shown on the report.
- **Problems found by testing, with their fixes:** naive datetimes shown 5 hours old in Karachi (Motor `tz_aware`, the
  timezone spec); attention always 0 % (gaze rule and fragile baseline replaced by per-blendshape change from a
  calibrated median); an unmapped `LLM_UNAVAILABLE`, an uncapped retry wait and no client timeout caused an endless
  spinner (busy mapping, turn budget, 60 s timeout); a 200 with an unreadable provider body became a 500 (now a
  retryable provider error); repeated probe texts in test fixtures were rejected by the new repeat check (unique
  probes); `mockImplementationOnce` queues leaked between specs (`mockReset`); pytest run at the same time as the live
  tests wiped the shared `interview_db_test` (never run them together); edit scripts lost escapes (`\n`) and CRLF
  (re-applied with exact edits).

## Module 9 Part 2 — Career Readiness Dashboard: readiness backend (recorded)

**Date:** 2026-12-05 · branch `feature/module9-readiness`, uncommitted changes on `cd85627` · test run
`2026-12-05T112407-cd85627` (all suites).

- **Change:** new `GET /api/readiness[?roleId=]` in CoreServices (auth required; an aggregator with no data of its
  own): per selected career (`Profile.targetRoles`, at most 10) a readiness score = proof 0.40 + match 0.20 + interview
  0.25 + learning 0.15, rounded, with levels Job-ready ≥ 80 / Almost ready 60–79 / Developing 40–59 / Getting started
  < 40 (`backend/config/readiness.js`; pure scoring in `backend/services/readiness.js`). Each component has a status
  (`measured` / `not_started` / `not_needed` / `unavailable`); match or proof unavailable → readiness `null`; interview
  unavailable → 0 with a note. Proof = latest graded role assessment, else the share of the role's required skills
  verified by a quiz. Response: roles, closest, selected role's components, strengths, gaps, up to 5 rule-based
  recommendations, top 5 matches, learning paths with pending modules, interview history, and per-widget `sections`
  (matches / interviews ok or unavailable). External parts fetched in parallel; match details at most 3 at a time.
  InterviewService `/internal/users/{userId}/interview-summary` gains `byRole` (count, last date, mean of the last 3
  totals, latest categories per `roleId`) and `history` (last 20, oldest first); existing fields unchanged. Core
  `interviewClient.getInterviewSummary` (5 s timeout). Gateway: `/api/readiness` → Core with the long AI timeout,
  listed in `/health`. No existing module's scoring changed.
- **Automated tests (all passed):** AI 747 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; **Interview
  113 passed, 2 deselected**; **Core 390** (29 suites); **Gateway 101** (13 suites); frontend 299 (69 node + 230 Vitest).
- **New test files:**
  - Core `readiness.test.js` — formula and levels, components and statuses, proof source, strengths / gaps,
    recommendation rules, order and caps, concurrency helper (17 unit tests).
  - Core `readinessApi.test.js` — `/api/readiness` with fake AIServices and InterviewService: three careers end to end,
    `?roleId=`, missing parts, other users' data, no selected careers, AIServices down, InterviewService down, a career
    no longer matched, auth (8).
  - GW `readinessRoute.test.js` — proxy to Core with the token and query, long AI timeout for `GET /api/readiness`
    only, `/health` entry (4).
- **Changed tests:** Interview `test_interview.py` — 2 new summary tests (`byRole` averages the last 3 of that role
  only, legacy and other users' interviews excluded; `history` is the last 20, oldest first).
- **Measured:** `/api/readiness` with 3 selected careers against stub services (40 ms per match detail): 97 ms end to
  end (56–79 ms inside Core across the test's requests); at most 3 match-detail requests at once.
- **Example (stub user, numbers only):** career 1 readiness 58 (proof 64, match 72, interview 56, learning 25);
  career 2 53 (proof 50, match 92, interview 0, learning 100 not needed); career 3 6 (match 30, others 0);
  InterviewService down → career 1 44; AIServices down → all readiness `null`.
- **Manual checks:** none; the dashboard page is Part 3 (not built yet).
- **One-off failure:** during development, one full Gateway run had 1 failure in `errorReporting.test.js` (the failing
  test name was not recorded); the file passed on its own and in two full reruns, and in the recorded run (101/101).
  Not caused by this change (the readiness files do not touch error reporting); treated as timing-dependent.
- **Problems found by testing, with their fixes:** a selected career that is no longer in the matches got the note
  "Career matching is temporarily unavailable" (now a separate `gone` case: "This career is no longer in your
  matches."); one expected value in the API test was mis-calculated (87 instead of 85.35 → 85; the test was corrected,
  not the code).

## Module 9 Parts 3–4 — Career Readiness page, My Skills career sections, AI limits flag, layout and chart fixes (recorded)

**Date:** 2026-12-05 · branch `feature/module9-readiness`, commits `d503a24`, `37fb227`, `37a379c` (and the frontend /
My Skills work between `dd84b5b` and them) + 5 uncommitted changes on `37a379c` (InterviewService summary history
`sessionId` / `difficulty` / `mode`, docs) · test run `2026-12-05T155113-37a379c` (all suites) — **FAIL** (5 AIServices
tests, see below).

- **Change (summary; details in `docs/modules/module9_readiness.md`):**
  - Career Readiness page `/career-readiness` (career chips, gauge, four component bars with status / action / detail,
    next steps, strengths and gaps, top matches, learning progress, interview performance, widget-level errors, refresh
    on open / focus / tab return) and the dashboard "Career readiness" card (top row, next to CV Status).
  - My Skills (Skill Verification): "Required for" / "Optional for" badges; career filter with a status line and
    sections Missing / Not yet verified / Proven in role assessment / Verified / Optional / Other (collapsed); either-or
    (any-of) requirements counted once (other held options shown as an "alternative" note); a requirement held only
    through a related skill counts as missing; role-assessment result per skill (outlined badge, "Verify for a full
    badge"); green empty states; held-skill rule (only current profile skills count; a removed skill with a strong role
    result stays Missing with a note and "Add to my skills" → `POST /api/profile/skills`, `skills.manual` only on click).
  - Readiness: "Verify X" skipped for skills strong in the career's latest role assessment; strengths only held skills,
    no skill in both strengths and gaps; proof detail note when the profile changed after the assessment (score
    unchanged; `Profile.skillsChangedAt`).
  - `AI_LIMITS_ENABLED` (AIServices; InterviewService alias): false skips the per-user daily quota and the local per-key
    daily counter; per-minute pacing stays; one startup warning.
  - Layout: the top bar is sticky in the normal layout (`--topbar-height`), page `pt-16` hacks removed; interview
    self-view layer 45.
  - Shared `InterviewHistoryChart` on the Mock Interview and Career Readiness pages (x = interview number, so same-day
    interviews no longer share a category and the tooltip matches the point; Karachi date and time; click opens the
    report; career filter; dashed average line).
- **Automated tests (this run):** AI **744 passed, 5 failed**, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed;
  Interview 114 passed, 2 deselected; Core 402 (30 suites); Gateway 101 (13 suites); frontend 345 (69 node + 276 Vitest).
- **New test files:**
  - FE `pages/readiness/CareerReadinessPage.spec.jsx` — page widgets, selector, statuses and actions, null readiness,
    widget errors, refetch on focus / visibility, "Add to my skills" on a gap, proof note.
  - FE `components/readiness/ReadinessCard.spec.jsx` — dashboard card states (loading, ready, no careers, null, error).
  - FE `pages/skillVerification/MySkillsCareers.spec.jsx` — badges, career sections, counts, any-of groups, proven vs
    not yet verified, green empty states, collapse, held-skill rule and "Add to my skills".
  - FE `components/AppLayout.spec.jsx` — sticky top bar before the content, one CSS variable, no page top-padding hacks.
  - FE `components/interview/InterviewHistoryChart.spec.jsx` — unique x keys for same-day interviews, tooltip values and
    Karachi time, click → report, filters, average line and note, both pages use it.
  - Core `skillNeeds.test.js` — `neededFor`, `missingRequired`, `requirements`, per-career `roleAssessment`, role result
    per skill (most recent wins, verified unaffected), matching unavailable.
- **Changed tests:** Core `readiness.test.js` (rec skip for strong skills, held-skill strengths / gaps, proof note),
  `readinessApi.test.js` (removed skill with strong result, `POST /api/profile/skills`, SQL partial now a gap only); AI
  `test_llm.py` (flag on / off, startup warning); Interview `test_interview.py` (alias, per-key daily counter off with the
  limits, summary `history` with `sessionId` / `difficulty` / `mode`); FE `pages/interview` and readiness specs use the
  shared chart.
- **Manual checks:** "Route not found" on the Career Readiness page during development: the API Gateway had not been
  restarted after Part 2 (the `/api/readiness` route is registered at start-up); after a restart the page loaded.
  Other browser checks not recorded.
- **Problems found by testing, with their fixes:**
  - **Fixed (this run's 5 AIServices failures):** both local `.env` files set `AI_LIMITS_ENABLED=false`; only `test_llm.py`
    forces the flag on, so five tests that expect daily-quota or per-key daily refusals see the limits off
    (`test_learning_enrich.py::test_the_automatic_retry_does_not_use_the_users_daily_quota`,
    `test_quiz.py::test_global_limits_are_counted_per_profile_with_the_same_values`,
    `test_quiz_fallbacks.py::test_a_retry_is_a_fresh_request_and_grading_still_uses_the_cache`,
    `test_quiz_grading.py::test_automatic_retry_is_not_counted_against_the_user_quota`,
    `test_quiz_grading.py::test_every_profile_reads_the_same_limit_settings_with_separate_counters`). A test-isolation
    gap from the flag, not a product fault. Fix: an autouse fixture forces the limits on for every test
    (AIServices `tests/conftest.py::ai_limits_on_by_default`: `AI_LIMITS_ENABLED=True`; InterviewService
    `tests/conftest.py::interview_limits_on_by_default`: `AI_LIMITS_ENABLED` and `INTERVIEW_LIMITS_ENABLED` True); flag
    tests set it themselves. Re-run 2026-12-05 with both local `.env` files still set to false: the 5 tests and
    `test_llm.py` 39 passed; InterviewService limit tests (`-k "limit or quota"`) 5 passed. Full suites not re-run.
  - Same-day interviews shared one x category, so the tooltip showed another point's value (shared chart, x = number).
  - Content hidden under the fixed top bar on pages without `pt-16` (sticky bar in the layout).
  - A skill removed from the profile still counted through an old role assessment (held-skill rule).
  - A held skill could be both a strength and a gap (strengths exclude gap skills).
  - Duplicate `ROLE_LABELS` export broke three spec files; Python edit scripts turned `\b` into backspace characters in
    one regex (fixed with exact edits).

## Consistency audit and fixes (2026-12-05) (recorded)

**Date:** 2026-12-05 · branch `data/curated-groups-v2`, commits `e956fa4`, `2736e67` (curated data and preview diff),
`f72e01d` (audit), `d26ca3d` (batch 1), `874c2f7`, `0aac528` (git rules), `5fda4f7`, `3bca3fa` (batch 2), `bf72503`
(batch 3), `5d12c7d` (batch 4) · test run `2026-12-05T194632-5d12c7d` (all suites, clean tree) — **PASS**.

- **Curated career data v1.1.0:** wider either-or groups (Frontend React / Angular / Vue.js; Full-Stack framework,
  backend language, database and cloud groups; DevOps cloud; Data Engineer PostgreSQL / MySQL; Backend Kafka /
  RabbitMQ), Cloud Engineer Amazon EC2 / S3 optional (team decision); built with the existing pipeline (unchanged
  requirements kept as before), validator OK, evaluation in a dropped sandbox database unchanged (production scoring:
  old 8 top-3 / top-5 7/7 · 7/7, chef 0 %, new 6 6/6 · 6/6, test CVs 10/10 · 10/10, background check pass); published
  by the admin. The build sources (`AIServices/data/curated/build/`) are now tracked.
- **Taxonomy preview diff:** a role now counts as changed when a requirement's options or its required / optional flag
  change with the same key ("Requirement options changed", "Required ↔ optional changed"); before, the v1.1.0 preview
  showed 0 changes.
- **Audit:** `docs/audit/consistency_audit_2026-12-05.md`, 24 findings (2 critical, 6 high, 10 medium, 6 low).
  - Batch 1 (user-deletion cascade across all services): **C1, C2, H2** fixed.
  - Batch 2 (one shared requirement rule for readiness, My Skills and learning paths; "Needs practice" follow-up):
    **H1, H3, H4, M2** fixed.
  - Batch 3 (AIServices LLM robustness, timezone-aware datetimes, Asia/Karachi day for per-user limits with reset times
    in Pakistan time): **H5, H6, M1** fixed.
  - Batch 4 (config, dead code, error formats, docs): **M5, M6, M7, M8, M9, M10, L1, L2, L3, L4, L5** fixed (M10 as a
    list in `docs/audit/srs_sds_corrections.md` for a manual update; L1 checked, no user impact).
  - **Left open (need a real behaviour change):** **M3** — role assessments would need the career-data version stored
    and a "taken before the data changed" note; **M4** — "held" skills come from two stores that can lag after a profile
    edit (architecture change); **L6** — marking retired careers on the Learning Paths list needs one matching call per
    path.
- **Automated tests (this run):** AI 764 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 117
  passed, 2 deselected; Core 415 (33 suites); Gateway 101 (13 suites); frontend 353 (69 node + 284 Vitest).
- **New test files:** Core `userDeletion.test.js`, `requirementConsistency.test.js`, `adminSystemHealth.test.js`;
  AI `test_user_data_deletion.py`, `test_timezones.py`, `test_error_format.py`; FE
  `components/interview/InterviewHistoryChart.spec.jsx` (earlier in this branch); further tests added to existing files
  (listed in TEST_CATALOG, section "Consistency audit fixes").
- **Problems found by testing, with their fixes:**
  - Five AIServices quota tests failed when the local `.env` set `AI_LIMITS_ENABLED=false` (autouse fixtures now force
    the limits on in both test suites).
  - `adminLogs.test.js` failed 4 tests once, only while the Core and AIServices suites ran at the same time against the
    shared MongoDB; it passed alone, in both orders with the new test, and in every full run since (including this one).
    Not a product fault; the suites should not be run in parallel.
  - The Core `models/` folder was hidden by a generic `.gitignore` rule (a new model was nearly left out of a commit);
    the rule now names the AI model folders only.
  - Git treated the evaluation CV PDFs as text (line-ending conversion on checkout); `.gitattributes` marks binaries.
- **Manual checks:** not recorded in this round (the admin published curated v1.1.0 after the preview showed the
  expected changes).

## Module 10 batch 2 — safe Configuration page (2026-12-05) (recorded)

**Date:** 2026-12-05 · branch `feature/module10-admin-complete`, commit "feat(admin): module 10 batch 2 - safe
configuration page" (on top of `a086216`) · test run `2026-12-05T212347-a086216` (all suites, with the batch 2 changes
uncommitted) — **PASS**.

- **What changed:** an admin Configuration page (`/admin/config`, replaces the "soon" nav item) for 11 settings only:
  readiness weights (each 0–60, sum 100), quiz pass mark (50–90), career-match related threshold (0.60–0.85), interview
  topic minutes standard / deep (2–10), interviews per user per day (1–10), voice mode, camera presence. Defaults are
  the values in code before (40/20/25/15, 70, 0.73, 4/6, 3, on, on). Source of truth: Core `systemconfigs`; versions in
  `configversions`; AdminLog for every save / revert / reset. AIServices and InterviewService read
  `GET /internal/settings` (X-Internal-Key), cached about 60 s, defaults when Core is down or a value is invalid.
- **Camera presence off** reuses the existing path of a user without camera data (no visual numbers recorded, Confidence
  without Presence); no new scoring rule.
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 126
  passed, 2 deselected; Core 432 (35 suites); Gateway 101 (13 suites); frontend 374 (69 node + 305 Vitest).
  `npm run build` passed.
- **New test files:** Core `tests/adminSettings.test.js` (validation, versions, revert / reset, fallback, internal
  route); FE `pages/admin/AdminConfigPage.spec.jsx` (page, confirm, revert / reset). Tests added to existing files:
  Core `readinessApi.test.js`, `skillVerification.test.js`; AI `test_matching.py`; Interview `test_interview.py`; FE
  `InterviewVoice.spec.jsx` (listed in TEST_CATALOG, Module 10).
- **Problems found by testing, with their fixes:**
  - An existing test calls `levelFor` through `Array.map` (the index became the pass mark); a pass mark outside 50–90 now
    falls back to the default levels.
  - Three InterviewService assertions expected `config == {"blockPaste": …}`; updated for the new `cameraPresence` flag.
  - An existing AI test spy on `search_related` did not accept the new `related_threshold` argument; updated.
- **Manual checks:** not recorded.
- **Not done (listed):** the per-user interview AI quota (276 = 3 × 92 calls) still uses the code constant, not the
  configured interviews per day.

## Module 10 batch 3 — admin Interviews page (2026-12-05) (recorded)

**Date:** 2026-12-05 · branch `feature/module10-admin-complete`, commit "feat(admin): module 10 batch 3 - interview
sessions admin" (on top of `b4ad91f`) · test run `2026-12-05T215307-b4ad91f` (all suites, with the batch 3 changes
uncommitted) — **PASS**.

- **What changed:** the nav item "Interview Bank" (soon) became an "Interviews" page: overview, filtered and paginated
  sessions list, read-only session detail (AdminLog on every view), end a stuck interview (abandoned, no score) and
  reset a user's daily interview limit and interview AI quota for today (both confirmed, AdminLog). Data comes from
  new InterviewService internal routes, called only through Core admin routes.
- **Old question bank:** the Core interview-domain / question-bank routes, controller and models were removed (nothing
  else used them); their MongoDB collections, if any exist, were left as they are (not dropped). FR12.6 correction
  added to `docs/audit/srs_sds_corrections.md` (item 9).
- **Batch 2 follow-up:** the per-user interview AI quota is now interviews per day × 92 (276 with the default), with
  the same fallback to the defaults; `INTERVIEW_USER_DAILY_QUOTA` is no longer read (startup warning if set).
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 439 (36 suites); Gateway 101 (13 suites); frontend 380 (69 node + 311 Vitest).
  `npm run build` passed.
- **New test files:** Core `tests/adminInterviews.test.js`; FE `pages/admin/AdminInterviewsPage.spec.jsx`. Tests added
  to Interview `test_interview.py` (listed in TEST_CATALOG, Module 10).
- **Problems found by testing, with their fixes:**
  - A reset at the same instant as an interview's creation still counted that interview (`$gte`); the count now starts
    strictly after the reset time.
  - The stored interview report carried its prompt reference; the admin detail leaves it out.
  - Test fixtures that set the removed quota variable now set the quota function instead.
- **Manual checks:** not recorded.

## Admin dashboard — live Module Status and Quick Actions (2026-12-05) (recorded)

**Date:** 2026-12-05 · branch `feature/module10-admin-complete`, commit "fix(admin): live module status and quick
actions" (on top of `177c515`) · test run `2026-12-05T222924-177c515` (all suites, with the change uncommitted) —
**PASS**.

- **What changed (frontend only):** Module Status lists the ten modules by their current names. Each module's status
  comes from the existing health check (`GET /api/admin/system/health`): Active, Degraded (a service answering with
  errors, or a feature service down: CV Generator AI Assist, learning-path generation) or Unavailable (a service the
  module needs is down), with the reason on hover. The page no longer reads the hard-coded list from
  `/api/admin/system/status`. "Job Board" was removed: the scope document's ten modules do not include it. Quick
  Actions now come from one nav config (`components/admin/adminNav.js`) that the sidebar also uses, and the "Soon"
  item and the sidebar's unused "Soon" branch are gone.
- **Left as they are (backend; this change was limited to reading existing health data):** `GET /api/admin/system/status`
  still returns its old hard-coded `modules` map (the UI no longer uses it); the dashboard summary still sends
  `learningProgress` / `careerMatches` = `not_available` (not shown). The taxonomy preview's "not available" is real
  (no background-check result yet).
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 439 (36 suites); Gateway 101 (13 suites); frontend 388 (74 node + 314 Vitest).
  `npm run build` passed.
- **New test files:** FE `pages/admin/moduleStatus.test.js` (node). Tests added to `AdminModule10.spec.jsx`; nav checks
  in `AdminConfigPage.spec.jsx` and `AdminInterviewsPage.spec.jsx` now read `adminNav.js`.
- **Problems found by testing:** none.
- **Manual checks:** not recorded.

## Admin API — stale module status fields removed (2026-12-06) (recorded)

**Date:** 2026-12-06 · branch `feature/module10-admin-complete`, commit "chore(admin): remove stale module status
fields" (on top of `341d600`) · test run `2026-12-06T095511-341d600` (all suites, with the change uncommitted) —
**PASS**.

- **What changed:** `GET /api/admin/system/status` no longer returns the hard-coded `modules` map (version,
  environment, uptime and timestamp stay; per-module status comes from `/api/admin/system/health`). The dashboard
  summary no longer sends `learningProgress` / `careerMatches` = `not_available`. Before removing them, frontend,
  Gateway and tests were searched: nothing read them. The unused client call `adminService.getSystemStatus` and the
  dashboard tile's `not_available` branch were removed too.
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 440 (36 suites); Gateway 101 (13 suites); frontend 388 (74 node + 314 Vitest).
- **New test files:** none. Core `adminModule10.test.js`: new test "system status has no hard-coded module list", and
  the summary test checks the two fields are absent. FE `AdminModule10.spec.jsx`: checks the client no longer calls
  `/system/status`.
- **Problems found by testing:** none.
- **Manual checks:** not recorded.

## Admin sidebar — only the nav list scrolls; resizable width (2026-12-06) (recorded)

**Date:** 2026-12-06 · branch `feature/module10-admin-complete`, commits `acc37bb` "style(admin): scroll only the
sidebar nav list" and "feat(admin): resizable sidebar" (on top of `acc37bb`) · test run `2026-12-06T101247-acc37bb`
(all suites, resizable sidebar uncommitted) — **FAIL (Core, timeout; passed on re-run, see below)**.

- **What changed (frontend only):** the admin sidebar is a full-height sticky column; the logo and the user / sign-out
  area stay fixed and only the nav list scrolls. The sidebar can be resized by dragging its right edge or with the
  keyboard on the handle (arrows, Shift + arrow, Home / End); double-click resets. Width 200–400 px (default 256),
  remembered in this browser (`localStorage`); long nav labels are cut off with "…". Nav items, colours and
  behaviour unchanged.
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 422 passed, 18 failed (1 suite); Gateway 101 (13 suites); frontend 393 (74 node + 319
  Vitest). `npm run build` passed.
- **Core re-run (same code, right after):** 440 passed, 36 suites (run by hand, not recorded in `test-runs.md`).
- **New test files:** FE `components/admin/AdminLayout.spec.jsx` (5: default width and nav-only scrolling, drag with
  limits and remembered width, keyboard and double-click reset, bad saved value, helpers).
- **Problems found by testing:** `adminTaxonomy.test.js` failed all 18 tests because its `beforeAll` (start a local
  stub server, connect to the test database) exceeded Jest's 5 s hook timeout; it does not touch the sidebar and
  passed on the re-run. Treated as an intermittent slow start, not fixed in this change.
- **Manual checks:** headless Chrome, window 1280 × 600 (viewport 502 px), the built CSS on a copy of the sidebar
  markup, page scrolled 800 px: sidebar top 0, footer bottom 502, nav scrolls (618 px of content in 308 px). Dragging
  in the real app: not recorded.

## Core tests — hook timeout raised to fix slow-setup flakes (2026-12-06) (recorded)

**Date:** 2026-12-06 · branch `feature/module10-admin-complete`, commit "test(core): longer setup timeout for DB-backed
suites" (on top of `2498558`) · test run `2026-12-06T102617-2498558` (all suites, with the change uncommitted) —
**PASS**.

- **What changed (test infrastructure only):** hook timeout raised to fix slow-setup flakes. Core's Jest config
  (`CoreServices/package.json` → `jest.testTimeout`) is now 30 000 ms instead of Jest's 5 000 ms default, set once for
  every suite. Jest has no hook-only setting, so the same limit also applies to individual tests. No app code or test
  assertions changed.
- **Why:** suites that start a stub server and connect to the test database in `beforeAll` sometimes took over 5 s
  (`adminTaxonomy.test.js` in run `2026-12-06T101247-acc37bb`, 18 failures; `adminLogs.test.js` earlier), failing every
  test in the file.
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 440 (36 suites); Gateway 101 (13 suites); frontend 393 (74 node + 319 Vitest).
- **New test files:** none.
- **Problems found by testing:** none.
- **Manual checks:** not recorded.

## Email verification — Batch A, backend (2026-12-06) (recorded)

**Date:** 2026-12-06 · branch `feature/email-verification`, commit "feat(auth): email verification backend" (on top
of `ae5bcc7`) · test run `2026-12-06T111111-ae5bcc7` (all suites, with the change uncommitted) — **PASS**.

- **What changed (Core + Gateway; frontend is Batch B):**
  - User fields `emailVerified` (no schema default; register sets `false`), `emailVerifiedAt`, `verifiedVia`
    (code / legacy / admin / seed / reset), `pendingEmail`. Login and the auth middleware block only
    `emailVerified === false` (`403 EMAIL_NOT_VERIFIED`), so accounts without the field keep working.
  - New `email_verifications` collection (per user and purpose): 6-digit code stored as HMAC-SHA256 keyed with the new
    env variable `VERIFICATION_CODE_SECRET`; 10-minute expiry, 5 wrong tries void it, 60 s resend cooldown, 5 sends per
    hour, TTL purge. Core refuses to start without the secret (or with fewer than 32 characters); no fallback; the
    secret and codes are never logged.
  - Routes: `POST /api/auth/verify-email` (returns a token), `/resend-code` (same reply whether or not the account
    exists), `/email-change/verify`, `/email-change/resend`. Register returns 201 `verificationRequired` with no
    token; re-registering an unverified email updates name and password and sends a fresh code; verified and legacy
    accounts keep the 409. A password reset via the email link verifies the email (`verifiedVia` 'reset'). A profile
    email change waits in `pendingEmail` until its code is entered; the new address is checked again for duplicates.
  - Mail: existing nodemailer `emailService` and `EMAIL_*` variables; subject "Your Muqayyim verification code",
    plain text plus simple HTML.
  - Admin: `POST /api/admin/users/:id/verification/resend` (AdminLog RESEND_VERIFICATION) and `/verify` (MANUAL_VERIFY);
    the admin email edit and create-admin now run `validateEmail`; an admin email edit makes the user unverified and
    sends a code (an admin cannot change their own email there); seed and create-admin accounts are verified
    ('seed' / 'admin'); user list filter `verified`.
  - Migration `scripts/migrate_email_verified.js` (`--dry-run`): accounts without the field → verified, 'legacy';
    idempotent, counts only, deletes nothing.
  - Gateway: per-IP limiter `verifyEmail` (20 per 15 min; `RATE_LIMIT_VERIFY_MAX`, `RATE_LIMIT_VERIFY_WINDOW_MINUTES`)
    on the four verification routes.
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 464 (37 suites); Gateway 102 (13 suites); frontend 393 (74 node + 319 Vitest).
- **New test files:** Core `tests/emailVerification.test.js` (24). Changed: `authHardening.test.js` (its `createUser`
  helper marks the account verified and logs in for the token; register now returns no token; a parallel second
  registration of an unverified email is a re-register, 201); Gateway `rateLimit.test.js` (+1); `tests/helpers.js`
  sets a test-only `VERIFICATION_CODE_SECRET`.
- **Problems found by testing:** without the secret, register created the account before failing → the secret is now
  checked first (test asserts no account is created).
- **Manual checks:** migration `--dry-run` on the development database (`core_db`): 11 users in total, 11 without the
  field (would become 'legacy'), 0 verified, 0 waiting, 0 deleted; nothing changed. The real migration was not run.
  Sending a real email: not recorded.

## Email verification — Batch B, frontend and admin UI (2026-12-06) (recorded)

**Date:** 2026-12-06 · branch `feature/email-verification`, commit "feat(auth): email verification UI" (on top of
`93d2a21`) · test run `2026-12-06T115558-93d2a21` (all suites, with the change uncommitted) — **PASS**.

- **What changed (frontend):** new `/verify-email?email=…` page (one 6-digit field, paste works; Verify stores the
  token like login and opens the normal first page; Resend with a visible 60 s countdown and the 5-per-hour note;
  one message for a wrong, expired or used-up code, because the API does not say which or how many tries are left).
  Sign-up goes there on 201 `verificationRequired` (no token stored). Login's 403 `EMAIL_NOT_VERIFIED` opens it with
  the email filled in; the same code from any other call (an old token) signs out and opens it (`apiErrors.js` tells
  the two apart by the request URL). Email check errors (no mail server, disposable, format) show under the email
  field on sign-up and profile. Profile email change: "We sent a code to <new email>", code field, resend, cancel;
  the old email stays shown as current until verified. Admin Users: Verified / Unverified badge (tooltip: how it was
  verified, e.g. Legacy), verification filter, Resend code / Mark verified with a confirm for unverified users only.
- **Small backend additions:** `DELETE /api/auth/email-change` (cancel; open codes voided) — the Batch A API had no
  cancel; email check 400s now carry `field: 'email'` and a `code` (EMAIL_DOMAIN, EMAIL_DISPOSABLE, EMAIL_FORMAT,
  EMAIL_REJECTED, EMAIL_REQUIRED) on register, profile, create-admin and the admin email edit.
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 467 (38 suites); Gateway 102 (13 suites); frontend 422 (79 node + 343 Vitest).
  `npm run build` passed.
- **New test files:** FE `pages/VerifyEmailPage.spec.jsx` (6), `pages/AuthVerificationRedirects.spec.jsx` (4),
  `context/AuthContext.spec.jsx` (3), `pages/ProfileEmailChange.spec.jsx` (6),
  `pages/admin/AdminUsersVerification.spec.jsx` (5), `auth/verification.test.js` (4, node); Core
  `tests/emailCheckErrors.test.js` (2). Added: `services/apiErrors.test.js` (+1), Core `emailVerification.test.js`
  (+1, cancel).
- **Problems found by testing:** none.
- **Manual checks:** not recorded (no browser walkthrough and no real email sent).

## CV name capitalisation and current-scope branding (2026-12-06) (recorded)

**Date:** 2026-12-06 · branch `chore/branding-and-cv-names`, commit "chore: capitalise names in CV, update branding to
current scope" (on top of `d9f0610`) · test run `2026-12-06T123137-d9f0610` (all suites, with the change
uncommitted) — **PASS**.

- **CV names:** shared helper `frontend/src/utils/nameCase.js` (`capitaliseName`: split on spaces, hyphens and
  apostrophes, first letter of each part upper case, rest as typed, extra spaces collapsed). Used where the CV
  Generator shows or exports the name: `CvDocument.jsx` (one tree for the preview and the PDF), `pdfExport.jsx` (PDF
  author / title metadata and the download file name), `CVGeneratorPage.jsx` (default CV title). The stored profile
  name and the CV data are not changed. There is no DOCX export (PDF only).
- **Branding (text only):** `frontend/index.html` (title "MUQAYYIM — Smart CV Intelligence", meta description
  "AI-Powered CV Intelligence Platform"); `LoginPage.jsx` (hero "Your AI Career Guide", CV-only subtitle, 3 feature
  items → 6 covering the current modules); `RegisterPage.jsx` (CV-only subtitle, "Free to get started / No credit
  card required / Results in seconds"); `README.md` (title "AI-Powered CV Intelligence Platform" and the 30%-scope
  intro). New tagline "AI-Powered Career Guidance & Skill Assessment". Checked with no change needed: navbar logo,
  admin sidebar, dashboard, forgot / reset / verify pages, verification and reset emails, Gateway and service titles.
  There is no separate landing page (`/` opens login, whose left panel is the hero).
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 467 (38 suites); Gateway 102 (13 suites); frontend 429 (85 node + 344 Vitest).
  `npm run build` passed.
- **New test files:** FE `utils/nameCase.test.js` (6, node), `components/cvgen/CvNameCase.spec.jsx` (1). No existing
  test checked the old wording.
- **Problems found by testing:** none.
- **Manual checks:** not recorded.

## README refresh — current architecture (2026-12-06) (docs only)

**Date:** 2026-12-06 · branch `docs/readme-update`, commit "docs: update README to current architecture" (on top of
`cbfab6f`).

- **What changed:** `README.md` only — architecture (gateway :8080, Core :3000 with the React + Vite frontend :5174,
  AIServices :8000, InterviewService :8100, MongoDB `core_db` / `ai_db` / `interview_db`, FAISS role-skill index,
  Gemini key profiles by variable name), gateway route table, the 10 modules, setup / run steps, `.env.example`
  files (variable names only, no values), `run_all_tests` and the latest run's counts.
- **Automated tests:** not re-run (no code changed); the README quotes run `2026-12-06T123137-d9f0610` — PASS.
- **New test files:** none. **Problems found by testing:** none. **Manual checks:** not recorded.

## Clearer CV status labels (2026-12-06) (recorded)

**Date:** 2026-12-06 · branch `chore/cv-status-labels`, commit "chore(ui): clearer CV status labels" (on top of
`a63e017`) · test run `2026-12-06T125715-a63e017` (all suites, with the change uncommitted) — **PASS**.

- **What changed (display only; stored `cvStatus` values, routes and constants unchanged):** one shared map
  `CV_STATUS_TEXT` in `frontend/src/constants/cvStatus.js` with user and admin labels. 'verified' → "Confirmed by you"
  (dashboard badge and stepper, profile row, CV review step) and "Confirmed" on admin pages with the tooltip "User
  reviewed and saved the data extracted from their CV"; 'parsed' → "Ready to review". Dashboard hints: "Review and
  confirm your CV details" and "You confirmed your CV details and they're saved to your profile."; CV Parsing page
  toast and success text no longer say "parsed". Admin Users CV column uses the admin labels with the tooltip.
- **Admin dashboard:** it had no per-status CV tile — "CVs Parsed" counted parsed + verified. Renamed to "CVs Read"
  with "N Confirmed" (shared label and tooltip) underneath; for that the dashboard summary now also returns
  `confirmedCVs` (the already-computed `verifiedCVs` count). No other backend change.
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 134
  passed, 2 deselected; Core 467 (38 suites); Gateway 102 (13 suites); frontend 433 (85 node + 348 Vitest).
  `npm run build` passed.
- **New test files:** FE `components/CvStatusLabels.spec.jsx` (2). Added: `AdminUsersVerification.spec.jsx` (+1, CV
  column), `AdminModule10.spec.jsx` (+1, CV tile), Core `adminModule10.test.js` (summary has `confirmedCVs`). No
  existing test checked the old wording.
- **Problems found by testing:** none.
- **Manual checks:** not recorded.

## Interview difficulty choice removed — one standard level (2026-12-06) (recorded)

**Date:** 2026-12-06 · branch `chore/remove-interview-difficulty`, commit "feat(interview): remove difficulty choice,
single standard level" (on top of `a7c9bcb`) · test run `2026-12-06T143842-a7c9bcb` (all suites, with the change
uncommitted) — **PASS**.

- **Check before editing:** difficulty reached only the prompts (an `INTERVIEW` data block) and displayed metadata;
  scoring, timers, topic budgets and limits never read it, so the change went ahead.
- **What changed:** setup page has no difficulty selector; `POST /api/interview/sessions` takes `{roleId, mode}` — a
  `difficulty` from an old client is accepted (any value) and ignored, other unknown fields still 422; `/roles` no
  longer lists difficulties. No prompt receives a difficulty: questions are pitched at a job-ready candidate for the
  career, built on the career's skills from Core (the candidate's own option for any-of requirements). Prompt
  versions: `interview_questions` v8, `interview_answer_eval` v11, `interview_followup_eval` v10,
  `interview_next_question` v5, `interview_report` v7. New sessions store no difficulty; old sessions keep theirs in
  the database, but no response returns it (session views, history, Module 9 summary, admin list / detail) and no page
  shows it (setup resume card, history table, report header, history chart tooltip, admin detail). Core and Gateway
  unchanged.
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 137
  passed, 2 deselected; Core 467 (38 suites); Gateway 102 (13 suites); frontend 433 (85 node + 348 Vitest).
  `npm run build` passed.
- **New tests:** Interview `test_interview.py` +3 (`test_create_without_difficulty_one_standard_level_…`,
  `test_an_old_client_sending_difficulty_still_works_and_it_is_ignored`,
  `test_old_sessions_with_a_stored_difficulty_still_load_and_continue`). Updated: Interview prompt-version, history and
  admin-item assertions; FE `Interview.spec.jsx` (no selector, create without difficulty, resume card / history /
  report without it), `InterviewVoice.spec.jsx`, `InterviewHistoryChart.spec.jsx`, `AdminInterviewsPage.spec.jsx`.
- **Problems found by testing:** the new old-session test first failed with `KeyError: 'createdAt'` because its
  fixture lacked fields every real session has; the fixture was completed (no code change).
- **Manual checks:** not recorded (no live interview run with the real key after the prompt change).

## Interview paste blocking flag — INTERVIEW_BLOCK_PASTE (2026-12-07) (recorded)

**Date:** 2026-12-07 · branch `feature/interview-paste-flag` (created from `main` at `bd60711`), commit
"feat(interview): env flag to block pasting in answers" · test run `2026-12-07T080306-bd60711` (all suites, with the
change uncommitted) — **PASS**.

- **What changed:** `INTERVIEW_BLOCK_PASTE` (InterviewService `.env`, true / false) now defaults to **true** and is
  copied onto each new session (`blockPaste`); the session returns it as `config.blockPaste` (before: the live
  setting, default false). Old sessions without the field → false. The room blocks paste (keyboard and context menu)
  and drop in the answer box when it is true, with "Pasting is disabled during the interview — please type your
  answer."; blocked attempts per answer are sent as `pasteAttempts` (0–10000) and stored on the turn only when the
  session blocks paste. Admin Interviews detail shows "Paste blocked · Paste attempts: N" (or "Paste allowed") and
  per question "Paste attempts: N". Not in the candidate's views, not sent to the model, no scoring, timer or other
  behaviour change. Core and Gateway unchanged (Core's admin detail relay passes the new fields through).
- **Automated tests (this run):** AI 773 passed, 1 skipped, 7 deselected; AI slow 2 passed, 2 xfailed; Interview 141
  passed, 2 deselected; Core 467 (38 suites); Gateway 102 (13 suites); frontend 435 (85 node + 350 Vitest).
  `npm run build` passed.
- **New tests:** Interview `test_interview.py` +4 (`test_block_paste_is_copied_at_creation_…`,
  `test_blocked_paste_attempts_are_stored_on_the_turn_shown_to_admin_and_never_scored`,
  `test_with_paste_allowed_no_attempts_are_stored`, `test_old_sessions_without_block_paste_load_as_paste_allowed_…`);
  `conftest.py` pins `INTERVIEW_BLOCK_PASTE=True` (the default) whatever the local `.env` says. FE
  `Interview.spec.jsx`: the old paste test split into "allowed (flag false and old session)" and "blocked, counted,
  sent, typing works"; `AdminInterviewsPage.spec.jsx` +1 (paste attempts shown) and the detail test checks
  "Paste allowed". Updated: two Interview assertions that expected `blockPaste: False` (the old default).
- **Problems found by testing:** none.
- **Manual checks:** not recorded (no browser walkthrough).
