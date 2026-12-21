import axios from 'axios';

// Module 7: CoreServices → AIServices for skill quizzes. The user travels as X-User-Id (from the verified JWT) with
// X-Internal-Key (the aiLearningClient pattern). Every call returns { status, data, retryAfter } (AI's answer, any
// status) and throws only when AIServices is unreachable or times out.

const client = axios.create();
const baseURL = () => process.env.AI_SERVICE_URL || 'http://localhost:8000';
const headers = (userId, req) => ({
  'X-Internal-Key': process.env.INTERNAL_API_KEY || '',
  'X-User-Id': String(userId),
  ...(req?.requestId ? { 'X-Request-Id': req.requestId } : {}),
});
const post = async (path, userId, body, req, timeout) => {
  const res = await client.post(`${baseURL()}${path}`, body, { headers: headers(userId, req), timeout, validateStatus: () => true });
  return { status: res.status, data: res.data, retryAfter: res.headers['retry-after'] };
};

// Building a quiz can take two LLM batches plus a sub-topic call; grading is one call.
const ASSEMBLE_TIMEOUT = () => Number(process.env.QUIZ_ASSEMBLE_TIMEOUT_MS) || 100000;
const GRADE_TIMEOUT = () => Number(process.env.QUIZ_GRADE_TIMEOUT_MS) || 45000;

export const requestAssemble = (userId, body, req) => post('/internal/quiz/assemble', userId, body, req, ASSEMBLE_TIMEOUT());
export const requestGrade = (userId, body, req) => post('/internal/quiz/grade', userId, body, req, GRADE_TIMEOUT());
// Module 7 Part 4b: { skills: [≤ 10 names] } → 3 MCQ per skill (at most 2 batched LLM calls in AIServices).
export const requestAssembleRole = (userId, body, req) => post('/internal/quiz/assemble_role', userId, body, req, ASSEMBLE_TIMEOUT());
