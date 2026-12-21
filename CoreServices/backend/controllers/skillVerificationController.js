import crypto from 'crypto';
import mongoose from 'mongoose';
import LearningPath from '../models/LearningPath.js';
import Profile from '../models/Profile.js';
import QuizAttempt from '../models/QuizAttempt.js';
import User from '../models/User.js';
import { consentView, hasConsent } from './aiController.js';
import { fetchMatch, fetchMatches } from './careerMatchController.js';
import { ensureTargets } from '../services/targetRoles.js';
import { requestAssemble, requestAssembleRole, requestGrade } from '../services/aiQuizClient.js';
import { logError } from '../services/errorLogger.js';
import { correctDisplayIndex, isVerifiedLevel, scoreAttempt, scoreRoleAttempt } from '../services/quizScoring.js';
import { quizPassMark } from '../services/adminSettings.js';
import { mergedSkills } from '../services/skillEmbeddingSync.js';
import { careerNeeds } from '../services/careerNeeds.js';
import { evaluateRequirements, requirementContext, statusCounts } from '../services/requirementStatus.js';
import { answersSchema, createQuizSchema, parse, submitSchema } from '../validation/skillVerificationSchemas.js';
import { handleServerError } from '../utils/serverError.js';

// ─── Skill verification (Module 7) ───────────────────────────────────────────
// GET  /api/skill-verification/skills               every profile skill (all sources) + verified level / score,
//                                                    full and practice attempts left today, the in-progress attempt
// POST /api/skill-verification/quizzes              { skill, mode: full | practice, fromAttemptId? } → the attempt
//                                                    (an in-progress one for the skill is returned instead)
// GET  /api/skill-verification/quizzes/:id          the owner's attempt (answers only once graded)
// PUT  /api/skill-verification/quizzes/:id/answers  { answers: [{ questionId, choice? | text? }] } autosave
// POST /api/skill-verification/quizzes/:id/submit   { answers? } → graded (200) or still grading (202)
//
// Every endpoint needs auth and the current AI consent. The user id comes only from the verified JWT.
// Questions come from AIServices WITH their answers; they never leave the server before the attempt is graded.
// Limits per user, skill and Asia/Karachi day: full 3, practice 5, counted separately; an attempt is counted when it is
// created (a failed build is never created, so it does not count); expired attempts count. 30 minutes per attempt,
// 30 s grace for the submit; a stale in-progress attempt is expired lazily on any read.
// Scoring is done here (services/quizScoring.js); short answers are graded by AIServices. A failed grading leaves the
// attempt "grading" and retries in the background (automatic_retry: not counted against the user's AI quota), up to
// MAX_GRADING_RETRIES times with backoff; then it stays "grading" with a clear message.
// Only a FULL quiz with level Advanced / Intermediate writes Profile.verifiedSkills, keeping the best score.
//
// Role assessment (Part 4b): GET /api/skill-verification/roles lists the career matches with the latest readiness and
// role attempts left; POST /quizzes { mode: "role", professionId } builds 3 MCQ per skill for up to 10 of the role's
// requirements (required rows first, then optional, in match order; an any-of requirement uses the option the user
// holds, else the first), 40 minutes, 2 per role and day, one in progress per role (skillKey "role:<professionId>").
// Scored instantly on submit (no AI): readiness %, per skill strong / partial / gap and held / missing. It never
// changes verifiedSkills or levels.

export const QUIZ_MINUTES = 30;
export const ROLE_MINUTES = 40;
export const MAX_ROLE_SKILLS = 10;
// A role assessment needs at least 15 questions (or 3 per chosen skill when fewer than 5 skills were chosen).
export const MIN_ROLE_QUESTIONS = 15;
export const minRoleQuestions = (skillCount) => Math.min(MIN_ROLE_QUESTIONS, 3 * skillCount);
// Answers per request: a skill quiz has 20 questions, a role assessment up to 30.
const MAX_ANSWERS = { full: 20, practice: 20, role: 30 };
export const GRACE_MS = 30 * 1000;
export const DAILY_LIMITS = { full: 3, practice: 5, role: 2 };
export const MAX_GRADING_RETRIES = 3;
export const MAX_WEAK_FOR_PRACTICE = 5;
const KARACHI_OFFSET_MS = 5 * 60 * 60 * 1000; // UTC+5, no daylight saving
const DAY_MS = 24 * 60 * 60 * 1000;
const EMPTY_FEEDBACK = 'No answer was given.';
const GRADING_PENDING = 'Your answers are saved. We are still grading your written answers and will finish '
  + 'automatically: please check back in a few minutes.';
const GRADING_STUCK = 'We could not grade your written answers yet. Your answers are saved and nothing is lost: '
  + 'please check back later.';

// AIServices error code → [status, code, user message]. Internal details never reach the user.
const UNAVAILABLE = [503, 'QUIZ_UNAVAILABLE', 'Skill quizzes are temporarily unavailable. Please try again shortly.'];
const AI_ERRORS = {
  ASSESSMENT_KEY_MISSING: [503, 'QUIZ_UNAVAILABLE', 'Skill quizzes are not available right now. Please try again later.'],
  LLM_DISABLED: [503, 'QUIZ_UNAVAILABLE', 'Skill quizzes are not available right now. Please try again later.'],
  QUIZ_GENERATION_FAILED: [502, 'QUIZ_GENERATION_FAILED',
    'We could not create your quiz right now. Please try again in a moment; this try was not counted.'],
  QUIZ_GRADING_FAILED: [502, 'QUIZ_GRADING_FAILED', 'We could not grade your written answers right now.'],
  LLM_RATE_LIMITED: [429, 'QUIZ_BUSY', 'Skill quizzes are busy right now. Please try again in a minute.'],
  LLM_QUOTA_EXCEEDED: [429, 'AI_DAILY_LIMIT', "You have used today's AI limit. It resets at 12:00 AM Pakistan time."],
  VALIDATION_ERROR: [422, 'SKILL_NOT_QUIZZABLE', 'A quiz cannot be made for this skill.'],
};

export const skillKeyOf = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase();

/** Start of the current Asia/Karachi calendar day, as a UTC Date. */
export const karachiDayStart = (now = new Date()) =>
  new Date(Math.floor((now.getTime() + KARACHI_OFFSET_MS) / DAY_MS) * DAY_MS - KARACHI_OFFSET_MS);

const guarded = (message, handler) => async (req, res) => {
  try {
    return await handler(req, res);
  } catch (error) {
    return handleServerError(res, req, error, { module: 'skill-verification', message });
  }
};

const validationError = (res, errors) => res.status(400).json({ success: false, code: 'VALIDATION_ERROR',
  message: errors[0]?.message || 'Invalid request.', errors });
const notFound = (res) => res.status(404).json({ success: false, code: 'QUIZ_NOT_FOUND', message: 'Quiz not found.' });

const withConsent = (handler) => async (req, res) => {
  const user = await User.findById(req.user.userId).select('aiConsent').lean();
  if (!hasConsent(user)) {
    return res.status(403).json({ success: false, code: 'AI_CONSENT_REQUIRED',
      message: 'Please agree to the AI processing notice to use skill quizzes.', data: consentView(user) });
  }
  return handler(req, res);
};

const aiFailure = async (res, req, code, retryAfter) => {
  const [status, userCode, message] = AI_ERRORS[code] || UNAVAILABLE;
  await logError({ level: 'warning', module: 'skill-verification', errorType: `AI_${code || 'UNREACHABLE'}`.slice(0, 60),
    message: `AIServices quiz call failed: ${code || 'unreachable'}`, req });
  if (status === 429 && retryAfter) res.set('Retry-After', String(retryAfter));
  return res.status(status).json({ success: false, code: userCode, message });
};

// Lazy expiry: an in-progress attempt past its time and the grace period is expired (it still counts for the day).
const expireStale = (filter) => QuizAttempt.updateMany(
  { ...filter, status: 'in_progress', expiresAt: { $lt: new Date(Date.now() - GRACE_MS) } }, { $set: { status: 'expired' } });

const ownAttempt = async (req) => {
  if (!mongoose.isValidObjectId(req.params.id)) return null;
  await expireStale({ _id: req.params.id, userId: req.user.userId });
  return QuizAttempt.findOne({ _id: req.params.id, userId: req.user.userId });
};

// ── views ───────────────────────────────────────────────────────────────────
const publicQuestion = (q, graded, pq) => {
  const out = { id: q.id, slot: q.slot, type: q.type, difficulty: q.difficulty, weight: q.weight, subtopic: q.subtopic,
    stem: q.stem, ...(q.skill ? { skill: q.skill } : {}) };
  if (q.type === 'mcq') out.options = q.order.map((i) => q.options[i]);
  if (!graded) return out; // never an answer, key point or explanation before grading
  out.explanation = q.explanation;
  if (q.type === 'mcq') out.correctIndex = correctDisplayIndex(q);
  else out.keyPoints = q.keyPoints;
  if (pq) {
    out.result = { earned: pq.earned, max: pq.max, ...(q.type === 'mcq' ? { correct: pq.correct }
      : { score: pq.score, covered: pq.covered, total: pq.total, coveredKeyPoints: pq.coveredKeyPoints, feedback: pq.feedback }) };
  }
  return out;
};

export const view = (doc) => {
  const a = doc.toObject ? doc.toObject() : doc;
  const graded = a.status === 'graded';
  const pqOf = new Map((a.result?.perQuestion || []).map((p) => [p.questionId, p]));
  return {
    id: String(a._id), skill: a.skill, mode: a.mode, status: a.status, subtopics: a.subtopics,
    fromAttemptId: a.fromAttemptId ? String(a.fromAttemptId) : undefined,
    ...(a.mode === 'role' ? { professionId: a.professionId, roleTitle: a.roleTitle,
      skills: (a.skills || []).map(({ skill, requirement, held, matchStatus }) => ({ skill, requirement, held, matchStatus })) } : {}),
    startedAt: a.startedAt, expiresAt: a.expiresAt, graceSeconds: GRACE_MS / 1000, serverTime: new Date(),
    submittedAt: a.submittedAt, gradedAt: a.gradedAt,
    questions: a.questions.map((q) => publicQuestion(q, graded, pqOf.get(q.id))),
    answers: a.answers.map(({ questionId, choice, text }) => ({ questionId, choice, text })),
    ...(graded ? { result: { earned: a.result.earned, total: a.result.total, percent: a.result.percent,
      level: a.result.level, bySubtopic: a.result.bySubtopic, weakSubtopics: a.result.weakSubtopics,
      // The verdict from the backend level table (audit L3): the page no longer re-derives it from its own threshold.
      ...(a.mode === 'full' ? { verified: isVerifiedLevel(a.result.level), ...(a.result.passMark ? { passMark: a.result.passMark } : {}) } : {}),
      ...(a.mode === 'role' ? { readiness: a.result.percent, bySkill: a.result.bySkill } : {}) } } : {}),
    ...(a.status === 'grading' ? { message: a.gradingError?.message || GRADING_PENDING } : {}),
  };
};

// ── helpers ─────────────────────────────────────────────────────────────────
const shuffle = (n) => {
  const order = [...Array(n).keys()];
  for (let i = n - 1; i > 0; i -= 1) {
    const j = crypto.randomInt(i + 1);
    [order[i], order[j]] = [order[j], order[i]];
  }
  return order;
};

const fromAi = (q) => ({
  id: q.id, slot: q.slot, ...(q.skill ? { skill: q.skill } : {}), batch: q.batch, type: q.type, difficulty: q.difficulty, weight: q.weight, subtopic: q.subtopic,
  stem: q.stem, explanation: q.explanation || '', promptRef: q.prompt_ref || '',
  ...(q.type === 'mcq' ? { options: q.options, correctIndex: q.correct_index, order: shuffle(q.options.length) }
    : { keyPoints: q.key_points }),
});

// Sub-topics of the skill's learning-path module (the most recently updated path that has them).
const hintSubtopics = async (userId, key) => {
  const paths = await LearningPath.find({ userId }).sort({ updatedAt: -1 }).select('modules.skill modules.subtopics').lean();
  for (const p of paths) {
    const m = (p.modules || []).find((x) => skillKeyOf(x.skill) === key && x.subtopics?.length);
    if (m) return m.subtopics;
  }
  return undefined;
};

const countsToday = async (userId) => {
  const rows = await QuizAttempt.aggregate([
    { $match: { userId: new mongoose.Types.ObjectId(String(userId)), startedAt: { $gte: karachiDayStart() } } },
    { $group: { _id: { skillKey: '$skillKey', mode: '$mode' }, n: { $sum: 1 } } },
  ]);
  const out = new Map();
  for (const r of rows) out.set(`${r._id.skillKey}|${r._id.mode}`, r.n);
  return (key, mode) => out.get(`${key}|${mode}`) || 0;
};

/** Merge answer items into the attempt's answers; returns errors for unknown questions or the wrong answer kind. */
const mergeAnswers = (attempt, items = []) => {
  const byId = new Map(attempt.questions.map((q) => [q.id, q]));
  const errors = [];
  const now = new Date();
  for (const item of items) {
    const q = byId.get(item.questionId);
    if (!q) { errors.push({ field: 'answers', message: 'Unknown question.' }); continue; }
    if (q.type === 'mcq' && item.text !== undefined) { errors.push({ field: 'answers', message: 'Choose an option for a multiple-choice question.' }); continue; }
    if (q.type === 'short' && item.choice !== undefined && item.choice !== null) { errors.push({ field: 'answers', message: 'Write a short answer for this question.' }); continue; }
    const answer = q.type === 'mcq' ? { questionId: q.id, choice: item.choice ?? null, text: '', savedAt: now }
      : { questionId: q.id, choice: null, text: item.text ?? '', savedAt: now };
    const i = attempt.answers.findIndex((a) => a.questionId === q.id);
    if (i >= 0) attempt.answers.set(i, answer);
    else attempt.answers.push(answer);
  }
  return errors;
};

const tooMany = (attempt) => ({ field: 'answers', message: `At most ${MAX_ANSWERS[attempt.mode]} answers per request.` });

const inTime = (attempt, now = Date.now()) => now <= attempt.expiresAt.getTime() + GRACE_MS;

// ── grading ─────────────────────────────────────────────────────────────────
const recordVerified = async (userId, attempt) => {
  const profile = await Profile.findOne({ userId }).select('verifiedSkills').lean();
  if (!profile) return;
  const existing = (profile.verifiedSkills || []).find((v) => v.skillKey === attempt.skillKey);
  if (existing && existing.score >= attempt.result.percent) return; // the best score is kept; a lower one never replaces it
  const entry = { skill: attempt.skill, skillKey: attempt.skillKey, level: attempt.result.level, score: attempt.result.percent,
    verifiedAt: attempt.gradedAt, attemptId: attempt._id };
  if (existing) {
    await Profile.updateOne({ userId }, { $set: { 'verifiedSkills.$[v]': entry } }, { arrayFilters: [{ 'v.skillKey': attempt.skillKey }] });
  } else {
    await Profile.updateOne({ userId }, { $push: { verifiedSkills: entry } });
  }
};

/** Grade a submitted / grading attempt: short answers through AIServices (one call), the rest here. */
export const gradeAttempt = async (attemptId, userId, { automatic = false, req } = {}) => {
  const attempt = await QuizAttempt.findOne({ _id: attemptId, userId, status: { $in: ['submitted', 'grading'] } });
  if (!attempt) return { ok: false, code: 'NOT_GRADABLE' };
  const textOf = new Map(attempt.answers.map((a) => [a.questionId, a.text || '']));
  const shorts = attempt.questions.filter((q) => q.type === 'short');
  const items = shorts.map((q) => ({ question_id: q.id, answer_text: textOf.get(q.id) || '' }));
  const grades = new Map();
  let gradeRef = '';
  if (items.some((i) => i.answer_text.trim())) {
    let ai;
    try {
      ai = await requestGrade(userId, { attempt_id: String(attempt._id), automatic_retry: automatic, items }, req);
    } catch {
      return { ok: false, code: 'AI_UNREACHABLE' };
    }
    if (ai.status !== 200 || !ai.data?.success) return { ok: false, code: ai.data?.code || 'LLM_UNAVAILABLE' };
    for (const g of ai.data.data.items) {
      grades.set(g.question_id, { score: g.score, covered: g.covered, total: g.total, coveredKeyPoints: g.covered_key_points,
        feedback: g.feedback });
    }
    gradeRef = ai.data.data.prompt_ref || '';
  } else {
    for (const q of shorts) grades.set(q.id, { score: 0, covered: 0, total: q.keyPoints.length, coveredKeyPoints: [], feedback: EMPTY_FEEDBACK });
  }
  const result = attempt.mode === 'role' ? scoreRoleAttempt(attempt.questions, attempt.answers, attempt.skills)
    : scoreAttempt(attempt.questions, attempt.answers, grades, attempt.mode, await quizPassMark()); // the pass mark now
  // Conditional write: only one grader can move the attempt to "graded" (and record a verified skill).
  const graded = await QuizAttempt.findOneAndUpdate({ _id: attempt._id, status: { $in: ['submitted', 'grading'] } },
    { $set: { result, status: 'graded', gradedAt: new Date(), ...(gradeRef ? { 'promptRefs.grade': gradeRef } : {}) },
      $unset: { gradingError: 1, gradingLease: 1 } }, { new: true });
  if (!graded) return { ok: true, attempt: await QuizAttempt.findById(attempt._id) }; // graded by another job meanwhile
  if (graded.mode === 'full' && isVerifiedLevel(graded.result.level)) await recordVerified(userId, graded);
  return { ok: true, attempt: graded };
};

// Background grading (retries). Retry i (0-based) waits delays[i] (the last delay repeats if fewer are configured);
// at most MAX_GRADING_RETRIES retries per attempt in total, counted in gradingRetries across restarts.
// Ownership: a job claims the attempt atomically (gradingLease: token + until, only when no live lease exists) and
// renews the lease before each wait and each try; a job that loses its lease stops. The lease covers the wait plus
// LEASE_MS (the grading call's timeout and a margin), so a lease left by a stopped process expires on its own and the
// attempt is resumed on the next Core start (resumePendingGrading) or the next GET of the attempt.
const LEASE_MS = () => (Number(process.env.QUIZ_GRADE_TIMEOUT_MS) || 45000) + 30000;
const retryDelays = () => (process.env.QUIZ_GRADING_RETRY_DELAYS_MS || '10000,60000,300000')
  .split(',').map((n) => Number(n) || 0).slice(0, MAX_GRADING_RETRIES);
const delayFor = (i) => { const d = retryDelays(); return d.length ? d[Math.min(i, d.length - 1)] : 0; };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pendingGrading = new Set();
const leaseFree = () => ({ $or: [{ 'gradingLease.until': { $exists: false } }, { 'gradingLease.until': null },
  { 'gradingLease.until': { $lt: new Date() } }] });
const until = (ms) => new Date(Date.now() + ms);

/** Start the background grading of a "grading" attempt unless another job owns it. Resolves true if it ran. */
export const resumeGrading = (attemptId, userId) => {
  const token = crypto.randomUUID();
  const mine = { _id: attemptId, status: 'grading', 'gradingLease.token': token };
  const job = (async () => {
    const claimed = await QuizAttempt.findOneAndUpdate(
      { _id: attemptId, status: 'grading', gradingRetries: { $lt: MAX_GRADING_RETRIES }, ...leaseFree() },
      { $set: { gradingLease: { token, until: until(LEASE_MS()) } } }, { new: true });
    if (!claimed) return false; // graded, gone, out of retries, or owned by a live job
    for (let i = claimed.gradingRetries; i < MAX_GRADING_RETRIES; i += 1) {
      const delay = delayFor(i);
      if (!(await QuizAttempt.updateOne(mine, { $set: { 'gradingLease.until': until(delay + LEASE_MS()) } })).modifiedCount) return true;
      await sleep(delay);
      const current = await QuizAttempt.findOneAndUpdate(mine,
        { $inc: { gradingRetries: 1 }, $set: { 'gradingLease.until': until(LEASE_MS()) } }, { new: true });
      if (!current) return true; // graded meanwhile, or the lease was lost
      const outcome = await gradeAttempt(attemptId, userId, { automatic: true });
      if (outcome.ok) return true;
      await QuizAttempt.updateOne(mine, { $set: { 'gradingError.code': outcome.code } });
    }
    await QuizAttempt.updateOne(mine, { $set: { 'gradingError.message': GRADING_STUCK }, $unset: { gradingLease: 1 } });
    return true;
  })().catch(async () => {
    await QuizAttempt.updateOne(mine, { $unset: { gradingLease: 1 } }).catch(() => {}); // let a later resume take over
    return false;
  }).finally(() => pendingGrading.delete(job));
  pendingGrading.add(job);
  return job;
};

/** Core start: resume every "grading" attempt that still has retries left and no live lease. */
export const resumePendingGrading = async () => {
  const open = await QuizAttempt.find({ status: 'grading', gradingRetries: { $lt: MAX_GRADING_RETRIES }, ...leaseFree() })
    .select('_id userId').lean();
  for (const a of open) resumeGrading(a._id, a.userId);
  return open.length;
};

// Tests: wait for the background grading retries.
export const flushQuizGradingRetries = async () => {
  while (pendingGrading.size) await Promise.allSettled([...pendingGrading]);
};

// ── handlers ────────────────────────────────────────────────────────────────
export const listSkills = guarded('Could not load your skills', withConsent(async (req, res) => {
  const userId = req.user.userId;
  const profile = await Profile.findOne({ userId }).select('skills verifiedSkills').lean();
  await expireStale({ userId });
  const targets = await ensureTargets(userId);
  const [count, open, gradedFull, needs, paths, gradedRoles] = await Promise.all([
    countsToday(userId),
    QuizAttempt.find({ userId, status: { $in: ['in_progress', 'grading'] } }).select('skillKey status mode').lean(),
    QuizAttempt.find({ userId, mode: 'full', status: 'graded' }).sort({ gradedAt: -1 })
      .select('skillKey gradedAt result.percent result.level result.weakSubtopics').lean(),
    // Module 7/9: which selected careers need each skill (career-match details; AI down → matching 'unavailable').
    careerNeeds(req, targets),
    targets.length ? LearningPath.find({ userId, professionId: { $in: targets.map((t) => t.professionId) } })
      .select('professionId').lean() : [],
    // Role-assessment results per skill (shown only; never verifies a skill): newest first.
    QuizAttempt.find({ userId, mode: 'role', status: 'graded' }).sort({ gradedAt: -1 })
      .select('professionId roleTitle gradedAt result.bySkill').lean(),
  ]);
  const roleResult = new Map(); // skill key → the result from the MOST RECENT graded role assessment that included it
  for (const a of gradedRoles) {
    for (const s of a.result?.bySkill || []) {
      const k = skillKeyOf(s.skill);
      if (k && !roleResult.has(k)) {
        roleResult.set(k, { label: s.label, earned: s.earned, total: s.total, percent: s.percent, roleTitle: a.roleTitle,
          professionId: a.professionId, gradedAt: a.gradedAt, attemptId: String(a._id) });
      }
    }
  }
  const pathOf = new Map(paths.map((p) => [p.professionId, String(p._id)]));
  // Per selected career: its latest graded role assessment (shown only; never verifies a skill).
  const careerRole = new Map();
  for (const a of gradedRoles) {
    if (!careerRole.has(a.professionId)) {
      careerRole.set(a.professionId, { attemptId: String(a._id), gradedAt: a.gradedAt, bySkill: (a.result?.bySkill || [])
        .map((s) => ({ skill: s.skill, label: s.label, earned: s.earned, total: s.total, percent: s.percent })) });
    }
  }
  const verified = new Map((profile?.verifiedSkills || []).map((v) => [v.skillKey, v]));
  const latest = new Map();
  for (const a of gradedFull) if (!latest.has(a.skillKey)) latest.set(a.skillKey, a);
  const data = mergedSkills(profile).map(({ name, source }) => {
    const key = skillKeyOf(name);
    const v = verified.get(key);
    const last = latest.get(key);
    return {
      skill: name, skillKey: key, source,
      verified: v ? { level: v.level, score: v.score, verifiedAt: v.verifiedAt, attemptId: String(v.attemptId) } : null,
      attemptsLeft: { full: Math.max(0, DAILY_LIMITS.full - count(key, 'full')),
        practice: Math.max(0, DAILY_LIMITS.practice - count(key, 'practice')) },
      inProgressAttemptId: open.find((a) => a.skillKey === key && a.status === 'in_progress')?._id?.toString() || null,
      gradingAttemptId: open.find((a) => a.skillKey === key && a.status === 'grading')?._id?.toString() || null,
      lastFull: last ? { attemptId: String(last._id), percent: last.result.percent, level: last.result.level,
        weakSubtopics: last.result.weakSubtopics || [], gradedAt: last.gradedAt } : null,
      ...(needs.matching === 'ok' ? { neededFor: needs.neededFor(name) } : {}),
      roleAssessment: roleResult.get(key) || null,
    };
  });
  // Per selected career: each requirement's status from the SHARED rule (requirementStatus.js) — the same as Career
  // Readiness: held = in the current profile, an any-of group counts once, related-only counts as missing.
  const heldKeys = new Set(mergedSkills(profile).map((s) => skillKeyOf(s.name)));
  const careers = needs.careers.map((c) => {
    const member = needs.members.get(c.professionId);
    const out = { ...c, learningPathId: pathOf.get(c.professionId) || null, roleAssessment: careerRole.get(c.professionId) || null };
    if (!member) return out;
    const { required } = evaluateRequirements(member, requirementContext({ heldKeys, verifiedSkills: profile?.verifiedSkills || [],
      assessment: careerRole.get(c.professionId), roleTitle: c.title }));
    return { ...out, requirements: required, counts: statusCounts(required),
      missingRequired: required.filter((r) => r.status === 'missing').map((r) => r.name) };
  });
  return res.json({ success: true, data, limits: { full: DAILY_LIMITS.full, practice: DAILY_LIMITS.practice, minutes: QUIZ_MINUTES,
    timezone: 'Asia/Karachi', verifiedPercent: await quizPassMark() }, matching: needs.matching, careers });
}));

// ── role assessment (Part 4b) ───────────────────────────────────────────────
const MATCH_NOT_READY = new Set(['EMBEDDINGS_PENDING', 'MODEL_LOADING', 'INDEX_BUILDING', 'NO_PROFESSIONS', 'MATCHING_UNAVAILABLE']);
const roleKeyOf = (professionId) => `role:${professionId}`;

/** A career-match answer that is not a success → the user's response (not-ready codes pass through). */
export const matchFailure = (res, ai) => {
  const code = ai?.data?.code;
  if (ai && ai.status === 503 && MATCH_NOT_READY.has(code)) {
    if (ai.retryAfter) res.set('Retry-After', String(ai.retryAfter));
    return res.status(503).json({ success: false, code, message: ai.data.message || 'Career matching is not ready yet.' });
  }
  if (ai && ai.status === 404) {
    return res.status(404).json({ success: false, code: 'ROLE_NOT_MATCHED', message: 'That career is not in your career matches.' });
  }
  return res.status(503).json({ success: false, code: 'MATCHING_UNAVAILABLE',
    message: 'Career matching is temporarily unavailable. Please try again shortly.' });
};

/**
 * The skills to assess from one career match (AIServices' match detail member): required rows first, then optional,
 * in match order, at most MAX_ROLE_SKILLS, each once. An any-of requirement uses the option the user holds (matched
 * through it), else its first option. held = matched in the career match.
 */
export const selectRoleSkills = (member) => {
  const rows = [...(member?.required || []), ...(member?.optional || [])];
  const out = [];
  const seen = new Set();
  for (const row of rows) {
    const options = row.group?.alternatives || [];
    const held = row.status === 'matched';
    let skill = row.name;
    if (options.length) {
      const via = held ? String(row.via?.name || '') : '';
      skill = (via && options.find((o) => o.toLowerCase() === via.toLowerCase())) || (via || options[0]);
    }
    const key = skillKeyOf(skill);
    if (!skill || seen.has(key)) continue;
    seen.add(key);
    out.push({ skill, skillKey: key, requirement: row.name, held, matchStatus: row.status });
    if (out.length === MAX_ROLE_SKILLS) break;
  }
  return out;
};

const createRoleQuiz = async (req, res, body) => {
  const userId = req.user.userId;
  const key = roleKeyOf(body.professionId);
  // Only careers the user selected (Career Matches → "Select this career"); not counted, nothing sent to AI.
  const targets = await ensureTargets(userId);
  if (!targets.some((t) => t.professionId === body.professionId)) {
    return res.status(403).json({ success: false, code: 'ROLE_NOT_SELECTED',
      message: 'Select this career on Career Matches first to unlock its assessment.' });
  }
  let match;
  try {
    match = await fetchMatch(req, body.professionId);
  } catch {
    return matchFailure(res, null);
  }
  if (match.status !== 200 || !match.data?.success) return matchFailure(res, match);
  const detail = match.data.data;
  const member = (detail.members || []).find((m) => m.profession_id === body.professionId) || (detail.members || [])[0];
  const roleTitle = member?.title || detail.title || body.professionId;

  await expireStale({ userId, skillKey: key });
  const open = await QuizAttempt.findOne({ userId, skillKey: key, status: 'in_progress' });
  if (open) return res.json({ success: true, resumed: true, data: view(open) });
  const count = await countsToday(userId);
  if (count(key, 'role') >= DAILY_LIMITS.role) {
    return res.status(429).json({ success: false, code: 'QUIZ_DAILY_LIMIT',
      message: `You have used today's ${DAILY_LIMITS.role} role assessments for ${roleTitle}. The limit resets at 12:00 AM Pakistan time.` });
  }
  const skills = selectRoleSkills(member);
  if (!skills.length) {
    return res.status(422).json({ success: false, code: 'ROLE_HAS_NO_SKILLS', message: 'This career has no skills to assess.' });
  }
  let ai;
  try {
    ai = await requestAssembleRole(userId, { skills: skills.map((s) => s.skill) }, req);
  } catch {
    return aiFailure(res, req, undefined);
  }
  if (ai.status !== 200 || !ai.data?.success) return aiFailure(res, req, ai.data?.code, ai.retryAfter);
  const quiz = ai.data.data;
  if ((quiz.questions || []).length < minRoleQuestions(skills.length)) {
    // Too many slots stayed unfilled: no attempt is created, so it is not counted.
    await logError({ level: 'warning', module: 'skill-verification', errorType: 'ROLE_TOO_FEW_QUESTIONS',
      message: `Role assessment had ${(quiz.questions || []).length} questions (unfilled ${quiz.unfilled ?? '?'})`, req });
    return res.status(502).json({ success: false, code: 'ROLE_TOO_FEW_QUESTIONS',
      message: 'We could not prepare enough questions for this role right now. Please try again later; this try was not counted.' });
  }
  // AIServices returns each question with its skill name (normalised): map it back to the chosen skill's spelling.
  const byKey = new Map(skills.map((s) => [s.skillKey, s]));
  const aiNames = new Map((quiz.skills || []).map((s, i) => [s.skill_key, skills[i]?.skill]));
  const questions = quiz.questions.map((q) => fromAi({ ...q,
    skill: byKey.get(skillKeyOf(q.skill))?.skill || aiNames.get(q.skill_key) || q.skill }));
  const now = new Date();
  try {
    const attempt = await QuizAttempt.create({
      userId, skill: roleTitle, skillKey: key, mode: 'role', professionId: body.professionId, roleTitle, skills,
      questions, startedAt: now, expiresAt: new Date(now.getTime() + ROLE_MINUTES * 60 * 1000),
      promptRefs: { questions: quiz.prompt_refs?.questions || [] },
    });
    return res.status(201).json({ success: true, data: view(attempt) });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    const existing = await QuizAttempt.findOne({ userId, skillKey: key, status: 'in_progress' });
    if (!existing) throw error;
    return res.json({ success: true, resumed: true, data: view(existing) });
  }
};

export const listRoles = guarded('Could not load your career matches', withConsent(async (req, res) => {
  const userId = req.user.userId;
  let matches;
  try {
    matches = await fetchMatches(req);
  } catch {
    return matchFailure(res, null);
  }
  if (matches.status !== 200 || !matches.data?.success) return matchFailure(res, matches);
  // Only the careers the user selected that are still in their matches.
  const selected = new Map((await ensureTargets(userId)).map((t) => [t.professionId, t]));
  await expireStale({ userId, mode: 'role' });
  const [count, open, graded] = await Promise.all([
    countsToday(userId),
    QuizAttempt.find({ userId, mode: 'role', status: 'in_progress' }).select('professionId').lean(),
    QuizAttempt.find({ userId, mode: 'role', status: 'graded' }).sort({ gradedAt: -1 })
      .select('professionId gradedAt result.percent result.bySkill').lean(),
  ]);
  const latest = new Map();
  for (const a of graded) if (!latest.has(a.professionId)) latest.set(a.professionId, a);
  const data = (matches.data.data?.results || []).map((r, i) => ({ r, rank: i + 1 }))
    .filter(({ r }) => selected.has(r.profession_id)).map(({ r, rank }) => {
    const last = latest.get(r.profession_id);
    return {
      professionId: r.profession_id, title: r.title, category: r.category, matchScore: r.score, rank,
      selectedAt: selected.get(r.profession_id).selectedAt,
      attemptsLeft: Math.max(0, DAILY_LIMITS.role - count(roleKeyOf(r.profession_id), 'role')),
      inProgressAttemptId: open.find((a) => a.professionId === r.profession_id)?._id?.toString() || null,
      latest: last ? { attemptId: String(last._id), readiness: last.result.percent, gradedAt: last.gradedAt,
        strong: (last.result.bySkill || []).filter((s) => s.label === 'strong').length,
        gaps: (last.result.bySkill || []).filter((s) => s.label === 'gap').map((s) => s.skill) } : null,
    };
  });
  return res.json({ success: true, data, limits: { role: DAILY_LIMITS.role, minutes: ROLE_MINUTES, maxSkills: MAX_ROLE_SKILLS,
    timezone: 'Asia/Karachi' } });
}));

export const createQuiz = guarded('Could not start the quiz', withConsent(async (req, res) => {
  const { data: body, errors } = parse(createQuizSchema, req.body);
  if (errors) return validationError(res, errors);
  if (body.mode === 'role') return createRoleQuiz(req, res, body);
  const userId = req.user.userId;
  const profile = await Profile.findOne({ userId }).select('skills').lean();
  const key = skillKeyOf(body.skill);
  const owned = mergedSkills(profile).find((s) => skillKeyOf(s.name) === key);
  if (!owned) {
    return res.status(422).json({ success: false, code: 'SKILL_NOT_IN_PROFILE', message: 'Add this skill to your profile first.' });
  }
  await expireStale({ userId, skillKey: key });
  const open = await QuizAttempt.findOne({ userId, skillKey: key, status: 'in_progress' });
  if (open) return res.json({ success: true, resumed: true, data: view(open) });

  const count = await countsToday(userId);
  if (count(key, body.mode) >= DAILY_LIMITS[body.mode]) {
    const word = body.mode === 'full' ? 'full quizzes' : 'practice quizzes';
    return res.status(429).json({ success: false, code: 'QUIZ_DAILY_LIMIT',
      message: `You have used today's ${DAILY_LIMITS[body.mode]} ${word} for ${owned.name}. The limit resets at 12:00 AM Pakistan time.` });
  }

  let weak;
  let from;
  if (body.mode === 'practice') {
    from = await QuizAttempt.findOne({ _id: body.fromAttemptId, userId, skillKey: key, mode: 'full', status: 'graded' })
      .select('result.weakSubtopics').lean();
    if (!from) return res.status(404).json({ success: false, code: 'QUIZ_NOT_FOUND', message: 'The graded quiz to practise was not found.' });
    weak = (from.result?.weakSubtopics || []).slice(0, MAX_WEAK_FOR_PRACTICE);
    if (!weak.length) {
      return res.status(422).json({ success: false, code: 'NO_WEAK_SUBTOPICS', message: 'That quiz has no weak sub-topics to practise.' });
    }
  }
  const hints = body.mode === 'full' ? await hintSubtopics(userId, key) : undefined;
  let ai;
  try {
    ai = await requestAssemble(userId, { skill: owned.name, mode: body.mode, ...(hints ? { hint_subtopics: hints } : {}),
      ...(weak ? { weak_subtopics: weak } : {}) }, req);
  } catch {
    return aiFailure(res, req, undefined);
  }
  if (ai.status !== 200 || !ai.data?.success) return aiFailure(res, req, ai.data?.code, ai.retryAfter);
  const quiz = ai.data.data;
  const now = new Date();
  try {
    const attempt = await QuizAttempt.create({
      userId, skill: owned.name, skillKey: key, aiSkillKey: quiz.skill_key || '', mode: body.mode,
      fromAttemptId: from?._id, subtopics: quiz.subtopics || [], subtopicsSource: quiz.subtopics_source || '',
      questions: quiz.questions.map(fromAi), startedAt: now, expiresAt: new Date(now.getTime() + QUIZ_MINUTES * 60 * 1000),
      promptRefs: { topics: quiz.prompt_refs?.topics || '', questions: quiz.prompt_refs?.questions || [] },
    });
    return res.status(201).json({ success: true, data: view(attempt) });
  } catch (error) {
    if (error?.code !== 11000) throw error;
    // A concurrent request created the in-progress attempt first: return that one.
    const existing = await QuizAttempt.findOne({ userId, skillKey: key, status: 'in_progress' });
    if (!existing) throw error;
    return res.json({ success: true, resumed: true, data: view(existing) });
  }
}));

export const getQuiz = guarded('Could not load the quiz', withConsent(async (req, res) => {
  const attempt = await ownAttempt(req);
  if (!attempt) return notFound(res);
  // A "grading" attempt with retries left and no live background job (e.g. after a restart): start one. The claim is
  // atomic, so concurrent reads never start two.
  if (attempt.status === 'grading' && attempt.gradingRetries < MAX_GRADING_RETRIES
      && !(attempt.gradingLease?.until > new Date())) resumeGrading(attempt._id, attempt.userId);
  return res.json({ success: true, data: view(attempt) });
}));

const notOpen = (res, attempt) => (attempt.status === 'expired'
  ? res.status(409).json({ success: false, code: 'QUIZ_EXPIRED', message: 'Time is up for this quiz. It was not scored.' })
  : res.status(409).json({ success: false, code: 'QUIZ_ALREADY_SUBMITTED', message: 'This quiz was already submitted.', data: view(attempt) }));

export const saveAnswers = guarded('Could not save your answers', withConsent(async (req, res) => {
  const { data: body, errors } = parse(answersSchema, req.body);
  if (errors) return validationError(res, errors);
  const attempt = await ownAttempt(req);
  if (!attempt) return notFound(res);
  if (attempt.status !== 'in_progress') return notOpen(res, attempt);
  if (!inTime(attempt)) {
    attempt.status = 'expired';
    await attempt.save();
    return notOpen(res, attempt);
  }
  if (body.answers.length > MAX_ANSWERS[attempt.mode]) return validationError(res, [tooMany(attempt)]);
  const problems = mergeAnswers(attempt, body.answers);
  if (problems.length) return validationError(res, problems);
  await attempt.save();
  return res.json({ success: true, data: { saved: body.answers.length, answers: view(attempt).answers } });
}));

export const submitQuiz = guarded('Could not submit the quiz', withConsent(async (req, res) => {
  const { data: body, errors } = parse(submitSchema, req.body);
  if (errors) return validationError(res, errors);
  const attempt = await ownAttempt(req);
  if (!attempt) return notFound(res);
  if (attempt.status !== 'in_progress') return notOpen(res, attempt);
  if (!inTime(attempt)) {
    attempt.status = 'expired';
    await attempt.save();
    return notOpen(res, attempt);
  }
  if ((body.answers || []).length > MAX_ANSWERS[attempt.mode]) return validationError(res, [tooMany(attempt)]);
  const problems = mergeAnswers(attempt, body.answers || []);
  if (problems.length) return validationError(res, problems);
  // One submit only, even when two arrive together.
  const submitted = await QuizAttempt.findOneAndUpdate({ _id: attempt._id, status: 'in_progress' },
    { $set: { answers: attempt.answers, status: 'submitted', submittedAt: new Date() } }, { new: true });
  if (!submitted) return notOpen(res, await QuizAttempt.findById(attempt._id));

  const outcome = await gradeAttempt(attempt._id, req.user.userId, { req });
  if (outcome.ok) return res.json({ success: true, data: view(outcome.attempt) });
  await logError({ level: 'warning', module: 'skill-verification', errorType: 'QUIZ_GRADING_DEFERRED',
    message: `Quiz grading failed (${outcome.code}); retrying in the background`, req });
  const grading = await QuizAttempt.findOneAndUpdate({ _id: attempt._id, status: 'submitted' },
    { $set: { status: 'grading', gradingError: { code: outcome.code, message: GRADING_PENDING } } }, { new: true });
  resumeGrading(attempt._id, req.user.userId);
  return res.status(202).json({ success: true, data: view(grading || submitted) });
}));
