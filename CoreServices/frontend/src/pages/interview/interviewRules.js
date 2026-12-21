// Module 8: framework-free rules of the mock interview pages (unit-tested with `node --test`).

export const ANSWER_MAX = 3000;
export const CATEGORY_LABELS = { technical: 'Technical', problem_solving: 'Problem-solving', behavioural: 'Behavioural' };
export const STATUS_LABELS = { in_progress: 'In progress', completed: 'Completed', abandoned: 'Abandoned', expired: 'Expired' };
export const SCORE_CARDS = [
  { key: 'technical', label: 'Technical' },
  { key: 'communication', label: 'Communication' },
  { key: 'problemSolving', label: 'Problem-Solving' },
  { key: 'confidence', label: 'Confidence' },
];

const MESSAGES = {
  INTERVIEW_DAILY_LIMIT: "You have used today's mock interviews. The limit resets at 12:00 AM Pakistan time.",
  INTERVIEW_IN_PROGRESS: 'You already have an interview in progress. Resume it or end it first.',
  INTERVIEW_GENERATION_FAILED: 'We could not prepare your interview questions right now. Please try again; this try was not counted.',
  INTERVIEW_EVALUATION_FAILED: "We couldn't evaluate this answer right now.",
  INTERVIEW_KEY_MISSING: 'Mock interviews are not available right now. Please try again later.',
  LLM_DISABLED: 'Mock interviews are not available right now. Please try again later.',
  LLM_RATE_LIMITED: 'Mock interviews are busy right now. Please try again in a minute.',
  LLM_QUOTA_EXCEEDED: "You have used today's AI limit. It resets at 12:00 AM Pakistan time.",
  LLM_TIMEOUT: 'The AI took too long to respond. Please try again.',
  INTERVIEW_EXPIRED: 'This interview expired (it was open for more than 2 hours).',
  INTERVIEW_NOT_FOUND: 'This interview was not found.',
  INTERVIEW_COMPLETED: 'This interview is already finished. Open its report from your interview history.',
  INTERVIEW_ABANDONED: 'This interview was ended. Start a new one to practise again.',
  TURN_NOT_CURRENT: 'This question is no longer the current one. The page will show the current question.',
  TURN_NOT_STARTED: 'This question has not started yet. Please wait for it to be asked.',
  TURN_NOT_FOUND: 'This question was not found in your interview.',
  LLM_INVALID_OUTPUT: 'The AI returned an unusable answer. Please try again — your answer is saved.',
  DATABASE_UNAVAILABLE: 'Mock interviews are temporarily unavailable. Please try again in a moment.',
  EVALUATION_PENDING: 'Some answers still need to be evaluated. Retry them first.',
  INTERVIEWER_BUSY: 'The interviewer needs a moment. Please try again shortly — your answer is saved.',
  LLM_UNAVAILABLE: 'The AI service is temporarily unavailable. Please try again in a moment — your answer is saved.',
  CLIENT_TIMEOUT: 'This is taking too long. Please try again — your answer is saved.',
  ROLE_NOT_SELECTED: 'This career is no longer one of your selected careers. Choose another one, or select it again in Career Matches.',
  MATCHING_UNAVAILABLE: 'Career matching is temporarily unavailable. Please try again shortly.',
  EMBEDDINGS_PENDING: 'Your profile skills are still being processed. Please try again in a minute.',
};

export const errorMessage = (err) => {
  if (!err) return '';
  if (err.code === 'INTERVIEW_DAILY_LIMIT' && err.message) return err.message;
  if (err.code === 'LLM_RATE_LIMITED' && err.retryAfterSeconds) {
    return `Mock interviews are busy right now. Please try again in ${err.retryAfterSeconds} seconds.`;
  }
  if (MESSAGES[err.code]) return MESSAGES[err.code];
  if (err.status >= 500 || !err.status) return 'Something went wrong on our side. Please try again shortly.';
  return err.message || 'Something went wrong. Please try again.';
};

export const openingLine = (roleTitle, count = 7) => `Hi, I'll be interviewing you for the ${roleTitle} role today. `
  + `We'll go through about ${count} questions — answer as you would in a real interview.`;
export const CLOSING_LINE = "That's all from me — thanks for your time. Your report is ready.";
const ASK_KIND = { main: 'question', followup: 'followup', clarify: 'clarify', scaffold: 'scaffold', rephrase: 'rephrase',
  offer: 'offer', reply: 'reply' };

/**
 * The conversation so far as chat bubbles, in order: the interviewer's opening line (when `opening` is given), for
 * every question reached each turn's interviewer prompt (question / follow-up / clarification) and the candidate's
 * answer, the interviewer's transition when a question is done (not after the last one), and the closing line when
 * `finished`. Questions after `current` are not shown yet. No scores.
 */
export const transcript = (questions, current, { opening, finished = false } = {}) => {
  const out = opening ? [{ key: 'opening', who: 'interviewer', kind: 'opening', text: opening }] : [];
  for (const q of questions) {
    if (current && q.idx > current.qIdx) break;
    (q.turns || []).forEach((t, i) => {
      if (current && q.idx === current.qIdx && i > current.turn) return;
      out.push({ key: `${q.idx}-${i}-ask`, who: 'interviewer', kind: ASK_KIND[t.kind] || 'question',
        text: t.prompt, qIdx: q.idx });
      if (t.answer) {
        out.push({ key: `${q.idx}-${i}-answer`, who: 'candidate', kind: 'answer', text: t.answer.text,
          skipped: !!t.answer.skipped, qIdx: q.idx });
      }
    });
    if (q.status === 'done' && q.transition && q.idx < questions.length - 1) {
      out.push({ key: `${q.idx}-transition`, who: 'interviewer', kind: 'transition', text: q.transition, qIdx: q.idx });
    }
  }
  if (finished) out.push({ key: 'closing', who: 'interviewer', kind: 'closing', text: CLOSING_LINE });
  return out;
};

/** The questions after one answer, updated locally from the answer response (what comes next). */
export const applyStep = (questions, qIdx, t, answer, step) => questions.map((q) => {
  if (q.idx !== qIdx) return q;
  const turns = q.turns.map((x, i) => (i === t ? { ...x, answer, remainingSec: null } : x));
  if (['followup', 'clarify', 'scaffold', 'rephrase', 'offer', 'reply'].includes(step.next)) {
    return { ...q, evalStatus: 'done', turns: [...turns, { t: step.turn, kind: step.next, prompt: step.prompt,
      timeLimitSec: null, startedAt: null, remainingSec: null, answer: null }] };
  }
  return { ...q, evalStatus: 'done', status: 'done', transition: step.transition || null, turns };
});

/**
 * The countdown: the server sends remainingSec for a started, unanswered question; the browser counts down from the
 * moment it received it, on its own clock. startedAt is never parsed here (a timestamp without its offset once made
 * questions look hours old in UTC+5 and every question was auto-skipped).
 */
export const deadlineFrom = (remainingSec, timeLimitSec, receivedAt = Date.now()) => {
  const sec = Number.isFinite(remainingSec) ? Math.max(0, remainingSec) : timeLimitSec;
  return receivedAt + sec * 1000;
};

/** Whole seconds left until the deadline (never negative). */
export const secondsLeft = (deadline, now = Date.now()) => Math.max(0, Math.ceil((deadline - now) / 1000));

export const formatClock = (sec) => `${String(Math.floor(sec / 60)).padStart(2, '0')}:${String(sec % 60).padStart(2, '0')}`;

export const formatDate = (value) => (value
  ? new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '');


/** A score card's text: an integer, or "N/A in text mode" for confidence without speech. */
export const scoreText = (key, value) => (value === null || value === undefined
  ? (key === 'confidence' ? 'N/A in text mode' : '—') : String(value));
