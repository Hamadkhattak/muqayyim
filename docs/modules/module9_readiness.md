# Module 9 — Career Readiness Dashboard

Scope Module 9 (FE-1…FE-6) · SRS FR11.1–FR11.9 (Mockup M10) · branch `feature/module9-readiness`

## 1. Purpose

One page that answers "how ready am I for the careers I chose, and what should I do next?". It combines what the
other modules already know about the user: career matches (Module 5), learning paths (Module 6), skill and role
verification (Module 7) and mock interviews (Module 8). Readiness is shown **per selected career**: a career the
user chose in Career Matches (`Profile.targetRoles`). Module 9 stores no data of its own.

## 2. Where it lives

| Part | Location |
|---|---|
| Aggregator API `GET /api/readiness[?roleId=]` (auth required) | CoreServices `backend/routes/readinessRoutes.js`, `backend/controllers/readinessController.js` |
| Scoring and advice (pure functions) | CoreServices `backend/services/readiness.js` |
| All numbers (weights, levels, caps) | CoreServices `backend/config/readiness.js` |
| Interview data for Module 9 | InterviewService `GET /internal/users/{userId}/interview-summary` (`app/services/interview/sessions.py:summary_for`), adds `byRole` and `history`; Core client `services/interviewClient.js:getInterviewSummary` (5 s timeout) |
| Gateway | `API Gateway/app.js`: `/api/readiness` → Core, with the long AI timeout (`config.js:isLongAiRequest`), listed in `/health` |
| My Skills career data | CoreServices `backend/services/careerNeeds.js`, used by `skillVerificationController.js:listSkills` |
| Frontend | `src/pages/readiness/CareerReadinessPage.jsx`, `readinessRules.js`, `src/components/readiness/ReadinessCard.jsx`, `src/services/readinessService.js`; route `/career-readiness`; menu item "Career Readiness" in the Career group (`src/config/navigation.js`) |

Core is an **aggregator**, not a separate service. It calls AIServices (career matches) and InterviewService
(interview summary) over the existing internal APIs (`X-Internal-Key`). The user id comes only from the JWT.

## 3. Data sources

| Source | Used for |
|---|---|
| AIServices career matches: `fetchMatches` (ranked list) and `fetchMatch` (one career's detail, `members[].required` / `optional` rows) | match score, required / optional skills, missing skills, top matches |
| Core `QuizAttempt` with `mode: 'role'`, `status: 'graded'`: the latest one per `professionId` | proof (role assessment readiness), strengths ("strong") and gaps ("gap" / "partial") |
| Core `Profile.verifiedSkills` | proof when there is no role assessment; verified strengths with their level |
| Core `LearningPath` for the career (`progressOf`) | learning; pending modules |
| InterviewService `interview-summary`: `byRole` (count, last date, `avgLast3Total`, latest categories per `roleId`) and `history` (last 20, oldest first) | interview score, chart, latest scores |

Independent parts are fetched in parallel (`Promise.allSettled`); career details at most 3 at a time (`mapLimit`).

## 4. Readiness formula

**Readiness = 40 % skill proof + 20 % skill match + 25 % interview + 15 % learning**, rounded to a whole number.

| Component | Score (0–100) |
|---|---|
| Skill proof | The latest graded role assessment's `result.percent` (source `role_assessment`). Otherwise the share of the career's required skills that are verified by a skill quiz, joined on the skill key; any-of options count (source `verified_skills`). |
| Skill match | The career-match score from the list; if the career is not in the list, from its detail. |
| Interview | The mean total of the last 3 completed mock interviews **for that career** (`byRole.avgLast3Total`). |
| Learning | The learning path's progress (completed ÷ total modules). |

Each component has a status:

- **measured**: a real number from the user's own results.
- **not_started**: nothing yet, counted as 0 (no role assessment and no verified required skill, no learning path, no interview for the career).
- **not_needed**: learning only. There is no path and the match is ≥ `LEARNING_NO_GAP_MATCH` (90), so it counts as 100.
- **unavailable**: the source could not be reached.

Readiness is **null** ("Can't calculate right now", with the reason) when:

- match is unavailable, because AIServices is down; or
- the career is no longer in the user's matches; or
- proof is unavailable: there is no role assessment and the career's skills could not be loaded.

Readiness is never a misleading number. Interview unavailable (InterviewService down) counts as 0, with status `unavailable` and a note.

**Levels:** ≥ 80 Job-ready, 60–79 Almost ready, 40–59 Developing, < 40 Getting started.

All values (weights, levels, `LEARNING_NO_GAP_MATCH`, `INTERVIEW_LAST_N` = 3, `MAX_ROLES` = 10, caps) are in
`config/readiness.js`. The weights were set by hand. Since Module 10 batch 2 an admin can change the four weights on
the Configuration page (each 0–60, sum 100; `services/adminSettings.js`); the `config/readiness.js` values are the
defaults, and an invalid stored set falls back to them. Readiness is recalculated on read with the weights in use.

## 5. One requirement rule; strengths and gaps (selected career)

Readiness, My Skills and learning paths share ONE rule, `CoreServices/backend/services/requirementStatus.js`. Each
requirement of the career is evaluated once — an any-of group ("React / Angular / Vue.js") is one requirement — and a
skill counts as **held** only when it is in the user's **current** profile skills:

| Status | When |
|---|---|
| verified | an held option is verified by a skill quiz |
| proven | else an held option is "strong" in this career's latest role assessment |
| practice | else an held option is partial / gap in that role assessment ("Needs practice") |
| held | else an option is held |
| missing | no option held — also when only a **related** skill is held (shown as a hint, no credit) |

Other held options of a met requirement are an "alternative" note. A strong role result for an option that is not held
gives an "Add to my skills" action on a missing requirement (`POST /api/profile/skills`, adds to `skills.manual` only on
click) and a note only on a met one.

- **Strengths:** verified requirements (with level, also optional ones), held, then proven — by the option that meets
  them. A quiz-verified skill stays a strength even if weak in the role assessment (a note).
- **Gaps:** missing requirements (also related-only), then "Needs practice (x/y in {career} assessment)" with a Verify
  action. No skill is in both lists.

## 6. Recommendations

Rule-based, per requirement, in this order, **at most 5**:

1. **Learn X**, for a missing requirement (also related-only). **At most 2.** The button opens the learning path, or Career Matches to create one.
2. **Continue your learning path (c of t done)**, when the path is not complete.
3. **Verify X**, for a requirement that needs practice, then one that is held but not verified (a requirement proven strong in the role assessment gets none). **At most 2.** The button opens the skill quiz.
4. **Take the role assessment**, when there is none for the career.
5. **Practise an interview for {career}**, when there is no interview for the career. Otherwise, when the lowest latest category is below 50: **Practise an interview — focus on {category}**. This rule is skipped while interview results are unavailable.

With no selected career there is one recommendation: "Choose a career to work towards" (Career Matches).

## 7. Page and dashboard card

**`/career-readiness` (Career Readiness page)**

- **Career selector.** Chips for the selected careers, each with its readiness % and level. The default career is the server's `selectedRoleId` (the closest one). Choosing a chip fetches again with `?roleId=`.
- **Score.** A radial gauge (recharts) with the % and the level. Under it, the four component bars with:
  - the score;
  - the status text: "Not started" with an action button, "Not needed — no skill gaps", or "Unavailable";
  - a detail line, e.g. "from role assessment, 3 Dec", "avg of last 3 interviews (4 completed)", "1 of 4 modules".

  The line "How readiness is calculated: …" explains the weights; they come from the response (`weights`, the same
  values the score used).
- **Next steps.** The recommendations as cards, each with a button.
- **Strengths and gaps.** Two columns; verified strengths show level badges.
- **Top career matches.** The top 5, with score bars and a "Selected" badge.
- **Learning progress.** Each path with completed vs total and its next modules.
- **Interview performance.** The shared `InterviewHistoryChart` (also on the Mock Interview page): x = interview number,
  so same-day interviews are separate points; the tooltip shows date and time in Pakistan time; clicking a point opens
  the report; selected career by default with "Show all careers"; dashed average line. A line chart of the history (total, plus toggles for technical, communication, problem-solving and confidence), the latest scores, and the average for the selected career. With no interviews it shows an empty state with "Practise an interview".
- **No selected careers.** "Select a career in Career Matches to see how ready you are", with a button.

**Dashboard card** (`ReadinessCard`, in the top row next to the CV Status card): the closest career with its % and level,
the top recommendation with its button, and "View readiness dashboard". The card loads on its own. Its loading,
error ("Try again") and no-career states never affect the other cards.

## 8. Refresh (FR11.7)

"Real-time" is implemented as **refresh on open, on window focus and when the tab becomes visible again**, for the
career being shown. A background refresh never shows the loading screen. If it fails, the last good data stays on
screen. Every request recomputes from the current data; Core has no cache. Finishing a quiz, a module or an interview
in another tab therefore shows up when the user comes back. There are no push updates.

## 9. Error handling (FR11.9)

- **Whole request fails** (Core error, network): a message with "Try again".
- **Per widget**, from `sections` in the response:
  - `matches` unavailable: Top career matches and Strengths and gaps show a message inside the widget. Readiness is null with the reason.
  - `interviews` unavailable: the Interview performance widget shows a message. The interview bar says "Unavailable" with a note.

  The other widgets keep working: one failing part never fails the whole response.
- Messages never contain internal details. Core logs only a hash of the user id, counts and timings.

## 10. My Skills tab: careers (Skill Verification)

`GET /api/skill-verification/skills` also returns:

- per skill, `neededFor: [{ professionId, title, kind: required | optional }]` for the **selected** careers, and
  `roleAssessment` (the most recent graded role assessment that included the skill; shown only, never verifies it);
- per career, `requirements` (each evaluated with the shared rule of §5: status, primary option, alternatives, notes,
  actions), `counts`, `missingRequired`, `roleAssessment` (that career's latest) and `learningPathId`;
- `matching: ok | unavailable`.

It uses the same career-detail rows and the same concurrency (≤ 3) as readiness. If AIServices is down or returns an
error for any career, there is no `neededFor` / `requirements`, `matching` is `unavailable`, and the page shows a note.

On the page, choosing a career in "Show skills for" shows a status line ("N required — ✅ verified · 🔷 proven · 🟡 not
yet verified · 🟠 needs practice · 🔴 missing", requirements counted once) and sections: Missing (Learn; "Add to my
skills" for a strong but removed skill; green "✓ No missing skills" when empty), Needs practice, Not yet verified
(green "✓ All required skills verified" when empty), Proven in role assessment, Verified, Optional for this career, and
"Other skills" (collapsed). "All skills" keeps the single list.

**Learning paths** use the same rule: a module whose requirement is met by another option shows "Already covered by
X"; a path is stale only when its own career's requirements changed (`snapshot.requirementsHash`).

## 11. Development flag: AI_LIMITS_ENABLED

`AI_LIMITS_ENABLED=false` (AIServices; default `true`) skips the per-user daily AI quota and the local per-key daily
counter for every AIServices feature. Per-minute pacing and all other checks stay on. InterviewService accepts the same
variable as an alias of `INTERVIEW_LIMITS_ENABLED`; either one `false` turns off:

- the 3 interviews per day;
- the per-user interview AI quota;
- the local per-key daily counter.

Both services log "AI limits disabled — development only" once at startup.

The flag does **not** cover CoreServices' own daily quiz limits (full 3, practice 5 per skill and role assessments 2 per
career, per Asia/Karachi day); those always apply. Per-user limits use the Pakistan day; the per-key AI counters use the
US Pacific day (Google's reset), and messages give both reset times in Pakistan time.

**For demos and production it must be `true` or removed.**

## 12. Known limitations

- No push updates: the page refreshes on open, focus and return, not while it is open and idle.
- Readiness makes no AI (LLM) calls and has no AI cost. It reuses stored results and career-match data. AIServices computes the career-match details (embeddings, no LLM).
- The weights (40 / 20 / 25 / 15) and the levels were set by hand. They are configurable in `config/readiness.js` but not yet validated with users.
- The My Skills tab requests one career detail per selected career on every load (at most 3 at a time).
- Interviews created before careers existed (no `roleId`) count in the totals but not per career.
- The dashboard is built for desktop web.

## 13. Traceability

| Scope / SRS | Implementation | Tests |
|---|---|---|
| FE-1 / FR11.1 — overall readiness score | `services/readiness.js` (`readinessOf`, `levelOf`, components), `readinessController.js`; page score widget, dashboard card | Core `readiness.test.js`, `readinessApi.test.js`; FE `CareerReadinessPage.spec.jsx`, `ReadinessCard.spec.jsx` |
| FE-2 / FR11.2 — strengths and gaps | `strengthsOf`, `gapsOf`; page Strengths and gaps; My Skills badges / missing box | Core `readiness.test.js`, `readinessApi.test.js`, `skillNeeds.test.js`; FE `CareerReadinessPage.spec.jsx`, `MySkillsCareers.spec.jsx` |
| FE-3 / FR11.3 — career matches with % | `topMatches` (top 5, selected flag); page Top career matches | Core `readinessApi.test.js`; FE `CareerReadinessPage.spec.jsx` |
| FE-4 / FR11.4 — learning progress | `learningComponent`, `learningPaths` (progress, pending); page Learning progress | Core `readiness.test.js`, `readinessApi.test.js`; FE `CareerReadinessPage.spec.jsx` |
| FE-5 / FR11.5 — interview history and trends | InterviewService `summary_for` (`byRole`, `history`); page Interview performance (line chart, toggles) | Interview `test_interview.py::test_summary_*`; Core `readinessApi.test.js`; FE `CareerReadinessPage.spec.jsx` |
| FE-6 / FR11.6 — next-step recommendations | `recommendationsOf` (order, max 5, max 2 per skill rule); page Next steps; dashboard card | Core `readiness.test.js`, `readinessApi.test.js`; FE `CareerReadinessPage.spec.jsx`, `ReadinessCard.spec.jsx` |
| FR11.7 — update with the latest saved activity | recompute per request; page refresh on open / focus / visibility | Core `readinessApi.test.js`; FE `CareerReadinessPage.spec.jsx` (refetch on focus / visibilitychange) |
| FR11.8 — navigation | "Career Readiness" in the Career menu group, `/career-readiness` route, "Back to dashboard", action buttons, dashboard card link | FE `CareerReadinessPage.spec.jsx` (action buttons navigate), `ReadinessCard.spec.jsx` (dashboard link); the menu item itself has no dedicated spec |
| FR11.9 — error messages | `sections` per widget; null readiness with reason; page and card error states with Try again | Core `readinessApi.test.js`; FE `CareerReadinessPage.spec.jsx`, `ReadinessCard.spec.jsx` |
| Gateway route | `/api/readiness` → Core, long AI timeout | GW `readinessRoute.test.js` |
| Development flag | `AI_LIMITS_ENABLED` (AIServices), alias in InterviewService | AI `test_llm.py::test_ai_limits_*`; Interview `test_interview.py::test_ai_limits_enabled_false_is_an_alias_*`, `::test_with_limits_off_*` |

## 14. SRS/SDS changes needed

- **Readiness per selected career.** FR11.1 says "an overall career readiness score". It is computed for each career the user selected; the closest one is shown first and on the dashboard.
- **Formula.** The FR11.1 business rule ("skills, learning progress, and interview performance") should state the formula: 40 % skill proof (role assessment or verified skills) + 20 % skill match + 25 % interview + 15 % learning, the levels, and the not_started / not_needed / unavailable rules.
- **Real-time updates.** FR11.7 ("update dashboard widgets in real-time") is implemented as recompute per request plus refresh on open, window focus and tab return; there are no push updates.
- **Architecture.** Readiness is a Core aggregator (CoreServices `/api/readiness`) over existing services, not a separate service. InterviewService exposes `byRole` and `history` in its internal summary.
- **Database.** The SDS (CON-13, technology table) still says PostgreSQL for user profiles and progress tracking. All of this is in MongoDB (`core_db`, `ai_db`, `interview_db`).
