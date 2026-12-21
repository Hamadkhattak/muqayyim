import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Module 7 Part 4a: skill verification in CoreServices with a fake AIServices over HTTP — consent, skills list,
// quiz creation (skill in profile, hints from the learning path, one in-progress, daily limits full / practice counted
// separately, a failed build not counted), no answers before grading, owner only, autosave, expiry with the 30 s grace,
// scoring maths and levels, best verified score kept, practice never changes the level, grading retry, AI errors.

process.env.QUIZ_GRADING_RETRY_DELAYS_MS = '0,0,0';
process.env.LLM_DELETE_RETRY_DELAYS_MS = '0,0'; // account deletion: AI cache deletion retries without waiting
process.env.EMBEDDING_SYNC_RETRY_DELAYS_MS = '0';

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');
const { default: LearningPath } = await import('../backend/models/LearningPath.js');
const { default: QuizAttempt } = await import('../backend/models/QuizAttempt.js');
const { AI_CONSENT_VERSION } = await import('../backend/constants/aiConsent.js');
const { flushQuizGradingRetries, karachiDayStart, GRACE_MS, resumeGrading, resumePendingGrading } =
  await import('../backend/controllers/skillVerificationController.js');
const scoring = await import('../backend/services/quizScoring.js');
const { flushLlmDeletes } = await import('../backend/services/aiLlmClient.js');
const { flushEmbeddingSync } = await import('../backend/services/skillEmbeddingSync.js');
const { flushInterviewDeletes } = await import('../backend/services/interviewClient.js');

// ── the fake AIServices ───────────────────────────────────────────────────────
const SUBTOPICS = ['Hooks', 'State', 'Rendering', 'Testing'];
const DIFF = (i) => (i < 6 ? 'easy' : i < 14 ? 'medium' : 'hard');
const WEIGHT = { easy: 1, medium: 2, hard: 3 };
const SHORT_AT = new Set([10, 13, 16, 19]);
let qCounter = 0;
const hexId = () => (qCounter += 1).toString(16).padStart(24, 'a');
const aiQuestion = (i, type, difficulty, subtopic) => {
  const id = hexId();
  const base = { id, slot: i + 1, batch: 1 + (i % 2), type, difficulty, weight: WEIGHT[difficulty], subtopic,
    stem: `Question ${id}?`, explanation: `Because ${id}.`, prompt_ref: 'quiz_questions@v2', source: 'generated' };
  return type === 'mcq'
    ? { ...base, options: [0, 1, 2, 3].map((k) => `${id} option ${k}`), correct_index: i % 4 }
    : { ...base, key_points: ['point one', 'point two', 'point three'] };
};
const fullQuiz = (skill) => ({
  skill, skill_key: skill.toLowerCase(), mode: 'full', subtopics: SUBTOPICS, subtopics_source: 'llm',
  questions: [...Array(20).keys()].map((i) => aiQuestion(i, SHORT_AT.has(i) ? 'short' : 'mcq', DIFF(i), SUBTOPICS[Math.floor(i / 2) % 4])),
  prompt_refs: { topics: 'skill_topics@v1', questions: ['quiz_questions@v2'] }, reused: 0, generated: 20,
});
const practiceQuiz = (skill, weak) => ({
  skill, skill_key: skill.toLowerCase(), mode: 'practice', subtopics: weak, subtopics_source: 'weak',
  questions: ['easy', 'medium', 'medium', 'medium', 'hard'].map((d, i) => aiQuestion(i, 'mcq', d, weak[i % weak.length])),
  prompt_refs: { topics: null, questions: ['quiz_questions@v2'] }, reused: 0, generated: 5,
});

const ai = { calls: [], assemble: null, grade: null, up: true };
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', async () => {
    const call = { path: req.url, headers: req.headers, body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null };
    ai.calls.push(call);
    if (!ai.up) return req.socket.destroy();
    const json = (status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
    if (req.url === '/internal/quiz/assemble') {
      const answer = typeof ai.assemble === 'function' ? ai.assemble(call.body) : ai.assemble;
      if (answer) return json(...answer);
      const data = call.body.mode === 'practice' ? practiceQuiz(call.body.skill, call.body.weak_subtopics) : fullQuiz(call.body.skill);
      return json(200, { success: true, data });
    }
    if (req.url === '/internal/quiz/grade') {
      const answer = await (typeof ai.grade === 'function' ? ai.grade(call.body, ai.calls.filter((c) => c.path === '/internal/quiz/grade').length) : ai.grade);
      if (answer) return json(...answer);
      return json(200, { success: true, data: { attempt_id: call.body.attempt_id, prompt_ref: 'quiz_grade@v1',
        items: call.body.items.map((it) => ({ question_id: it.question_id, score: it.answer_text.trim() ? 1 : 0, covered: it.answer_text.trim() ? 3 : 0,
          total: 3, covered_key_points: it.answer_text.trim() ? [0, 1, 2] : [], feedback: 'Good.' })) } });
    }
    if (req.url.startsWith('/internal/embeddings/users/')) return json(200, { success: true });
    if (req.url === '/internal/llm/user-data') return json(200, { success: true, data: { cache_entries_deleted: 0 } });
    if (/^\/internal\/users\/[^/]+\/interviews$/.test(req.url)) return json(200, { success: true, data: { deleted: 1 } });
    return json(404, { success: false });
  });
});
const callsTo = (p) => ai.calls.filter((c) => c.path === `/internal/quiz/${p}`);

// ── users and helpers ─────────────────────────────────────────────────────────
let alice; let bob;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const as = (r, user = alice) => r.set('Authorization', `Bearer ${sign(user)}`);
const consent = (user) => User.updateOne({ _id: user._id }, { $set: { aiConsent: { granted: true, version: AI_CONSENT_VERSION, provider: 'Google Gemini' } } });
const start = (body, user = alice) => as(request(app).post('/api/skill-verification/quizzes'), user).send(body);
const getQuiz = (id, user = alice) => as(request(app).get(`/api/skill-verification/quizzes/${id}`), user);
const submit = (id, body = {}, user = alice) => as(request(app).post(`/api/skill-verification/quizzes/${id}/submit`), user).send(body);
const save = (id, body, user = alice) => as(request(app).put(`/api/skill-verification/quizzes/${id}/answers`), user).send(body);
const skills = (user = alice) => as(request(app).get('/api/skill-verification/skills'), user);

/** Answers from the stored attempt: MCQ correct for slots in `right` (display index via the shuffle), else wrong. */
const answersFor = async (id, { right = () => true, text = () => 'An answer.' } = {}) => {
  const doc = await QuizAttempt.findById(id).lean();
  return doc.questions.map((q) => (q.type === 'mcq'
    ? { questionId: q.id, choice: right(q) ? q.order.indexOf(q.correctIndex) : q.order.indexOf((q.correctIndex + 1) % 4) }
    : { questionId: q.id, text: text(q) }));
};
const gradedFull = async (opts) => {
  const res = await start({ skill: 'React', mode: 'full' });
  const done = await submit(res.body.data.id, { answers: await answersFor(res.body.data.id, opts) });
  return done;
};

beforeAll(async () => {
  await new Promise((r) => server.listen(0, r));
  process.env.AI_SERVICE_URL = `http://localhost:${server.address().port}`;
  await connectTestDb();
  await QuizAttempt.syncIndexes();
  alice = await User.create({ name: 'Alice Test', email: 'sv-alice@example.com', password: 'abcd1234' });
  bob = await User.create({ name: 'Bob Test', email: 'sv-bob@example.com', password: 'abcd1234' });
  await Profile.create({ userId: alice._id,
    skills: { manual: ['React', 'CSS'], cv: ['Python', 'react'], extracted: ['Docker'], learning: ['Jest'] } });
  await Profile.create({ userId: bob._id, skills: { manual: ['React'] } });
});

afterAll(async () => {
  await flushQuizGradingRetries();
  await flushLlmDeletes(); // the admin-delete test's background AIServices calls, before the fake AI closes
  await flushEmbeddingSync();
  await flushInterviewDeletes();
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await dropTestDb();
});

beforeEach(async () => {
  await flushQuizGradingRetries();
  Object.assign(ai, { calls: [], assemble: null, grade: null, up: true });
  await QuizAttempt.deleteMany({});
  await LearningPath.deleteMany({});
  await Profile.updateMany({}, { $set: { verifiedSkills: [] } });
  await consent(alice);
  await consent(bob);
});

// ── consent ───────────────────────────────────────────────────────────────────
describe('consent and auth', () => {
  test('every endpoint needs a token and the current AI consent', async () => {
    expect((await request(app).get('/api/skill-verification/skills')).status).toBe(401);
    await User.updateOne({ _id: alice._id }, { $set: { 'aiConsent.version': '2026-01-01' } });
    const id = '0123456789abcdef01234567';
    for (const res of [await skills(), await start({ skill: 'React', mode: 'full' }), await getQuiz(id),
      await save(id, { answers: [] }), await submit(id)]) {
      expect(res.status).toBe(403);
      expect(res.body.code).toBe('AI_CONSENT_REQUIRED');
    }
    expect(ai.calls).toEqual([]);
  });
});

// ── skills list ───────────────────────────────────────────────────────────────
describe('GET /skills', () => {
  test('every profile skill from all sources, once, with attempts left and the in-progress attempt', async () => {
    const quiz = await start({ skill: 'React', mode: 'full' });
    const res = await skills();
    expect(res.status).toBe(200);
    expect(res.body.data.map((s) => [s.skill, s.source])).toEqual([['React', 'manual'], ['CSS', 'manual'],
      ['Python', 'cv'], ['Docker', 'github'], ['Jest', 'learning']]);
    const react = res.body.data[0];
    expect(react.attemptsLeft).toEqual({ full: 2, practice: 5 });
    expect(react.inProgressAttemptId).toBe(quiz.body.data.id);
    expect(react.verified).toBeNull();
    expect(res.body.limits).toEqual({ full: 3, practice: 5, minutes: 30, timezone: 'Asia/Karachi', verifiedPercent: 70 }); // audit L3
  });
});

// ── creation ──────────────────────────────────────────────────────────────────
describe('POST /quizzes', () => {
  test('a full quiz: 20 questions WITHOUT answers; the AI gets the skill, the mode and the learning-path sub-topics', async () => {
    await LearningPath.create({ userId: alice._id, professionId: 'curated:frontend-developer', title: 'Frontend',
      modules: [{ key: 'react', skill: 'React', subtopics: ['Components', 'Hooks', 'State'] }] });
    const res = await start({ skill: 'react', mode: 'full' });
    expect(res.status).toBe(201);
    const q = res.body.data;
    expect(q.status).toBe('in_progress');
    expect(q.skill).toBe('React');
    expect(q.questions).toHaveLength(20);
    expect(new Date(q.expiresAt) - new Date(q.startedAt)).toBe(30 * 60 * 1000);
    const text = JSON.stringify(res.body);
    for (const leak of ['correctIndex', 'correct_index', 'explanation', 'keyPoints', 'key_points', 'Because ', 'point one']) {
      expect(text).not.toContain(leak);
    }
    expect(q.questions.filter((x) => x.type === 'mcq').every((x) => x.options.length === 4)).toBe(true);
    const [call] = callsTo('assemble');
    expect(call.body).toEqual({ skill: 'React', mode: 'full', hint_subtopics: ['Components', 'Hooks', 'State'] });
    expect(call.headers['x-user-id']).toBe(String(alice._id));
    expect(call.headers['x-internal-key']).toBeTruthy();
    const stored = await QuizAttempt.findById(q.id).lean();
    expect(stored.questions[0].correctIndex).toBeDefined(); // kept on the server
    expect(stored.questions.filter((x) => x.type === 'mcq').every((x) => [...x.order].sort().join() === '0,1,2,3')).toBe(true);
  });

  test('options are shuffled per attempt and shown through the shuffle map', async () => {
    const res = await start({ skill: 'React', mode: 'full' });
    const stored = await QuizAttempt.findById(res.body.data.id).lean();
    for (const [i, q] of stored.questions.entries()) {
      if (q.type === 'mcq') expect(res.body.data.questions[i].options).toEqual(q.order.map((k) => q.options[k]));
    }
  });

  test('the skill must be in the profile; validation errors', async () => {
    expect((await start({ skill: 'Rust', mode: 'full' })).body.code).toBe('SKILL_NOT_IN_PROFILE');
    expect((await start({ skill: '', mode: 'full' })).status).toBe(400);
    expect((await start({ skill: 'React', mode: 'exam' })).status).toBe(400);
    expect((await start({ skill: 'React', mode: 'practice' })).status).toBe(400); // needs fromAttemptId
    expect((await start({ skill: 'React', mode: 'full', userId: 'x' })).status).toBe(400);
    expect(ai.calls).toEqual([]);
  });

  test('one in-progress attempt per skill: starting again returns it without a new AI call', async () => {
    const first = await start({ skill: 'React', mode: 'full' });
    const again = await start({ skill: 'React', mode: 'full' });
    expect(again.status).toBe(200);
    expect(again.body.resumed).toBe(true);
    expect(again.body.data.id).toBe(first.body.data.id);
    expect(callsTo('assemble')).toHaveLength(1);
    expect((await start({ skill: 'CSS', mode: 'full' })).status).toBe(201); // another skill is separate
  });

  test('daily limits: full 3, practice 5, counted separately; a failed build is not counted; expired attempts count', async () => {
    for (let i = 0; i < 3; i += 1) {
      const r = await start({ skill: 'React', mode: 'full' });
      expect(r.status).toBe(201);
      await QuizAttempt.updateOne({ _id: r.body.data.id }, { $set: { status: i === 0 ? 'expired' : 'graded',
        result: { percent: 40, level: 'Not yet', weakSubtopics: ['Hooks'] }, gradedAt: new Date() } });
    }
    const limited = await start({ skill: 'React', mode: 'full' });
    expect(limited.status).toBe(429);
    expect(limited.body.code).toBe('QUIZ_DAILY_LIMIT');
    expect(limited.body.message).toMatch(/The limit resets at 12:00 AM Pakistan time\.$/); // Asia/Karachi day (audit M1)
    expect(callsTo('assemble')).toHaveLength(3);
    const graded = await QuizAttempt.findOne({ status: 'graded' });
    for (let i = 0; i < 5; i += 1) {
      const p = await start({ skill: 'React', mode: 'practice', fromAttemptId: String(graded._id) });
      expect(p.status).toBe(201);
      await QuizAttempt.updateOne({ _id: p.body.data.id }, { $set: { status: 'expired' } });
    }
    expect((await start({ skill: 'React', mode: 'practice', fromAttemptId: String(graded._id) })).body.code).toBe('QUIZ_DAILY_LIMIT');
    // a failed build (CSS) is not counted
    ai.assemble = [502, { success: false, code: 'QUIZ_GENERATION_FAILED', message: 'internal detail' }];
    const failed = await start({ skill: 'CSS', mode: 'full' });
    expect(failed.status).toBe(502);
    expect(failed.body.message).toMatch(/not counted/);
    expect((await skills()).body.data.find((s) => s.skill === 'CSS').attemptsLeft).toEqual({ full: 3, practice: 5 });
  });

  test('the Asia/Karachi day starts at 19:00 UTC', () => {
    expect(karachiDayStart(new Date('2026-12-03T18:59:59Z')).toISOString()).toBe('2026-12-02T19:00:00.000Z');
    expect(karachiDayStart(new Date('2026-12-03T19:00:00Z')).toISOString()).toBe('2026-12-03T19:00:00.000Z');
  });

  test('practice uses the weak sub-topics of the graded full attempt (owner, same skill)', async () => {
    const full = await gradedFull({ right: (q) => q.subtopic !== 'Hooks' && q.subtopic !== 'Testing' });
    expect(full.body.data.result.weakSubtopics.sort()).toEqual(['Hooks', 'Testing']);
    const res = await start({ skill: 'React', mode: 'practice', fromAttemptId: full.body.data.id });
    expect(res.status).toBe(201);
    expect(callsTo('assemble').at(-1).body).toEqual({ skill: 'React', mode: 'practice', weak_subtopics: expect.any(Array) });
    expect(callsTo('assemble').at(-1).body.weak_subtopics.sort()).toEqual(['Hooks', 'Testing']);
    expect(res.body.data.questions).toHaveLength(5);
    expect((await start({ skill: 'React', mode: 'practice', fromAttemptId: full.body.data.id }, bob)).status).toBe(404);
  });

  test('AI errors become clear messages without internals', async () => {
    const cases = [
      [[503, { success: false, code: 'ASSESSMENT_KEY_MISSING', message: 'GEMINI_API_KEY_ASSESSMENT missing' }], 503, 'QUIZ_UNAVAILABLE'],
      [[429, { success: false, code: 'LLM_RATE_LIMITED', message: 'x' }, { 'Retry-After': '40' }], 429, 'QUIZ_BUSY'],
      [[429, { success: false, code: 'LLM_QUOTA_EXCEEDED', message: 'x' }], 429, 'AI_DAILY_LIMIT'],
      [[503, { success: false, code: 'MODEL_LOADING', message: 'x' }], 503, 'QUIZ_UNAVAILABLE'],
    ];
    for (const [answer, status, code] of cases) {
      ai.assemble = answer;
      const res = await start({ skill: 'React', mode: 'full' });
      expect([res.status, res.body.code]).toEqual([status, code]);
      expect(JSON.stringify(res.body)).not.toMatch(/GEMINI|ASSESSMENT_KEY|LLM_/);
      if (code === 'QUIZ_BUSY') expect(res.headers['retry-after']).toBe('40');
    }
    ai.up = false;
    expect((await start({ skill: 'React', mode: 'full' })).body.code).toBe('QUIZ_UNAVAILABLE');
    expect(await QuizAttempt.countDocuments({})).toBe(0);
  });
});

// ── reading, autosave, expiry ─────────────────────────────────────────────────
describe('reading, autosave and time', () => {
  test('owner only; no answers before grading, also while grading', async () => {
    const q = await start({ skill: 'React', mode: 'full' });
    expect((await getQuiz(q.body.data.id, bob)).status).toBe(404);
    expect((await getQuiz('not-an-id')).status).toBe(404);
    ai.grade = [502, { success: false, code: 'QUIZ_GRADING_FAILED' }];
    process.env.QUIZ_GRADING_RETRY_DELAYS_MS = '0'; // one immediate retry ('' would fall back to the real delays)
    await submit(q.body.data.id, { answers: await answersFor(q.body.data.id) });
    process.env.QUIZ_GRADING_RETRY_DELAYS_MS = '0,0,0';
    await flushQuizGradingRetries();
    const res = await getQuiz(q.body.data.id);
    expect(res.body.data.status).toBe('grading');
    expect(JSON.stringify(res.body)).not.toMatch(/correctIndex|explanation|keyPoints|Because |point one/);
  });

  test('autosave merges answers; wrong answer kinds and unknown questions are refused', async () => {
    const q = (await start({ skill: 'React', mode: 'full' })).body.data;
    const mcq = q.questions.find((x) => x.type === 'mcq');
    const short = q.questions.find((x) => x.type === 'short');
    let res = await save(q.id, { answers: [{ questionId: mcq.id, choice: 2 }, { questionId: short.id, text: 'draft' }] });
    expect(res.status).toBe(200);
    res = await save(q.id, { answers: [{ questionId: mcq.id, choice: 1 }] });
    expect(res.body.data.answers).toEqual(expect.arrayContaining([{ questionId: mcq.id, choice: 1, text: '' },
      { questionId: short.id, choice: null, text: 'draft' }]));
    expect((await save(q.id, { answers: [{ questionId: mcq.id, text: 'x' }] })).status).toBe(400);
    expect((await save(q.id, { answers: [{ questionId: short.id, choice: 1 }] })).status).toBe(400);
    expect((await save(q.id, { answers: [{ questionId: 'nope', choice: 1 }] })).status).toBe(400);
    expect((await save(q.id, { answers: [{ questionId: short.id, text: 'x'.repeat(1001) }] })).status).toBe(400);
    expect((await save(q.id, { answers: [{ questionId: mcq.id, choice: 1 }] }, bob)).status).toBe(404);
  });

  test('submit within the 30 s grace is accepted; later it expires (counted, no score); stale attempts expire on read', async () => {
    const a = (await start({ skill: 'React', mode: 'full' })).body.data;
    await QuizAttempt.updateOne({ _id: a.id }, { $set: { expiresAt: new Date(Date.now() - GRACE_MS + 5000) } });
    const gradedA = (await submit(a.id, { answers: await answersFor(a.id) })).body.data;
    expect(gradedA.status).toBe('graded');
    expect(gradedA.result.verified).toBe(['Advanced', 'Intermediate'].includes(gradedA.result.level)); // the backend verdict (audit L3)

    const b = (await start({ skill: 'React', mode: 'full' })).body.data;
    await QuizAttempt.updateOne({ _id: b.id }, { $set: { expiresAt: new Date(Date.now() - GRACE_MS - 1000) } });
    const late = await submit(b.id, { answers: await answersFor(b.id) });
    expect([late.status, late.body.code]).toEqual([409, 'QUIZ_EXPIRED']);
    const stored = await QuizAttempt.findById(b.id).lean();
    expect(stored.status).toBe('expired');
    expect(stored.result?.percent).toBeUndefined();
    expect(callsTo('grade')).toHaveLength(1); // only the first attempt was graded

    const c = (await start({ skill: 'React', mode: 'full' })).body.data;
    await QuizAttempt.updateOne({ _id: c.id }, { $set: { expiresAt: new Date(Date.now() - GRACE_MS - 1000) } });
    expect((await getQuiz(c.id)).body.data.status).toBe('expired');
    expect((await save(c.id, { answers: [] })).body.code).toBe('QUIZ_EXPIRED');
    expect((await skills()).body.data[0].attemptsLeft.full).toBe(0); // expired attempts count
  });

  test('a second submit is refused', async () => {
    const q = (await start({ skill: 'React', mode: 'full' })).body.data;
    await submit(q.id, { answers: await answersFor(q.id) });
    const again = await submit(q.id);
    expect([again.status, again.body.code]).toEqual([409, 'QUIZ_ALREADY_SUBMITTED']);
  });
});

// ── scoring ───────────────────────────────────────────────────────────────────
describe('scoring', () => {
  test('weights 1/2/3, MCQ all-or-nothing, short = AI score × weight; per sub-topic; weak < 60 %', async () => {
    const q = (await start({ skill: 'React', mode: 'full' })).body.data;
    const scores = [1, 0.5, 0, 2 / 3]; // the 4 short answers, in slot order
    ai.grade = (body) => [200, { success: true, data: { attempt_id: body.attempt_id, prompt_ref: 'quiz_grade@v1',
      items: body.items.map((it, n) => ({ question_id: it.question_id, score: Number(scores[n].toFixed(4)),
        covered: Math.round(scores[n] * 3), total: 3, covered_key_points: [], feedback: 'f' })) } }];
    // MCQ: right only on easy questions (6 × 1 point)
    const res = await submit(q.id, { answers: await answersFor(q.id, { right: (x) => x.difficulty === 'easy' }) });
    expect(res.status).toBe(200);
    const r = res.body.data.result;
    // total = 6×1 + 8×2 + 6×3 = 40; earned = 6 (easy MCQ) + shorts: slot 11 (medium, 2)×1 + slot 14 (medium)×0.5
    // + slot 17 (hard, 3)×0 + slot 20 (hard)×0.6667
    expect(r.total).toBe(40);
    expect(r.earned).toBeCloseTo(6 + 2 + 1 + 0 + 2, 1);
    expect(r.percent).toBeCloseTo(27.5, 1);
    expect(r.level).toBe('Not yet');
    expect(r.bySubtopic.map((s) => s.subtopic).sort()).toEqual([...SUBTOPICS].sort());
    expect(r.bySubtopic.every((s) => s.weak === s.percent < 60)).toBe(true);
    expect(r.weakSubtopics).toEqual(r.bySubtopic.filter((s) => s.weak).sort((a, b) => a.percent - b.percent).map((s) => s.subtopic));
    // after grading: answers, explanations and per-question feedback
    const shown = res.body.data.questions;
    const stored = await QuizAttempt.findById(q.id).lean();
    for (const [i, x] of shown.entries()) {
      expect(x.explanation).toBe(stored.questions[i].explanation);
      if (x.type === 'mcq') expect(x.options[x.correctIndex]).toBe(stored.questions[i].options[stored.questions[i].correctIndex]);
      else expect(x.keyPoints).toEqual(['point one', 'point two', 'point three']);
      expect(x.result.max).toBe(x.weight);
    }
    expect(shown.find((x) => x.type === 'short').result.feedback).toBe('f');
    expect(callsTo('grade')[0].body.automatic_retry).toBe(false);
    expect(callsTo('grade')[0].body.items).toHaveLength(4);
  });

  test('empty short answers score 0 without calling the AI', async () => {
    const q = (await start({ skill: 'React', mode: 'full' })).body.data;
    const res = await submit(q.id, { answers: await answersFor(q.id, { text: () => '   ' }) });
    // 16 MCQ right: easy 6×1 + medium 6×2 + hard 4×3 = 30 of 40 (the 4 shorts: 2+2+3+3 = 10 points, all 0)
    expect(res.body.data.result.earned).toBe(30);
    expect(res.body.data.result.percent).toBe(75);
    expect(callsTo('grade')).toHaveLength(0);
  });

  test('level boundaries', () => {
    expect([100, 85, 84.9, 70, 69.9, 50, 49.9, 0].map(scoring.levelFor)).toEqual(['Advanced', 'Advanced', 'Intermediate',
      'Intermediate', 'Developing', 'Developing', 'Not yet', 'Not yet']);
    expect(scoring.isVerifiedLevel('Intermediate') && !scoring.isVerifiedLevel('Developing')).toBe(true);
  });

  test('the best verified score is kept; a lower later result never removes it; below 70 % never verifies', async () => {
    await gradedFull({ text: () => '' }); // 30 / 40 = 75 % → Intermediate
    let v = (await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills;
    expect(v).toHaveLength(1);
    expect(v[0]).toMatchObject({ skill: 'React', skillKey: 'react', level: 'Intermediate', score: 75 });
    await gradedFull(); // 100 % → Advanced
    v = (await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills;
    expect(v.map((x) => [x.level, x.score])).toEqual([['Advanced', 100]]);
    await gradedFull({ right: () => false, text: () => '' }); // 0 % → Not yet; Advanced 100 kept
    v = (await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills;
    expect(v.map((x) => [x.level, x.score])).toEqual([['Advanced', 100]]);
    const list = (await skills()).body.data[0];
    expect(list.verified).toMatchObject({ level: 'Advanced', score: 100 });
    expect(list.lastFull).toMatchObject({ percent: 0, level: 'Not yet' });
  });

  test('Module 10 batch 2: the configured pass mark grades new quizzes; an invalid stored value → 70', async () => {
    const { default: SystemConfig } = await import('../backend/admin/models/SystemConfig.js');
    const { clearSettingsCache } = await import('../backend/services/adminSettings.js');
    const setPass = async (value) => {
      await SystemConfig.updateOne({ key: 'quiz.passMark' }, { $set: { value } }, { upsert: true });
      clearSettingsCache();
    };
    try {
      await setPass(80);
      const r = (await gradedFull({ text: () => '' })).body.data.result; // 75 % < 80 → Developing, not verified
      expect(r).toMatchObject({ percent: 75, level: 'Developing', verified: false, passMark: 80 });
      expect((await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills || []).toHaveLength(0);
      expect((await skills()).body.limits.verifiedPercent).toBe(80);
      await setPass(200); // invalid → the default 70
      const again = (await gradedFull({ text: () => '' })).body.data.result;
      expect(again).toMatchObject({ percent: 75, level: 'Intermediate', verified: true, passMark: 70 });
    } finally {
      await SystemConfig.deleteMany({ key: 'quiz.passMark' });
      clearSettingsCache();
    }
    expect([[55, 50], [49, 50], [89, 90], [90, 90], [84, 80], [85, 80]].map(([p, pass]) => scoring.levelFor(p, pass)))
      .toEqual(['Intermediate', 'Not yet', 'Developing', 'Advanced', 'Intermediate', 'Advanced']);
  });

  test('practice never changes the level or the verified skills', async () => {
    const full = await gradedFull({ right: (q) => q.subtopic !== 'Hooks' }); // weak: Hooks
    const before = (await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills;
    const p = (await start({ skill: 'React', mode: 'practice', fromAttemptId: full.body.data.id })).body.data;
    const res = await submit(p.id, { answers: await answersFor(p.id) });
    expect(res.body.data.result.percent).toBe(100);
    expect(res.body.data.result.level).toBeUndefined();
    expect((await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills).toEqual(before);
  });
});

// ── grading failures ──────────────────────────────────────────────────────────
describe('grading retry', () => {
  test('a failed grading → 202 "grading"; the background retry (automatic_retry) grades it', async () => {
    ai.grade = (body, n) => (n <= 2 ? [502, { success: false, code: 'QUIZ_GRADING_FAILED', message: 'x' }] : null);
    const q = (await start({ skill: 'React', mode: 'full' })).body.data;
    const res = await submit(q.id, { answers: await answersFor(q.id) });
    expect(res.status).toBe(202);
    expect(res.body.data.status).toBe('grading');
    expect(res.body.data.message).toMatch(/still grading/);
    await flushQuizGradingRetries();
    const done = await getQuiz(q.id);
    expect(done.body.data.status).toBe('graded');
    const grades = callsTo('grade');
    expect(grades.map((c) => c.body.automatic_retry)).toEqual([false, true, true]);
    expect((await QuizAttempt.findById(q.id).lean()).gradingRetries).toBe(2);
  });

  test('after 3 failed retries it stays "grading" with a clear message', async () => {
    ai.grade = [503, { success: false, code: 'LLM_UNAVAILABLE', message: 'x' }];
    const q = (await start({ skill: 'React', mode: 'full' })).body.data;
    await submit(q.id, { answers: await answersFor(q.id) });
    await flushQuizGradingRetries();
    const res = await getQuiz(q.id);
    expect(res.body.data.status).toBe('grading');
    expect(res.body.data.message).toMatch(/could not grade your written answers yet/);
    expect(callsTo('grade')).toHaveLength(4); // the submit + 3 retries
    expect((await QuizAttempt.findById(q.id).lean()).gradingRetries).toBe(3);
  });
});

// ── recovery after a restart; account deletion ────────────────────────────────
describe('grading recovery', () => {
  /** An attempt left "grading" by a stopped Core: answers saved, `retries` used, lease as given. */
  const leftGrading = async ({ retries = 1, lease } = {}) => {
    const q = (await start({ skill: 'React', mode: 'full' })).body.data;
    await save(q.id, { answers: await answersFor(q.id) });
    await QuizAttempt.updateOne({ _id: q.id }, { $set: { status: 'grading', submittedAt: new Date(), gradingRetries: retries,
      gradingError: { code: 'LLM_UNAVAILABLE', message: 'x' }, ...(lease ? { gradingLease: lease } : {}) } });
    return q.id;
  };

  test('Core start resumes a grading attempt with the same retry rules (automatic_retry, count continues)', async () => {
    const id = await leftGrading({ retries: 1, lease: { token: 'dead-process', until: new Date(Date.now() - 1000) } });
    expect(await resumePendingGrading()).toBe(1);
    await flushQuizGradingRetries();
    const doc = await QuizAttempt.findById(id).lean();
    expect(doc.status).toBe('graded');
    expect(doc.gradingRetries).toBe(2);
    expect(doc.gradingLease?.token).toBeUndefined();
    expect(callsTo('grade').map((c) => c.body.automatic_retry)).toEqual([true]);
  });

  test('a live lease is respected; out-of-retries attempts are not resumed', async () => {
    const owned = await leftGrading({ lease: { token: 'other-job', until: new Date(Date.now() + 60000) } });
    expect(await resumePendingGrading()).toBe(0);
    await getQuiz(owned);
    await flushQuizGradingRetries();
    expect((await QuizAttempt.findById(owned).lean()).status).toBe('grading');
    await QuizAttempt.deleteMany({});
    const done = await leftGrading({ retries: 3 });
    expect(await resumePendingGrading()).toBe(0);
    await getQuiz(done);
    await flushQuizGradingRetries();
    expect(callsTo('grade')).toHaveLength(0);
  });

  test('GET restarts grading when no job owns the attempt', async () => {
    const id = await leftGrading();
    const res = await getQuiz(id);
    expect(res.body.data.status).toBe('grading');
    await flushQuizGradingRetries();
    expect((await getQuiz(id)).body.data.status).toBe('graded');
    expect(callsTo('grade')).toHaveLength(1);
  });

  test('concurrent resumes (startup, two jobs, two GETs) grade the attempt once', async () => {
    const id = await leftGrading();
    let release;
    const gate = new Promise((r) => { release = r; });
    const slow = (body) => gate.then(() => [200, { success: true, data: { attempt_id: body.attempt_id, prompt_ref: 'quiz_grade@v1',
      items: body.items.map((it) => ({ question_id: it.question_id, score: 1, covered: 3, total: 3, covered_key_points: [0, 1, 2], feedback: 'ok' })) } }]);
    ai.grade = slow; // the first job's grading call waits while the others try to start
    // two direct jobs (not awaited: the winner waits for the gate), the startup sweep and two GETs, all at once
    resumeGrading(id, alice._id);
    resumeGrading(id, alice._id);
    await Promise.all([resumePendingGrading(), getQuiz(id), getQuiz(id)]);
    await new Promise((r) => setTimeout(r, 200)); // let any job that did start reach the AI
    release();
    await flushQuizGradingRetries();
    expect(callsTo('grade')).toHaveLength(1);
    const doc = await QuizAttempt.findById(id).lean();
    expect(doc.status).toBe('graded');
    expect(doc.gradingRetries).toBe(2);
  });
});

describe('account deletion', () => {
  test('deleting a user (admin) also deletes their quiz attempts and learning paths (and asks InterviewService); other users keep theirs', async () => {
    process.env.INTERVIEW_SERVICE_URL = process.env.AI_SERVICE_URL; // the fake AI answers the interview delete too
    const admin = await User.create({ name: 'Admin Test', email: 'sv-admin@example.com', password: 'admin1234', role: 'Admin' });
    const carol = await User.create({ name: 'Carol Test', email: 'sv-carol@example.com', password: 'abcd1234' });
    await Profile.create({ userId: carol._id, skills: { manual: ['React'] } });
    await consent(carol);
    await start({ skill: 'React', mode: 'full' }, carol);
    await start({ skill: 'React', mode: 'full' }); // alice's
    await LearningPath.create({ userId: carol._id, professionId: 'curated:frontend-developer', title: 'Frontend', modules: [] });
    await LearningPath.create({ userId: alice._id, professionId: 'curated:frontend-developer', title: 'Frontend', modules: [] });
    const res = await as(request(app).delete(`/api/admin/users/${carol._id}`), admin);
    expect(res.status).toBe(200);
    expect(await QuizAttempt.countDocuments({ userId: carol._id })).toBe(0);
    expect(await LearningPath.countDocuments({ userId: carol._id })).toBe(0);
    expect(await QuizAttempt.countDocuments({ userId: alice._id })).toBe(1);
    expect(await LearningPath.countDocuments({ userId: alice._id })).toBe(1);
    await flushInterviewDeletes();
    const del = ai.calls.find((c) => c.path === `/internal/users/${carol._id}/interviews`);
    expect(del).toBeTruthy();
    expect(del.headers['x-internal-key']).toBe(process.env.INTERNAL_API_KEY);
    process.env.INTERVIEW_SERVICE_URL = 'http://127.0.0.1:9';
  });

  test('InterviewService down: the account is still deleted; the failure is logged without details', async () => {
    const admin = await User.create({ name: 'Admin Two', email: 'sv-admin2@example.com', password: 'admin1234', role: 'Admin' });
    const dave = await User.create({ name: 'Dave Test', email: 'sv-dave@example.com', password: 'abcd1234' });
    const res = await as(request(app).delete(`/api/admin/users/${dave._id}`), admin);
    expect(res.status).toBe(200);
    expect(await User.exists({ _id: dave._id })).toBeNull();
    await flushInterviewDeletes();
    const { default: ErrorLog } = await import('../backend/models/ErrorLog.js');
    const entry = await ErrorLog.findOne({ errorType: 'INTERVIEW_DELETE_FAILED' }).lean();
    expect(entry.message).toBe("Could not delete the user's mock interviews: unreachable");
  });
});
