import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Module 7 Part 4b: role assessment in CoreServices with a fake AIServices over HTTP — the role must be one of the
// user's career matches; skill selection (required first, then optional, match order, at most 10, any-of → the held
// option else the first); 2 per role and day (failed build not counted), one in progress per role; no answers before
// grading; instant scoring (readiness, per skill strong / partial / gap, held / missing); verified skills untouched;
// owner only; consent; GET /roles.

process.env.LLM_DELETE_RETRY_DELAYS_MS = '0,0';

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');
const { default: QuizAttempt } = await import('../backend/models/QuizAttempt.js');
const { default: LearningPath } = await import('../backend/models/LearningPath.js');
const { AI_CONSENT_VERSION } = await import('../backend/constants/aiConsent.js');
const { selectRoleSkills, flushQuizGradingRetries } = await import('../backend/controllers/skillVerificationController.js');
const { roleLabelFor } = await import('../backend/services/quizScoring.js');

const ROLE = 'curated:frontend-developer';
const OTHER = 'curated:backend-developer';
const row = (name, status, extra = {}) => ({ name, key: name.toLowerCase(), status, credit: status === 'matched' ? 1 : 0, ...extra });
const MEMBER = {
  profession_id: ROLE, title: 'Frontend Developer',
  required: [
    row('Python', 'matched', { via: { name: 'Python', source: 'manual' } }),
    row('React / Angular', 'matched', { via: { name: 'angular', source: 'manual', group: true },
      group: { phrase: 'React / Angular', alternatives: ['React', 'Angular'] } }),
    row('Vue / Svelte', 'missing', { group: { phrase: 'Vue / Svelte', alternatives: ['Vue', 'Svelte'] } }),
    row('SQL', 'related', { via: { name: 'MySQL', similarity: 0.8 } }),
  ],
  optional: ['Python', 'Docker', 'Git', 'Linux', 'AWS', 'Kubernetes', 'Java', 'TypeScript', 'Go'].map((n) => row(n, 'missing')),
};
const EXPECTED = ['Python', 'Angular', 'Vue', 'SQL', 'Docker', 'Git', 'Linux', 'AWS', 'Kubernetes', 'Java'];

let qCounter = 0;
const hexId = () => (qCounter += 1).toString(16).padStart(24, 'b');
const roleQuiz = (skills) => ({
  skills: skills.map((s) => ({ skill: s, skill_key: s.toLowerCase(), subtopics_source: 'general', questions: 3 })),
  questions: skills.flatMap((s, i) => ['easy', 'medium', 'hard'].map((d, k) => {
    const id = hexId();
    return { id, slot: i * 3 + k + 1, skill: s, skill_key: s.toLowerCase(), type: 'mcq', difficulty: d, weight: k + 1,
      subtopic: 'general', stem: `Q ${id}?`, options: [0, 1, 2, 3].map((n) => `${id} option ${n}`), correct_index: (i + k) % 4,
      explanation: `Because ${id}.`, prompt_ref: 'quiz_role@v1', source: 'generated' };
  })),
  prompt_refs: { questions: ['quiz_role@v1'] }, reused: 0, generated: skills.length * 3, unfilled: 0,
});

const ai = { calls: [], detail: null, list: null, assemble: null };
const server = http.createServer((req, res) => {
  const chunks = [];
  req.on('data', (c) => chunks.push(c));
  req.on('end', () => {
    const call = { method: req.method, path: req.url, headers: req.headers, body: chunks.length ? JSON.parse(Buffer.concat(chunks).toString()) : null };
    ai.calls.push(call);
    const json = (status, body, headers = {}) => { res.writeHead(status, { 'Content-Type': 'application/json', ...headers }); res.end(JSON.stringify(body)); };
    if (req.url === '/internal/matching/matches') {
      return json(...(ai.list || [200, { success: true, data: { results: [
        { profession_id: ROLE, title: 'Frontend Developer', category: 'Web', score: 60 },
        { profession_id: OTHER, title: 'Backend Developer', category: 'Web', score: 40 }] } }]));
    }
    if (req.url.startsWith('/internal/matching/matches/')) {
      const pid = decodeURIComponent(req.url.split('/').pop());
      if (ai.detail) return json(...ai.detail);
      if (pid === ROLE) return json(200, { success: true, data: { profession_id: ROLE, title: 'Frontend Developer', members: [MEMBER] } });
      if (pid === OTHER) {
        return json(200, { success: true, data: { profession_id: OTHER, title: 'Backend Developer',
          members: [{ profession_id: OTHER, title: 'Backend Developer', required: [row('Go', 'missing')], optional: [] }] } });
      }
      return json(404, { success: false, code: 'PROFESSION_NOT_FOUND', message: 'not found' });
    }
    if (req.url === '/internal/quiz/assemble_role') {
      if (typeof ai.assemble === 'function') return json(200, { success: true, data: ai.assemble(call.body.skills) });
      if (ai.assemble) return json(...ai.assemble);
      return json(200, { success: true, data: roleQuiz(call.body.skills) });
    }
    if (req.url === '/internal/llm/user-data' || req.url.startsWith('/internal/embeddings/users/')) return json(200, { success: true });
    return json(404, { success: false });
  });
});
const callsTo = (p) => ai.calls.filter((c) => c.path === p);

let alice; let bob;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const as = (r, user = alice) => r.set('Authorization', `Bearer ${sign(user)}`);
const consent = (user) => User.updateOne({ _id: user._id }, { $set: { aiConsent: { granted: true, version: AI_CONSENT_VERSION, provider: 'Google Gemini' } } });
const startRole = (professionId = ROLE, user = alice) => as(request(app).post('/api/skill-verification/quizzes'), user).send({ mode: 'role', professionId });
const submit = (id, body = {}, user = alice) => as(request(app).post(`/api/skill-verification/quizzes/${id}/submit`), user).send(body);
const roles = (user = alice) => as(request(app).get('/api/skill-verification/roles'), user);

beforeAll(async () => {
  await new Promise((r) => server.listen(0, r));
  process.env.AI_SERVICE_URL = `http://localhost:${server.address().port}`;
  await connectTestDb();
  await QuizAttempt.syncIndexes();
  alice = await User.create({ name: 'Alice Test', email: 'ra-alice@example.com', password: 'abcd1234' });
  bob = await User.create({ name: 'Bob Test', email: 'ra-bob@example.com', password: 'abcd1234' });
  await Profile.create({ userId: alice._id, skills: { manual: ['Python', 'angular'] },
    verifiedSkills: [{ skill: 'Python', skillKey: 'python', level: 'Intermediate', score: 72, verifiedAt: new Date() }] });
  await Profile.create({ userId: bob._id, skills: { manual: ['Go'] } });
});

afterAll(async () => {
  await flushQuizGradingRetries();
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await dropTestDb();
});

const SELECTED = [{ professionId: ROLE, title: 'Frontend Developer', selectedAt: new Date() },
  { professionId: OTHER, title: 'Backend Developer', selectedAt: new Date() }];
const targets = (user = alice) => as(request(app).get('/api/career-matches/targets'), user);
const selectRole = (professionId, user = alice) => as(request(app).post('/api/career-matches/targets'), user).send({ professionId });
const unselect = (professionId, user = alice) => as(request(app).delete(`/api/career-matches/targets/${encodeURIComponent(professionId)}`), user);

beforeEach(async () => {
  Object.assign(ai, { calls: [], detail: null, list: null, assemble: null });
  await QuizAttempt.deleteMany({});
  await LearningPath.deleteMany({});
  // Both test careers are selected (role assessment needs a selected career); the backfill already ran.
  await Profile.updateOne({ userId: alice._id }, { $set: { targetRoles: SELECTED, targetRolesBackfilled: true } });
  await consent(alice);
  await consent(bob);
});

describe('selection', () => {
  test('required first, then optional, in match order, at most 10, each once; any-of → the held option, else the first', () => {
    const skills = selectRoleSkills(MEMBER);
    expect(skills.map((s) => s.skill)).toEqual(EXPECTED);
    expect(skills.slice(0, 4).map((s) => [s.skill, s.requirement, s.held, s.matchStatus])).toEqual([
      ['Python', 'Python', true, 'matched'], ['Angular', 'React / Angular', true, 'matched'],
      ['Vue', 'Vue / Svelte', false, 'missing'], ['SQL', 'SQL', false, 'related']]);
    expect(selectRoleSkills({ required: [row('A / B', 'matched', { via: { name: 'C#' }, group: { alternatives: ['A', 'B'] } })] })
      .map((s) => s.skill)).toEqual(['C#']); // the user's own spelling when it is not one of the listed options
  });

  test('readiness labels', () => {
    expect([100, 70, 69.9, 50, 49.9, 0].map(roleLabelFor)).toEqual(['strong', 'strong', 'partial', 'partial', 'gap', 'gap']);
  });
});

describe('POST /quizzes (mode role)', () => {
  test('the role must be one of the user\'s career matches; validation', async () => {
    await Profile.updateOne({ userId: alice._id }, { $push: { targetRoles: { professionId: 'curated:astronaut', title: 'Astronaut' } } });
    const res = await startRole('curated:astronaut'); // selected earlier, but no longer a match
    expect([res.status, res.body.code]).toEqual([404, 'ROLE_NOT_MATCHED']);
    expect(callsTo('/internal/quiz/assemble_role')).toHaveLength(0);
    expect((await startRole('not a role')).status).toBe(400);
    expect((await as(request(app).post('/api/skill-verification/quizzes')).send({ mode: 'role', professionId: ROLE, skill: 'X' })).status).toBe(400);
    ai.detail = [503, { success: false, code: 'EMBEDDINGS_PENDING', message: 'Your skills are still being processed.' }, { 'Retry-After': '20' }];
    const pending = await startRole();
    expect([pending.status, pending.body.code, pending.headers['retry-after']]).toEqual([503, 'EMBEDDINGS_PENDING', '20']);
  });

  test('builds 3 MCQ per chosen skill, 40 minutes, without answers; the AI gets only the skill names', async () => {
    const res = await startRole();
    expect(res.status).toBe(201);
    const q = res.body.data;
    expect(q.mode).toBe('role');
    expect([q.professionId, q.roleTitle]).toEqual([ROLE, 'Frontend Developer']);
    expect(q.skills.map((s) => [s.skill, s.held])).toEqual(EXPECTED.map((s, i) => [s, i < 2]));
    expect(q.questions).toHaveLength(30);
    expect(q.questions[3]).toMatchObject({ skill: 'Angular', difficulty: 'easy', weight: 1, type: 'mcq' });
    expect(new Date(q.expiresAt) - new Date(q.startedAt)).toBe(40 * 60 * 1000);
    expect(JSON.stringify(res.body)).not.toMatch(/correctIndex|correct_index|explanation|Because /);
    const [call] = callsTo('/internal/quiz/assemble_role');
    expect(call.body).toEqual({ skills: EXPECTED });
    expect(call.headers['x-user-id']).toBe(String(alice._id));
  });

  test('one in progress per role; 2 per role and day; a failed build is not counted; roles are separate', async () => {
    const first = await startRole();
    expect((await startRole()).body).toMatchObject({ resumed: true, data: { id: first.body.data.id } });
    await QuizAttempt.updateOne({ _id: first.body.data.id }, { $set: { status: 'expired' } });
    ai.assemble = [502, { success: false, code: 'QUIZ_GENERATION_FAILED', message: 'x' }];
    expect((await startRole()).status).toBe(502); // not counted
    ai.assemble = null;
    const second = await startRole();
    expect(second.status).toBe(201);
    await QuizAttempt.updateOne({ _id: second.body.data.id }, { $set: { status: 'expired' } });
    const third = await startRole();
    expect([third.status, third.body.code]).toEqual([429, 'QUIZ_DAILY_LIMIT']);
    expect(third.body.message).toMatch(/The limit resets at 12:00 AM Pakistan time\.$/);
    expect((await startRole(OTHER)).status).toBe(201);
    const list = (await roles()).body.data;
    expect(list.find((r) => r.professionId === ROLE).attemptsLeft).toBe(0);
    expect(list.find((r) => r.professionId === OTHER).attemptsLeft).toBe(1);
  });
});

describe('scoring', () => {
  test('instant: readiness, per skill strong / partial / gap with held / missing; answers shown after; no AI grading', async () => {
    const q = (await startRole()).body.data;
    const stored = await QuizAttempt.findById(q.id).lean();
    const right = { Python: ['easy', 'medium', 'hard'], Angular: ['easy', 'hard'], Vue: ['medium', 'hard'] };
    const answers = stored.questions.map((x) => ({ questionId: x.id,
      choice: (right[x.skill] || []).includes(x.difficulty) ? x.order.indexOf(x.correctIndex) : x.order.indexOf((x.correctIndex + 1) % 4) }));
    const res = await submit(q.id, { answers });
    expect(res.status).toBe(200);
    const r = res.body.data.result;
    // 10 skills × (1 + 2 + 3) = 60 points; earned 6 (Python) + 4 (Angular) + 5 (Vue) = 15 → 25 %
    expect([r.earned, r.total, r.readiness, r.percent]).toEqual([15, 60, 25, 25]);
    expect(r.level).toBeUndefined();
    expect(r.bySkill.slice(0, 4).map((s) => [s.skill, s.percent, s.label, s.held])).toEqual([
      ['Python', 100, 'strong', true], ['Angular', 66.7, 'partial', true], ['Vue', 83.3, 'strong', false], ['SQL', 0, 'gap', false]]);
    expect(r.bySkill).toHaveLength(10);
    const shown = res.body.data.questions[0];
    expect(shown.options[shown.correctIndex]).toBe(stored.questions[0].options[stored.questions[0].correctIndex]);
    expect(shown.explanation).toMatch(/^Because /);
    expect(callsTo('/internal/quiz/grade')).toHaveLength(0);
  });

  test('never changes verified skills or levels; GET /roles shows the latest readiness', async () => {
    const before = (await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills;
    const q = (await startRole()).body.data;
    const stored = await QuizAttempt.findById(q.id).lean();
    await submit(q.id, { answers: stored.questions.map((x) => ({ questionId: x.id, choice: x.order.indexOf(x.correctIndex) })) });
    expect((await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills).toEqual(before);
    const fe = (await roles()).body.data.find((r) => r.professionId === ROLE);
    expect(fe).toMatchObject({ title: 'Frontend Developer', matchScore: 60, rank: 1, attemptsLeft: 1,
      latest: { attemptId: q.id, readiness: 100, strong: 10, gaps: [] } });
    const skills = (await as(request(app).get('/api/skill-verification/skills'))).body.data;
    expect(skills.find((s) => s.skill === 'Python').verified).toMatchObject({ level: 'Intermediate', score: 72 });
  });
});

describe('access', () => {
  test('owner only; consent required for /roles and role quizzes', async () => {
    const q = (await startRole()).body.data;
    expect((await as(request(app).get(`/api/skill-verification/quizzes/${q.id}`), bob)).status).toBe(404);
    expect((await submit(q.id, {}, bob)).status).toBe(404);
    await User.updateOne({ _id: alice._id }, { $set: { 'aiConsent.version': '2026-10-18' } });
    expect((await roles()).body.code).toBe('AI_CONSENT_REQUIRED');
    expect((await startRole()).body.code).toBe('AI_CONSENT_REQUIRED');
    expect((await request(app).get('/api/skill-verification/roles')).status).toBe(401);
  });

  test('career matching down → a clear 503', async () => {
    ai.list = [500, { success: false, code: 'INTERNAL', message: 'trace' }];
    const res = await roles();
    expect([res.status, res.body.code]).toEqual([503, 'MATCHING_UNAVAILABLE']);
    expect(JSON.stringify(res.body)).not.toMatch(/trace|INTERNAL/);
  });
});

// ── unfilled slots and answer limits (Part 4b follow-up) ─────────────────────
/** A role quiz where skill i got `counts[i]` questions (AIServices left the rest unfilled). */
const partialQuiz = (counts) => (skills) => {
  const full = roleQuiz(skills);
  const kept = full.questions.filter((q) => {
    const i = skills.indexOf(q.skill);
    return ['easy', 'medium', 'hard'].indexOf(q.difficulty) < (counts[i] ?? 3);
  });
  return { ...full, questions: kept, generated: kept.length, unfilled: full.questions.length - kept.length };
};
const allRight = async (id) => {
  const stored = await QuizAttempt.findById(id).lean();
  return stored.questions.map((x) => ({ questionId: x.id, choice: x.order.indexOf(x.correctIndex) }));
};

describe('unfilled slots', () => {
  test('0 questions → not_assessed (outside readiness); 1-2 → scored with partialCoverage', async () => {
    ai.assemble = partialQuiz([3, 3, 3, 3, 3, 1, 2, 0, 0, 0]); // 18 questions ≥ 15
    const q = (await startRole()).body.data;
    expect(q.questions).toHaveLength(18);
    const r = (await submit(q.id, { answers: await allRight(q.id) })).body.data.result;
    // skills in order: Python, Angular, Vue, SQL, Docker (3 each), Git (1), Linux (2), AWS, Kubernetes, Java (0)
    // readiness over the questions asked only: 5 × 6 + 1 (Git: easy) + 3 (Linux: easy + medium) = 34 of 34
    expect([r.earned, r.total, r.readiness]).toEqual([34, 34, 100]);
    const by = Object.fromEntries(r.bySkill.map((s) => [s.skill, s]));
    expect(by.Python).toMatchObject({ label: 'strong', questions: 3 });
    expect(by.Python.partialCoverage).toBeUndefined();
    expect(by.Git).toMatchObject({ label: 'strong', questions: 1, partialCoverage: true });
    expect(by.Linux).toMatchObject({ label: 'strong', questions: 2, partialCoverage: true });
    for (const s of ['AWS', 'Kubernetes', 'Java']) {
      expect(by[s]).toMatchObject({ label: 'not_assessed', questions: 0, total: 0, percent: null });
    }
    expect(r.bySkill).toHaveLength(10);
  });

  test('fewer than 15 questions → a clear error, no attempt, not counted; small roles need 3 per skill', async () => {
    ai.assemble = partialQuiz([3, 3, 3, 3, 2, 0, 0, 0, 0, 0]); // 14 questions
    const res = await startRole();
    expect([res.status, res.body.code]).toEqual([502, 'ROLE_TOO_FEW_QUESTIONS']);
    expect(res.body.message).toMatch(/not counted/);
    expect(await QuizAttempt.countDocuments({})).toBe(0);
    expect((await roles()).body.data.find((r) => r.professionId === ROLE).attemptsLeft).toBe(2);
    ai.assemble = null;
    expect((await startRole(OTHER)).status).toBe(201); // 1 skill → 3 questions is enough
  });
});

describe('answers per request', () => {
  test('role quizzes take up to 30 answers; skill quizzes still at most 20', async () => {
    const q = (await startRole()).body.data;
    const answers = await allRight(q.id);
    expect(answers).toHaveLength(30);
    expect((await as(request(app).put(`/api/skill-verification/quizzes/${q.id}/answers`)).send({ answers })).status).toBe(200);
    const skillQuiz = await QuizAttempt.create({ userId: alice._id, skill: 'Python', skillKey: 'python', mode: 'full',
      startedAt: new Date(), expiresAt: new Date(Date.now() + 30 * 60000),
      questions: [...Array(20).keys()].map((i) => ({ id: `q${i}`, type: 'mcq', difficulty: 'easy', weight: 1, subtopic: 'x',
        stem: 's', options: ['a', 'b', 'c', 'd'], correctIndex: 0, order: [0, 1, 2, 3] })) });
    const twenty = [...Array(20).keys()].map((i) => ({ questionId: `q${i}`, choice: 0 }));
    const put = (body) => as(request(app).put(`/api/skill-verification/quizzes/${skillQuiz._id}/answers`)).send(body);
    expect((await put({ answers: twenty })).status).toBe(200);
    const tooMany = await put({ answers: [...twenty, { questionId: 'q0', choice: 1 }] });
    expect([tooMany.status, tooMany.body.message]).toEqual([400, 'At most 20 answers per request.']);
    const sub = await as(request(app).post(`/api/skill-verification/quizzes/${skillQuiz._id}/submit`))
      .send({ answers: [...twenty, { questionId: 'q1', choice: 1 }] });
    expect(sub.status).toBe(400);
    const roleTooMany = await as(request(app).put(`/api/skill-verification/quizzes/${q.id}/answers`))
      .send({ answers: [...answers, answers[0]] });
    expect(roleTooMany.status).toBe(400); // 31 > 30
  });
});

// ── selected careers (Module 7: role assessment only for selected careers) ─────
describe('selected careers', () => {
  test('select (no AI call), select again, a career not in the matches, remove', async () => {
    await Profile.updateOne({ userId: alice._id }, { $set: { targetRoles: [] } });
    const res = await selectRole(ROLE);
    expect(res.status).toBe(201);
    expect(res.body.data.map((t) => [t.professionId, t.title])).toEqual([[ROLE, 'Frontend Developer']]);
    expect(callsTo('/internal/quiz/warm_role')).toHaveLength(0); // no warm-up: questions come when an assessment starts
    expect(ai.calls.filter((c) => c.path.startsWith('/internal/quiz/'))).toHaveLength(0);
    expect((await selectRole(ROLE)).body.alreadySelected).toBe(true);
    const notMatched = await selectRole('curated:astronaut');
    expect([notMatched.status, notMatched.body.code]).toEqual([404, 'ROLE_NOT_MATCHED']);
    expect((await selectRole('nonsense')).status).toBe(400);
    expect((await unselect(ROLE)).body.data).toEqual([]);
    expect((await targets()).body.data).toEqual([]);
    expect((await request(app).get('/api/career-matches/targets')).status).toBe(401);
  });

  test('existing learning paths count as selected, added once', async () => {
    await Profile.updateOne({ userId: alice._id }, { $set: { targetRoles: [], targetRolesBackfilled: false } });
    await LearningPath.create({ userId: alice._id, professionId: OTHER, title: 'Backend Developer', modules: [] });
    const first = await targets();
    expect(first.body.data.map((t) => t.professionId)).toEqual([OTHER]);
    await unselect(OTHER);
    expect((await targets()).body.data).toEqual([]); // a removed path career is not added back
    expect((await Profile.findOne({ userId: alice._id }).lean()).targetRolesBackfilled).toBe(true);
  });

  test('a career that is not selected → 403 ROLE_NOT_SELECTED, not counted, nothing sent to AI', async () => {
    await unselect(OTHER);
    const res = await startRole(OTHER);
    expect([res.status, res.body.code]).toEqual([403, 'ROLE_NOT_SELECTED']);
    expect(res.body.message).toMatch(/Select this career on Career Matches/);
    expect(callsTo('/internal/quiz/assemble_role')).toHaveLength(0);
    expect(await QuizAttempt.countDocuments({})).toBe(0);
  });

  test('GET /roles lists only the selected careers that are still matches', async () => {
    await unselect(OTHER);
    await Profile.updateOne({ userId: alice._id }, { $push: { targetRoles: { professionId: 'curated:astronaut', title: 'Astronaut' } } });
    const list = (await roles()).body.data;
    expect(list.map((r) => [r.professionId, r.rank])).toEqual([[ROLE, 1]]);
    expect(list[0].selectedAt).toBeTruthy();
  });
});


describe('selected careers: no limit', () => {
  test('more than 10 careers can be selected', async () => {
    await Profile.updateOne({ userId: alice._id }, { $set: { targetRoles: [] } });
    ai.detail = [200, { success: true, data: { title: 'Any', members: [{ profession_id: 'x', title: 'Any', required: [], optional: [] }] } }];
    for (let i = 0; i < 12; i += 1) expect((await selectRole(`curated:role-${i}`)).status).toBe(201);
    expect((await targets()).body.data).toHaveLength(12);
  });
});
