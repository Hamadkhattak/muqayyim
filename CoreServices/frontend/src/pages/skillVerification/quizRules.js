// Module 7: framework-free rules for the skill-verification pages (unit-tested with `node --test`).

// Fallback only: the backend sends `result.verified` and `limits.verifiedPercent` (audit L3).
export const VERIFIED_PERCENT = 70;
export const ANSWER_MAX = 1000;
export const POLL_MS = 5000;
export const POLL_LIMIT = 36; // 3 minutes of polling every 5 s, then a "check back later" message
export const AUTOSAVE_MS = 1500;
export const SEARCH_FROM = 15; // a search box once the list is longer than this

export const SOURCE_LABELS = { manual: 'Profile', cv: 'CV', github: 'GitHub', learning: 'Learning path' };

const MESSAGES = {
  QUIZ_DAILY_LIMIT: "You have used today's attempts for this skill. The limit resets at 12:00 AM Pakistan time.",
  QUIZ_UNAVAILABLE: 'Skill quizzes are not available right now. Please try again later.',
  QUIZ_GENERATION_FAILED: 'We could not create your quiz right now. Please try again in a moment; this try was not counted.',
  QUIZ_BUSY: 'Skill quizzes are busy right now. Please try again in a minute.',
  AI_DAILY_LIMIT: "You have used today's AI limit. It resets at 12:00 AM Pakistan time.",
  SKILL_NOT_IN_PROFILE: 'Add this skill to your profile first.',
  NO_WEAK_SUBTOPICS: 'That quiz has no weak areas to practise.',
  QUIZ_NOT_FOUND: 'This quiz was not found.',
  QUIZ_EXPIRED: 'Time is up for this quiz. It was not scored.',
  QUIZ_ALREADY_SUBMITTED: 'This quiz was already submitted.',
  SKILL_NOT_QUIZZABLE: 'A quiz cannot be made for this skill.',
  AI_UNREACHABLE: 'Skill quizzes are temporarily unavailable. Please try again in a moment.',
  NOT_GRADABLE: 'This quiz cannot be graded yet. Submit it first, or start a new one.',
  // role assessments (Part 5b)
  ROLE_NOT_MATCHED: 'This career is no longer in your career matches. Refresh the list and choose another one.',
  ROLE_TOO_FEW_QUESTIONS: 'We could not prepare enough questions for this role right now. Please try again later; this try was not counted.',
  ROLE_HAS_NO_SKILLS: 'This career has no skills to assess.',
  ROLE_NOT_SELECTED: 'Select this career on Career Matches first to unlock its assessment.',
  EMBEDDINGS_PENDING: 'Your skills are still being processed. Please try again in a minute.',
  MODEL_LOADING: 'The service is starting up. Please try again in a minute.',
  INDEX_BUILDING: 'Career data is being updated. Please try again in a minute.',
  MATCHING_UNAVAILABLE: 'Career matching is temporarily unavailable. Please try again shortly.',
  VALIDATION_ERROR: 'Something in the request was not valid. Please try again.',
};

/** A user-facing message for an API error (server messages for these codes are already safe and specific). */
export const errorMessage = (err) => {
  if (!err) return '';
  if (err.code === 'QUIZ_BUSY' && err.retryAfterSeconds) {
    return `Skill quizzes are busy right now. Please try again in ${err.retryAfterSeconds} seconds.`;
  }
  if (err.code === 'QUIZ_DAILY_LIMIT' && err.message) return err.message;
  if (err.status === 503 && err.retryAfterSeconds) {
    const base = (MESSAGES[err.code] || 'This is temporarily unavailable.').replace(/ Please try again.*$/, '');
    return `${base} Please try again in ${err.retryAfterSeconds} seconds.`;
  }
  if (MESSAGES[err.code]) return MESSAGES[err.code];
  if (err.status >= 500 || !err.status) return 'Something went wrong on our side. Please try again shortly.';
  return err.message || 'Something went wrong. Please try again.';
};

/** Milliseconds the server clock is ahead of this browser's (from a response's serverTime). */
export const clockSkew = (serverTime, now = Date.now()) => {
  const t = Date.parse(serverTime);
  return Number.isFinite(t) ? t - now : 0;
};

/** Milliseconds left before expiresAt, on the server's clock. Never negative. */
export const remainingMs = (expiresAt, skew = 0, now = Date.now()) => Math.max(0, Date.parse(expiresAt) - (now + skew));

export const formatClock = (ms) => {
  const total = Math.ceil(ms / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
};

/** Is this answer given? (an MCQ choice, or non-blank text) */
export const isAnswered = (question, answer) => (question.type === 'mcq'
  ? Number.isInteger(answer?.choice)
  : Boolean(answer?.text && answer.text.trim()));

/** 1-based numbers of the unanswered questions. */
export const unansweredNumbers = (questions, answers) =>
  questions.map((q, i) => (isAnswered(q, answers[q.id]) ? null : i + 1)).filter(Boolean);

/** The answers map from the API's answers list. */
export const answersFromApi = (list = []) =>
  Object.fromEntries(list.map((a) => [a.questionId, { choice: a.choice ?? null, text: a.text || '' }]));

/** The API's answers list for the given question ids. */
export const answersToApi = (questions, answers, ids = null) => questions
  .filter((q) => (ids ? ids.has(q.id) : answers[q.id]))
  .map((q) => (q.type === 'mcq' ? { questionId: q.id, choice: answers[q.id]?.choice ?? null }
    : { questionId: q.id, text: (answers[q.id]?.text || '').slice(0, ANSWER_MAX) }));

/** The button for a skill row: { action: verify | resume | retry | grading, label, disabled, reason } */
export const skillAction = (row) => {
  if (row.inProgressAttemptId) return { action: 'resume', label: 'Resume', disabled: false };
  if (row.gradingAttemptId) return { action: 'grading', label: 'See grading', disabled: false };
  const used = row.verified || row.lastFull;
  const base = used ? { action: 'retry', label: 'Try again' } : { action: 'verify', label: 'Verify' };
  // Strong in a role assessment but not verified: only a skill quiz gives the badge (a role result never verifies).
  if (!row.verified && row.roleAssessment?.label === 'strong') base.label = 'Verify for a full badge';
  if (row.attemptsLeft.full <= 0) {
    return { ...base, disabled: true, reason: "No full quizzes left today for this skill. The limit resets at 12:00 AM Pakistan time." };
  }
  return { ...base, disabled: false };
};

/** "Role assessment: Strong (3/3)" for a role-assessment result of one skill. */
export const roleResultText = (r) => {
  const counts = Number.isFinite(r?.earned) && Number.isFinite(r?.total) ? ` (${+r.earned.toFixed(1)}/${+r.total.toFixed(1)})` : '';
  return `Role assessment: ${ROLE_LABELS[r?.label]?.text || r?.label || ''}${counts}`;
};

export const verifiedText = (percent, verified = percent >= VERIFIED_PERCENT, threshold = VERIFIED_PERCENT) => (verified
  ? 'Verified'
  : `Not verified yet: ${threshold} % or more verifies a skill`);

export const filterSkills = (rows, query) => {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => r.skill.toLowerCase().includes(q)) : rows;
};

// ── role assessment (Part 5b) ───────────────────────────────────────────────
export const ROLE_NOTE = "Shows how ready you are for this role; it doesn't verify individual skills.";
export const ROLE_LIST_PAGE = 25; // roles shown before "Show all"

/** The button for a role row: { action: start | resume | retake, label, disabled, reason } */
export const roleAction = (row, limit = 2) => {
  if (row.inProgressAttemptId) return { action: 'resume', label: 'Resume', disabled: false };
  const base = row.latest ? { action: 'retake', label: 'Retake' } : { action: 'start', label: 'Start' };
  if (row.attemptsLeft <= 0) {
    return { ...base, disabled: true, reason: `No role assessments left today for this role (${limit} per day). The limit resets at 12:00 AM Pakistan time.` };
  }
  return { ...base, disabled: false };
};

/** Readiness label → Badge variant and text (display only). */
export const ROLE_LABELS = {
  strong: { variant: 'advanced', text: 'Strong' },
  partial: { variant: 'developing', text: 'Partial' },
  gap: { variant: 'not_yet', text: 'Gap' },
  not_assessed: { variant: 'neutral', text: 'Not assessed' },
};

/** What to offer for a skill row: learn it (missing from the profile), practise it (held but gap / partial — see
 * practiceStart), or verify it (held and strong, or not assessed). */
export const skillRowAction = (row) => {
  if (!row.held) return 'learn';
  if (row.label === 'gap' || row.label === 'partial') return 'practice';
  return 'verify';
};

export const formatDate = (value) => (value
  ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');

export const filterRoles = (rows, query) => {
  const q = query.trim().toLowerCase();
  return q ? rows.filter((r) => `${r.title} ${r.category || ''}`.toLowerCase().includes(q)) : rows;
};

/**
 * "Practice this skill" or "Take skill quiz" for a held skill that scored gap / partial: practice mode needs a graded
 * full quiz of that skill with weak sub-topics (lastFull from GET /skills); otherwise a full quiz.
 * → { label, request } for skillVerificationService.start
 */
export const practiceStart = (skill, lastFull) => (lastFull?.attemptId && lastFull.weakSubtopics?.length
  ? { label: 'Practice this skill', request: { skill, mode: 'practice', fromAttemptId: lastFull.attemptId } }
  : { label: 'Take skill quiz', request: { skill, mode: 'full' } });
