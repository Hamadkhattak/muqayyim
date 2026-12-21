// Skill verification (Module 7) — CoreServices /api/skill-verification via the API Gateway. The signed-in user's own
// skills and attempts only (the user id comes from the token on the server). Questions never carry answers before
// the attempt is graded.
import { apiError, apiFetch } from './apiErrors.js';
import { API_BASE_URL } from '../config/api.js';

const authHeaders = () => ({ Authorization: `Bearer ${localStorage.getItem('token')}`, 'Content-Type': 'application/json' });

const call = async (method, path, body, fallback) => {
  const res = await apiFetch(`${API_BASE_URL}/api/skill-verification${path}`, {
    method, headers: authHeaders(), ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const error = apiError(res, data, fallback);
    error.retryAfterSeconds = data?.retryAfterSeconds || Number(res.headers.get('Retry-After')) || undefined;
    error.data = data?.data;
    throw error;
  }
  return data;
};

export const skillVerificationService = {
  // { data: [{ skill, skillKey, source, verified, attemptsLeft: { full, practice }, inProgressAttemptId, gradingAttemptId,
  //   lastFull, neededFor?: [{ professionId, title, kind: 'required' | 'optional' }] }], limits: { full, practice, minutes,
  //   timezone }, matching: 'ok' | 'unavailable', careers: [{ professionId, title, missingRequired: [names] | null,
  //   learningPathId }] } (neededFor and missingRequired only while career matching is available)
  listSkills: () => call('GET', '/skills', undefined, 'Could not load your skills'),
  // Part 5b: { data: [{ professionId, title, category, matchScore, rank, attemptsLeft, inProgressAttemptId,
  //   latest: { attemptId, readiness, gradedAt, strong, gaps } | null }], limits: { role, minutes, maxSkills, timezone } }
  listRoles: () => call('GET', '/roles', undefined, 'Could not load your career matches'),
  // { mode: 'role', professionId } is started with start(...)
  // { skill, mode: 'full' } or { skill, mode: 'practice', fromAttemptId } → { data: attempt, resumed? }
  start: (request) => call('POST', '/quizzes', request, 'Could not start the quiz').then((r) => ({ ...r.data, resumed: Boolean(r.resumed) })),
  get: (id) => call('GET', `/quizzes/${encodeURIComponent(id)}`, undefined, 'Could not load the quiz').then((r) => r.data),
  // answers: [{ questionId, choice } | { questionId, text }]
  saveAnswers: (id, answers) => call('PUT', `/quizzes/${encodeURIComponent(id)}/answers`, { answers }, 'Could not save your answers')
    .then((r) => r.data),
  // → the attempt: status "graded" (scored) or "grading" (written answers still being graded)
  submit: (id, answers) => call('POST', `/quizzes/${encodeURIComponent(id)}/submit`, answers ? { answers } : {},
    'Could not submit the quiz').then((r) => r.data),
};

export default skillVerificationService;
