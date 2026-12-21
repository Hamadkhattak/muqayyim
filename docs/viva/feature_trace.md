# Viva feature trace

Each chain lists the request path: page → frontend service → Gateway → handler → service(s) → collection.

**Prefixes:**
- `FE` = `CoreServices/frontend/src`
- `CORE` = `CoreServices/backend`
- `AI` = `AIServices/backend/app`
- `INT` = `InterviewService/app`
- `GW` = `API Gateway/app.js`

**Request handling common to every feature:**
- **Gateway:** the Gateway (:8080) assigns the request ID, applies the global limit and size limits, and proxies the request. It does not verify JWTs.
- **Core (:3000) user routes:** checked by `CORE/middleware/auth.js:authMiddleware`.
- **Admin routes:** checked by `CORE/admin/middleware/adminMiddleware.js:adminAuthMiddleware`.
- **Core → AIServices (:8000) and InterviewService (:8100):** sent to `/internal/*` with `X-Internal-Key` and `X-User-Id`. The Gateway blocks `/internal` from outside (GW:108).

## Request paths by feature

1. **Register + email code**
   1. `FE/pages/RegisterPage.jsx`
   2. `FE/context/AuthContext.jsx:register`
   3. `FE/services/authService.js:register` → `POST /api/auth/register`
   4. GW:115 `limiters.register` → GW:218 core proxy
   5. `CORE/controllers/authController.js:register`, which calls `verificationSecret`, then `User.create`, then `services/emailVerification.js:issueCode`, which calls `utils/verificationEmail.js:sendVerificationCodeEmail`
   6. Collections: `users`, `email_verifications`
   7. The code is then submitted from `FE/pages/VerifyEmailPage.jsx` → `authService.verifyEmail` → `POST /api/auth/verify-email` (GW:119 `limiters.verifyEmail`) → `authController.verifyEmail`, which calls `checkCode` → `User.updateOne({emailVerified:true})` → `jwt.sign`. Resend: `POST /api/auth/resend-code` → `resendCode` → `issueCode`.

2. **Login + lockout**
   1. `FE/pages/LoginPage.jsx`
   2. `AuthContext.login` → `authService.login` → `POST /api/auth/login`
   3. GW:114 `limiters.login` → core proxy
   4. `authController.login`:
      - A wrong password runs an atomic `$inc` of `failedLoginAttempts`. When the count reaches the limit, it sets `lockUntil`, logs `utils/securityLog.js:logSecurityEvent`, and returns 423.
      - If `emailVerified === false`, it returns 403 `EMAIL_NOT_VERIFIED`.
      - On success, it resets the counters and calls `jwt.sign`.
   5. Collections: `users`, `security_events`

3. **CV upload / parse / confirm**
   1. `FE/pages/CVParsingPage.jsx` (`handleUpload` / parse / `handleSave`)
   2. `FE/services/cvService.js:uploadCV | parseCV | verifyCVData`
   3. `POST /api/cv/upload` (GW:120 `limiters.cvUpload`), `POST /api/cv/parse/:fileId`, `PUT /api/cv/verify`
   4. GW:226 AI proxy
   5. `AI/routes/cv_routes.py`:
      - `upload_cv` → `record_upload` (`cv_uploads`)
      - `parse_cv` → `services/cv_parser.py:parse_cv_file` → `nlp_extractor.extract_*` → `utils/parsed_normaliser.py:normalise_parsed` → `cv_parsed_data` → `schedule_parse_embedding`
      - `verify_cv_data` → `verify_rules.check_verified_data` → `cv_parsed_data` (`parsing_status` = verified)
   6. Each step calls `services/core_client.py:push_cv_status` → `PUT /internal/users/:id/cv-status` → `CORE/controllers/internalController.js:setUserCvStatus` (`users.cvStatus`)
   7. Import into the profile: `FE/components/profile/steps/Step2CVImport.jsx` → `cvService.getLatestCV` (`GET /api/cv/latest`) → `validation/cvImport.js:mapParsedCvToProfile` → `profileService.saveProfile` (`POST /api/profile/save`) → `profileController.upsertProfile` → `profiles`

4. **GitHub import**
   1. `FE/components/profile/steps/Step3GitHub.jsx`
   2. `profileService.fetchGitHub` → `POST /api/profile/github`
   3. GW:219 → `CORE/controllers/profileController.js:fetchGitHubRepos`
   4. `services/githubService.js:fetchUserRepos` (calls api.github.com), then `extractSkillsFromRepos`
   5. `Profile.findOneAndUpdate` (`githubData`) → `skillEmbeddingSync.syncSkillsIfChanged`
   6. Collection: `profiles`

5. **CV generator AI assist**
   1. `FE/pages/CVGeneratorPage.jsx` → `components/cvgen/CvAssist.jsx`
   2. `cvAssistService.assistRequest` → `aiService.cvAssist` → `POST /api/ai/cv-assist`
   3. GW:222 → `CORE/controllers/aiController.js:cvAssist` (consent check, then `cvSourceService.buildCvSource`)
   4. `services/aiLlmClient.js` → `POST /internal/llm/cv-assist`
   5. `AI/routes/llm_routes.py:cv_assist_route` → `services/cv_assist/service.py:assist`
   6. `llm/client.py:generate_json` (limits: `llm/limits.py`) → `cv_assist/truthfulness.py:check`
   7. Collections: `llm_cache`, `llm_limits`, `llm_usage`

6. **Career matching score**
   1. `FE/pages/CareerMatchesPage.jsx`
   2. `careerMatchService.getMatches | getMatch` → `GET /api/career-matches[/:professionId]`
   3. GW:221 → `CORE/controllers/careerMatchController.js:listMatches | getMatch` (`callAi`)
   4. `GET /internal/matching/matches[/:id]` → `AI/routes/matching_routes.py:list_matches | match_detail`
   5. `services/matching/service.py:get_matches` → `compute` → `scoring.py:score_profession` → `rank`
   6. Collections: `professions` + FAISS index (read), `career_matches` (cache)

7. **Learning path generation**
   1. `FE/pages/learning/GeneratePathDialog.jsx`
   2. `learningPathService.create` → `POST /api/learning-paths`
   3. GW:223 → `CORE/controllers/learningPathController.js:createPath` → `buildPath`
   4. `services/aiLearningClient.js:requestStructure` → `POST /internal/learning/structure` → `AI/routes/learning_routes.py:build_structure` → `services/learning/structure.py:build`
   5. `requestEnrichment` → `/internal/llm/learning-enrich` → `learning/enrich.py`
   6. `LearningPath.create`
   7. Collection: `learningpaths`

8. **Skill quiz start / submit / grade**
   1. `FE/pages/skillVerification/MySkillsTab.jsx` → `skillVerificationService.start` → `POST /api/skill-verification/quizzes` (GW: long AI timeout)
   2. `CORE/controllers/skillVerificationController.js:createQuiz` (`DAILY_LIMITS`) → `services/aiQuizClient.js:requestAssemble` → `POST /internal/quiz/assemble` → `AI/routes/quiz_routes.py:assemble_route` → `services/quiz/assemble.py:assemble` → `QuizAttempt.create`
   3. Submit: `FE/pages/skillVerification/QuizPage.jsx` → `skillVerificationService.submit` → `POST /api/skill-verification/quizzes/:id/submit` → `submitQuiz` → `gradeAttempt`
   4. `gradeAttempt` → `requestGrade` → `POST /internal/quiz/grade` → `quiz/grading.py:grade` (short answers via the LLM; `quiz_grades`)
   5. → `CORE/services/quizScoring.js:scoreAttempt` (MCQs scored in Core, pass mark from `adminSettings.quizPassMark`)
   6. Collection: `quizattempts`

9. **Role assessment**
   1. `FE/pages/skillVerification/RolesTab.jsx` → `skillVerificationService.start({mode:'role', professionId})`
   2. `createQuiz` → `createRoleQuiz`, which calls `careerMatchController.fetchMatch` and then `selectRoleSkills`
   3. `requestAssembleRole` → `POST /internal/quiz/assemble_role` → `quiz/role.py:assemble_role`
   4. On submit: `gradeAttempt` → `quizScoring.scoreRoleAttempt`
   5. Results: `FE/pages/skillVerification/RoleResults.jsx`
   6. Collection: `quizattempts`

10. **Interview start / answer turn / report**
    1. Start: `FE/pages/interview/InterviewPage.jsx` → `interviewService.create` → `POST /api/interview/sessions`
    2. GW:228 sends this straight to InterviewService (not through Core). JWT and consent are checked in `INT/middleware/auth.py` (`require_ai_consent`, using `/internal/users/:id/auth-state`).
    3. `INT/routes/interview.py:create_session` → `services/interview/sessions.py:create`
       - Daily limit and open-session check, then `allowed_role` (`core_client.get_interview_roles` → `/internal/users/:id/interview-roles`)
       - `generation.plan` (LLM) → `interview_sessions`
    4. Answer turn: `FE/pages/interview/InterviewRoomPage.jsx` → `interviewService.answerTurn` → `POST /api/interview/sessions/:id/questions/:idx/turns/:t/answer` → `answer_turn` → `sessions.answer_turn` → `_evaluate` → `generation.evaluate` → `_close` / `next_question`
    5. Report: `InterviewReportPage.jsx` / room → `interviewService.complete` → `POST …/complete` → `sessions.complete`, which runs `scoring.prompting_penalty`, `scoring.overall`, `confidence_breakdown`, `pace`, `presence_summary`, then `_write_report` (`generation.report`)

11. **Confidence score**
    1. Computed inside `sessions.complete` (item 10).
    2. `INT/services/interview/scoring.py:delivery`, `presence`, and the Language score from `question_language`, combined by `combine_confidence` and `confidence_breakdown`.
    3. Presence metrics come from the browser: `FE/pages/interview/visual` (on-device) sends them with the answer body.
    4. Stored on the `interview_sessions` report.

12. **Readiness score**
    1. `FE/pages/readiness/CareerReadinessPage.jsx` / `components/readiness/ReadinessCard.jsx`
    2. `readinessService.getReadiness` → `GET /api/readiness[?roleId]`
    3. GW:225 (long timeout) → `CORE/controllers/readinessController.js:getReadiness` (`ensureTargets`)
    4. It gathers five sources in parallel:
       - career matches (`fetchMatches` / `fetchMatch` → AIServices)
       - `interviewClient.getInterviewSummary` (`/internal/users/:id/interview-summary` → `sessions.summary_for`)
       - `profiles`
       - `quizattempts`
       - `learningpaths`
    5. `services/readiness.js`: `matchComponent`, `proofComponent`, `interviewComponent` and `learningComponent` → `readinessOf(weights = adminSettings.readinessWeights)` → `levelOf`

13. **Admin configuration save / revert**
    1. `FE/pages/admin/AdminConfigPage.jsx`
    2. `adminService.saveSettings | revertSettings` → `PUT /api/admin/settings` | `POST /api/admin/settings/revert`
    3. GW:229 → `CORE/admin/controllers/adminSettingsController.js:updateSettings | revertSettings`
    4. `CORE/services/adminSettings.js:saveSettings` (`validateChanges`; the weights must sum to 100) or `revertLatest` → `commit`
       - `commit` creates `ConfigVersion` (409 when the expected version is stale), runs `writeValues`, then `clearSettingsCache`
       - `done` writes the AdminLog entry
    5. Collections: `configversions`, `systemconfigs`, `adminlogs`
    6. AIServices and InterviewService read the settings through `GET /internal/settings` (`getInternalSettings`).

14. **Admin interview session view**
    1. `FE/pages/admin/AdminInterviewsPage.jsx` → `adminService.getInterviewSession` → `GET /api/admin/interviews/:id`
    2. `CORE/admin/controllers/adminInterviewSessionsController.js:getInterviewSession`
    3. `admin/services/adminServiceClient.js:interviewAdminDetail` → `GET /internal/admin/interviews/:id`
    4. `INT/routes/internal_admin.py:admin_detail` → `services/interview/admin.py:detail`
    5. Collection: `interview_sessions`
    6. Core then audit-logs `VIEW_INTERVIEW_SESSION` (`adminlogs`) and adds user names from `users`.

15. **Admin user delete**
    1. `FE/pages/admin/AdminUsersPage.jsx` → `adminService.deleteUser` → `DELETE /api/admin/users/:id`
    2. `CORE/admin/controllers/adminUserController.js:deleteUser`, which checks `isLastActiveAdmin`
    3. `CORE/services/userDeletion.js:deleteUserEverywhere`, in two parts:
       - `deleteCoreData` deletes from `users`, `profiles`, `generatedcvs`, `quizattempts` and `learningpaths`, and redacts `adminlogs`.
       - `deleteRemoteData` calls `DELETE` AI `/internal/users/:id/data` (`user_data.delete_user_data`: `cv_*`, `career_matches`, `llm_usage`) and INT `/internal/users/:id/interviews`. Any failure is queued in `pending_user_deletions`.
    4. Then `auditLog` `DELETE_USER`.

16. **Taxonomy publish / rollback**
    1. `FE/pages/admin/taxonomy/PreviewPublishTab.jsx` | `HistoryTab.jsx`
    2. `taxonomyService.publish | restore` → `POST /api/admin/taxonomy/jobs/:id/publish` | `/snapshots/:id/restore`
    3. GW:122–123 `taxonomyPublishLimiter`
    4. `CORE/admin/controllers/adminTaxonomyController.js:publishJob | restoreSnapshot` (`proxyJson` and the AdminLog entry)
    5. → `POST /internal/admin/taxonomy/...` → `AI/routes/taxonomy_routes.py:publish | restore`
    6. Publish: `services/taxonomy/publishing.py:start_publish` → `_publish`, which runs `snapshots.create_snapshot`, then `swap_in`, then the role-index rebuild, then `post_checks`; any failure runs `_roll_back`.
    7. Restore: `start_restore` → `_restore`.
    8. Collections: `import_jobs`, `taxonomy_locks`, `taxonomy_snapshots`, `restore_jobs`, `professions` + `role_skills.faiss`

## Where the numbers live

| Formula / limit | Values | File |
|---|---|---|
| Login lockout | 5 failed tries → 15 min lock (env `MAX_LOGIN_ATTEMPTS`, `LOCK_DURATION_MINUTES`) | `CORE/config/security.js` |
| Email code | 10-min TTL, 5 tries, 60 s resend cooldown, 5 sends/hour | `CORE/config/verification.js` |
| Gateway rate limits | login 10/15 min, register 10/h, verify 20/15 min, CV upload 20/h, taxonomy publish 5/15 min, global 600/15 min; body 1 MB, upload 6 MB | `API Gateway/config.js` |
| Career match score | 100 × Σcredit ÷ required skills (rounded to 0.1); matched 1.0, related 0.5, missing 0; related when similarity ≥ 0.73 (admin `matching.relatedThreshold`, 0.60–0.85); low-match note < 20 % | `AI/services/matching/scoring.py`, `AI/services/embeddings/matching_config.py` |
| Quiz levels / pass mark | Advanced ≥ 85, Intermediate ≥ 70 (verified), Developing ≥ 50; pass mark 70 (admin `quiz.passMark`, 50–90); weak subtopic < 60 | `CORE/services/quizScoring.js` |
| Quiz limits | 30 min (role 40); per day: full 3, practice 5, role 2; 3 grading retries; role ≤ 10 skills, ≥ min(15, 3 × skills) questions | `CORE/controllers/skillVerificationController.js` |
| Role assessment labels | strong ≥ 70, partial ≥ 50, else gap; 3 questions per skill = full coverage | `CORE/services/quizScoring.js` |
| Readiness | proof 40 %, match 20 %, interview 25 %, learning 15 % (admin-editable, must sum to 100); Job-ready ≥ 80, Almost ready ≥ 60, Developing ≥ 40; learning "not needed" when match ≥ 90; interview = average of the last 3 | `CORE/config/readiness.js`, `CORE/services/readiness.js`, `CORE/services/adminSettings.js` |
| Interview scoring | short answer (< 15 words) capped at 20; LLM score capped at 20 + 80 × covered ÷ expected; Communication = 60 % clarity + 40 % delivery; best pace 110–160 wpm; filler penalty 5 per 100 words (max 40); prompting penalty 5 per probe (max 15) | `INT/services/interview/scoring.py`, `INT/config/interview.py` |
| Confidence | 40 % Delivery + 40 % Presence + 20 % Language (65/35 without Presence); Delivery = 35 % pauses + 35 % silence + 20 % pace + 10 % fillers; Presence = 35 % attention + 25 % upright + 20 % face + 20 % head stability, needs ≥ 10 frames | `INT/config/interview.py` |
| Interview limits | 3 per day (admin `interview.maxPerDay`, 1–10); 120 s per main question, 90 s per follow-up (max 180 s); topic budget 4 min standard / 6 min deep (admin) | `INT/config/interview.py`, `CORE/services/adminSettings.js` |
| LLM limits | 20 calls per user per day; RPM 5, TPM 100 000, RPD 100 × fraction 0.8 | `AI/config/settings.py`, `AI/services/llm/limits.py` |
| Learning paths | 5 paths per user, 10 resources per module | `CORE/controllers/learningPathController.js` |
| Admin settings ranges/defaults | the `SETTINGS` list (min/max/default for each key) | `CORE/services/adminSettings.js` |
