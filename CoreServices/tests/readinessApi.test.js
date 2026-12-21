import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Module 9: GET /api/readiness with a fake AIServices (career matches) and a fake InterviewService (interview
// summary) over HTTP. Checks the numbers end to end, proof source selection, learning "not_needed", interview per
// role, recommendations, no selected careers, each external service down on its own, auth, and that no other
// user's data is used.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');
const { default: QuizAttempt } = await import('../backend/models/QuizAttempt.js');
const { default: LearningPath } = await import('../backend/models/LearningPath.js');

const WEB = 'curated:web-developer';
const DATA = 'curated:data-analyst';
const OPS = 'curated:devops-engineer';
const GONE = 'curated:no-longer-matched';
const row = (name, status, via) => ({ name, key: name.toLowerCase(), status, ...(via ? { via: { name: via } } : {}) });
const member = (id, title, score, required) => ({ profession_id: id, title, score, required, optional: [] });
const DETAILS = {
  [WEB]: member(WEB, 'Web Developer', 72, [row('JavaScript', 'matched', 'JavaScript'), row('SQL', 'matched', 'SQL'),
    row('Docker', 'missing')]),
  [DATA]: member(DATA, 'Data Analyst', 92, [row('Python', 'matched', 'Python'), row('Statistics', 'missing')]),
  [OPS]: member(OPS, 'DevOps Engineer', 30, [row('Linux', 'missing'), row('Kubernetes', 'missing')]),
};
// The ranked list: DATA is not in it (its score comes from the detail), plus two careers nobody selected.
const LIST = [
  { profession_id: WEB, title: 'Web Developer', score: 72 },
  { profession_id: 'curated:qa', title: 'QA Engineer', score: 50 },
  { profession_id: OPS, title: 'DevOps Engineer', score: 30 },
  { profession_id: 'curated:ux', title: 'UX Designer', score: 20 },
  { profession_id: 'curated:pm', title: 'Product Manager', score: 10 },
  { profession_id: 'curated:dba', title: 'DBA', score: 5 },
];

const stub = { calls: [], inflight: 0, peak: 0 };
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const ai = http.createServer((req, res) => {
  stub.calls.push({ service: 'ai', path: req.url, user: req.headers['x-user-id'] });
  if (req.url === '/internal/matching/matches') return json(res, 200, { success: true, data: { results: LIST } });
  const pid = decodeURIComponent(req.url.split('/').pop());
  stub.inflight += 1;
  stub.peak = Math.max(stub.peak, stub.inflight);
  return setTimeout(() => {
    stub.inflight -= 1;
    const m = DETAILS[pid];
    if (!m) return json(res, 404, { success: false, code: 'PROFESSION_NOT_FOUND' });
    return json(res, 200, { success: true, data: { profession_id: pid, title: m.title, score: m.score, rank: 1, members: [m] } });
  }, 40);
});

const latest = (total, extra = {}) => ({ technical: total, communication: total, problemSolving: total, confidence: null, total, ...extra });
const SUMMARIES = {}; // userId → summary
const interview = http.createServer((req, res) => {
  const userId = decodeURIComponent(req.url.split('/')[3]);
  stub.calls.push({ service: 'interview', path: req.url, user: userId, key: Boolean(req.headers['x-internal-key']) });
  return json(res, 200, { success: true, data: SUMMARIES[userId]
    || { completed: 0, lastCompletedAt: null, latest: null, trend: [], byRole: [], history: [] } });
});

let alice; let bob; let carol;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const get = (user, query = '') => request(app).get(`/api/readiness${query}`).set('Authorization', `Bearer ${sign(user)}`);
const listen = (server) => new Promise((r) => server.listen(0, r));
const urlOf = (server) => `http://localhost:${server.address().port}`;
const target = (professionId, title) => ({ professionId, title, selectedAt: new Date() });
const gradedRole = (user, professionId, percent, bySkill, gradedAt) => QuizAttempt.create({
  userId: user._id, skill: professionId, skillKey: `role:${professionId}`, mode: 'role', status: 'graded', professionId,
  startedAt: gradedAt, expiresAt: gradedAt, gradedAt, result: { earned: percent, total: 100, percent, bySkill } });
const modules = (done, total) => Array.from({ length: total }, (_, i) => ({
  key: `m${i}`, skill: `Module ${i + 1}`, order: i, status: i < done ? 'completed' : 'not_started' }));

beforeAll(async () => {
  await listen(ai);
  await listen(interview);
  process.env.AI_SERVICE_URL = urlOf(ai);
  process.env.INTERVIEW_SERVICE_URL = urlOf(interview);
  await connectTestDb();
  alice = await User.create({ name: 'Alice Test', email: 'rd-alice@example.com', password: 'abcd1234' });
  bob = await User.create({ name: 'Bob Test', email: 'rd-bob@example.com', password: 'abcd1234' });
  carol = await User.create({ name: 'Carol Test', email: 'rd-carol@example.com', password: 'abcd1234' });
  await Profile.create({ userId: alice._id, skills: { manual: ['JavaScript', 'SQL', 'Python'] }, targetRolesBackfilled: true,
    targetRoles: [target(WEB, 'Web Developer'), target(DATA, 'Data Analyst'), target(OPS, 'DevOps Engineer')],
    verifiedSkills: [{ skill: 'JavaScript', skillKey: 'javascript', level: 'Advanced', score: 85, verifiedAt: new Date() },
      { skill: 'Python', skillKey: 'python', level: 'Intermediate', score: 70, verifiedAt: new Date() }] });
  // Bob: other data that must never reach Alice's answer.
  await Profile.create({ userId: bob._id, skills: { manual: ['Linux'] }, targetRolesBackfilled: true, targetRoles: [target(OPS, 'DevOps Engineer')],
    verifiedSkills: [{ skill: 'Linux', skillKey: 'linux', level: 'Advanced', score: 95, verifiedAt: new Date() }] });
  await Profile.create({ userId: carol._id, skills: { manual: ['Go'] }, targetRolesBackfilled: true, targetRoles: [] });

  // Alice: two WEB role assessments (the latest counts), a WEB learning path 1 of 4 done.
  await gradedRole(alice, WEB, 30, [], new Date('2026-11-01'));
  await gradedRole(alice, WEB, 64, [{ skill: 'JavaScript', label: 'strong', percent: 85 },
    { skill: 'Docker', label: 'gap', percent: 20 }, { skill: 'SQL', label: 'partial', percent: 55 }], new Date('2026-12-01'));
  await LearningPath.create({ userId: alice._id, professionId: WEB, title: 'Web Developer', modules: modules(1, 4) });
  // Bob: a high OPS role assessment and a finished OPS path.
  await gradedRole(bob, OPS, 99, [], new Date('2026-12-02'));
  await LearningPath.create({ userId: bob._id, professionId: OPS, title: 'Bob ops path', modules: modules(3, 3) });

  SUMMARIES[String(alice._id)] = {
    completed: 5, lastCompletedAt: '2026-12-03T10:00:00Z', latest: { roleId: WEB, roleTitle: 'Web Developer', ...latest(60) },
    trend: [40, 50, 60], history: [{ completedAt: '2026-12-03T10:00:00Z', roleId: WEB, roleTitle: 'Web Developer', ...latest(60) }],
    byRole: [
      { roleId: WEB, roleTitle: 'Web Developer', completed: 4, lastCompletedAt: '2026-12-03T10:00:00Z', avgLast3Total: 56,
        latest: latest(60, { problemSolving: 35 }) },
      { roleId: 'curated:qa', roleTitle: 'QA Engineer', completed: 1, lastCompletedAt: '2026-12-01T10:00:00Z', avgLast3Total: 95,
        latest: latest(95) }, // a career Alice did not select: never used
    ],
  };
  SUMMARIES[String(bob._id)] = { completed: 1, latest: null, trend: [], history: [],
    byRole: [{ roleId: OPS, roleTitle: 'DevOps Engineer', completed: 1, avgLast3Total: 99, latest: latest(99) }] };
});

afterAll(async () => {
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  process.env.INTERVIEW_SERVICE_URL = 'http://127.0.0.1:9';
  for (const s of [ai, interview]) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  await dropTestDb();
});

beforeEach(() => {
  Object.assign(stub, { calls: [], inflight: 0, peak: 0 });
  process.env.AI_SERVICE_URL = urlOf(ai);
  process.env.INTERVIEW_SERVICE_URL = urlOf(interview);
});

test('auth is required', async () => {
  expect((await request(app).get('/api/readiness')).status).toBe(401);
  expect(stub.calls).toEqual([]);
});

test('three selected careers: formula, levels, closest, components and sections (response time recorded)', async () => {
  const started = Date.now();
  const res = await get(alice);
  const ms = Date.now() - started;
  console.info(`[readiness test] 3 selected careers, stub services (40 ms per match detail): ${ms} ms`);
  expect(res.status).toBe(200);
  const d = res.body.data;
  // WEB: .4×64 + .2×72 + .25×56 + .15×25 = 57.75 → 58; DATA: .4×50 + .2×92 + 0 + .15×100 = 53.4 → 53; OPS: .2×30 = 6
  expect(d.roles).toEqual([
    { professionId: WEB, title: 'Web Developer', readiness: 58, level: 'Developing' },
    { professionId: DATA, title: 'Data Analyst', readiness: 53, level: 'Developing' },
    { professionId: OPS, title: 'DevOps Engineer', readiness: 6, level: 'Getting started' },
  ]);
  expect(d.closest).toBe(WEB);
  expect(d.selectedRoleId).toBe(WEB);
  expect(d.sections).toEqual({ matches: 'ok', interviews: 'ok' });
  expect(d.weights).toEqual({ proof: 40, match: 20, interview: 25, learning: 15 }); // from config (audit L2)
  const c = d.components;
  expect(c.proof).toMatchObject({ score: 64, status: 'measured', details: { source: 'role_assessment' } }); // latest of 2
  expect(new Date(c.proof.details.assessedAt)).toEqual(new Date('2026-12-01'));
  expect(c.match).toMatchObject({ score: 72, status: 'measured' });
  expect(c.interview).toMatchObject({ score: 56, status: 'measured', details: { count: 4 } });
  expect(c.learning).toMatchObject({ score: 25, status: 'measured', details: { completed: 1, total: 4 } });
  // SQL is held but "partial" in the role assessment: not a strength — a "Needs practice" gap with Verify.
  expect(d.strengths).toEqual([{ skill: 'JavaScript', source: 'verified', level: 'Advanced' }]);
  expect(d.gaps).toEqual([{ skill: 'Docker', source: 'missing' }, { skill: 'SQL', source: 'practice',
    label: 'Needs practice (in Web Developer assessment)',
    action: { label: 'Verify', skill: 'SQL', path: '/skill-verification?skill=SQL' } }]);
  expect(d.recommendations.map((r) => r.title)).toEqual(['Learn Docker', 'Continue your learning path (1 of 4 done)',
    'Verify SQL', 'Practise an interview — focus on problem solving']);
  expect(d.topMatches).toHaveLength(5);
  expect(d.topMatches[0]).toEqual({ professionId: WEB, title: 'Web Developer', score: 72, selected: true });
  expect(d.topMatches[1].selected).toBe(false);
  expect(d.learningPaths).toEqual([expect.objectContaining({ professionId: WEB, title: 'Web Developer',
    progress: { total: 4, completed: 1, inProgress: 0, percent: 25 }, pending: ['Module 2', 'Module 3', 'Module 4'] })]);
  expect(d.interviews).toMatchObject({ completed: 5, latest: { roleId: WEB }, role: { roleId: WEB, avgLast3Total: 56 } });
  expect(d.interviews.history).toHaveLength(1);
  // At most 3 match-detail requests at once; the user only as X-User-Id / their own summary path.
  expect(stub.peak).toBeLessThanOrEqual(3);
  expect(stub.calls.filter((x) => x.service === 'ai').every((x) => x.user === String(alice._id))).toBe(true);
  expect(stub.calls.filter((x) => x.service === 'interview')).toEqual([
    { service: 'interview', path: `/internal/users/${alice._id}/interview-summary`, user: String(alice._id), key: true }]);
});

test('Module 10 batch 2: readiness uses the configured weights on read; invalid stored weights → the defaults', async () => {
  const { default: SystemConfig } = await import('../backend/admin/models/SystemConfig.js');
  const { clearSettingsCache } = await import('../backend/services/adminSettings.js');
  const set = async (w) => {
    for (const [k, v] of Object.entries(w)) await SystemConfig.updateOne({ key: `readiness.weights.${k}` }, { $set: { value: v } }, { upsert: true });
    clearSettingsCache();
  };
  try {
    await set({ proof: 60, match: 20, interview: 10, learning: 10 });
    let d = (await get(alice)).body.data;
    expect(d.weights).toEqual({ proof: 60, match: 20, interview: 10, learning: 10 });
    // WEB: .6×64 + .2×72 + .1×56 + .1×25 = 60.9 → 61 (58 with the defaults)
    expect(d.roles.find((r) => r.professionId === WEB).readiness).toBe(61);
    await set({ proof: 70 }); // sum 110 and out of range → all four weights fall back to the defaults
    d = (await get(alice)).body.data;
    expect(d.weights).toEqual({ proof: 40, match: 20, interview: 25, learning: 15 });
    expect(d.roles.find((r) => r.professionId === WEB).readiness).toBe(58);
  } finally {
    await SystemConfig.deleteMany({ key: /^readiness\.weights\./ });
    clearSettingsCache();
  }
});

test('?roleId= picks a selected career: proof from verified skills, learning not needed at match ≥ 90', async () => {
  const d = (await get(alice, `?roleId=${encodeURIComponent(DATA)}`)).body.data;
  expect(d.selectedRoleId).toBe(DATA);
  expect(d.selected).toMatchObject({ professionId: DATA, readiness: 53, level: 'Developing' });
  expect(d.components.match).toMatchObject({ score: 92, status: 'measured' }); // from the detail: not in the list
  expect(d.components.proof).toMatchObject({ score: 50, details: { source: 'verified_skills', verified: 1, required: 2 } });
  expect(d.components.learning).toMatchObject({ score: 100, status: 'not_needed' });
  expect(d.components.interview).toMatchObject({ score: 0, status: 'not_started' });
  expect(d.recommendations.map((r) => r.type)).toEqual(['learn_skill', 'role_assessment', 'interview']);
  expect(d.recommendations[2].title).toBe('Practise an interview for Data Analyst');
  expect(d.interviews.role).toBeNull();
  // A career that is not selected falls back to the closest one.
  expect((await get(alice, '?roleId=curated%3Aqa')).body.data.selectedRoleId).toBe(WEB);
});

test('missing parts are 0 not_started; another user\'s results are never used', async () => {
  const d = (await get(alice, `?roleId=${encodeURIComponent(OPS)}`)).body.data;
  expect(d.components).toEqual({
    proof: { score: 0, status: 'not_started', details: { source: null, verified: 0, required: 2 } },
    match: { score: 30, status: 'measured', details: { rank: 1 } },
    interview: { score: 0, status: 'not_started', details: { count: 0 } },
    learning: { score: 0, status: 'not_started', details: { pathId: null } },
  });
  expect(d.learningPaths.map((p) => p.title)).toEqual(['Web Developer']); // not Bob's path
  expect(d.strengths).toEqual([]); // Bob's verified Linux is not Alice's
  // Bob's own answer uses his own results.
  const b = (await get(bob)).body.data;
  // .4×99 + .2×30 + .25×99 + .15×100 = 85.35 → 85
  expect(b.roles).toEqual([{ professionId: OPS, title: 'DevOps Engineer', readiness: 85, level: 'Job-ready' }]);
});

test('no selected careers → no roles and a "select a career" recommendation', async () => {
  const res = await get(carol);
  expect(res.status).toBe(200);
  expect(res.body.data).toMatchObject({ roles: [], closest: null, selectedRoleId: null, selected: null, components: null,
    strengths: [], gaps: [] });
  expect(res.body.data.recommendations).toEqual([expect.objectContaining({ type: 'select_career',
    action: { label: 'Open career matches', path: '/career-matches' } })]);
  expect(res.body.data.topMatches).toHaveLength(5);
  expect(stub.calls.some((x) => x.path.startsWith('/internal/matching/matches/'))).toBe(false);
});

test('AIServices down → readiness null, match unavailable, matches section unavailable; the rest still answers', async () => {
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  const res = await get(alice);
  expect(res.status).toBe(200);
  const d = res.body.data;
  expect(d.sections).toEqual({ matches: 'unavailable', interviews: 'ok' });
  expect(d.roles.every((r) => r.readiness === null && r.level === null)).toBe(true);
  expect(d.closest).toBeNull();
  expect(d.selectedRoleId).toBe(WEB); // the first selected career
  expect(d.components.match).toMatchObject({ score: null, status: 'unavailable' });
  expect(d.components.proof).toMatchObject({ score: 64, details: { source: 'role_assessment' } });
  expect(d.topMatches).toEqual([]);
  expect(d.learningPaths).toHaveLength(1);
  expect(d.interviews.completed).toBe(5);
});

test('InterviewService down → interview unavailable (0 with a note), readiness still computed', async () => {
  process.env.INTERVIEW_SERVICE_URL = 'http://127.0.0.1:9';
  const d = (await get(alice)).body.data;
  expect(d.sections).toEqual({ matches: 'ok', interviews: 'unavailable' });
  expect(d.components.interview).toMatchObject({ score: 0, status: 'unavailable' });
  expect(d.components.interview.details.note).toMatch(/temporarily unavailable/);
  expect(d.roles[0].readiness).toBe(44); // .4×64 + .2×72 + 0 + .15×25 = 43.75 → 44
  expect(d.interviews).toBeNull();
  expect(d.recommendations.some((r) => r.type.startsWith('interview'))).toBe(false);
});

test('a selected career that is no longer in the matches → readiness null with a note', async () => {
  await Profile.updateOne({ userId: carol._id }, { $set: { targetRoles: [target(GONE, 'Old Career')] } });
  try {
    const d = (await get(carol)).body.data;
    expect(d.roles).toEqual([{ professionId: GONE, title: 'Old Career', readiness: null, level: null }]);
    expect(d.components.match).toMatchObject({ status: 'unavailable', details: { note: 'This career is no longer in your matches.' } });
    expect(d.sections.matches).toBe('ok');
  } finally {
    await Profile.updateOne({ userId: carol._id }, { $set: { targetRoles: [] } });
  }
});

test('a removed skill with a strong role result is a gap with a note, never a strength; proof note when the profile changed', async () => {
  const gradedAt = new Date('2026-12-04T05:00:00Z');
  const strongDocker = await gradedRole(alice, WEB, 70, [{ skill: 'JavaScript', label: 'strong', percent: 90, earned: 3, total: 3 },
    { skill: 'Docker', label: 'strong', percent: 100, earned: 3, total: 3 }], gradedAt); // Docker is not in Alice's profile
  await Profile.updateOne({ userId: alice._id }, { $set: { skillsChangedAt: new Date('2026-12-05T05:00:00Z') } });
  try {
    const d = (await get(alice)).body.data;
    expect(d.strengths.map((x) => x.skill)).toEqual(['JavaScript', 'SQL']); // Docker (strong, but removed) is not a strength
    expect(d.gaps[0]).toEqual({ skill: 'Docker', source: 'missing',
      note: 'not in your profile, but you scored Strong (3/3) in the Web Developer assessment',
      action: { label: 'Add to my skills', skill: 'Docker' } });
    const strengthKeys = new Set(d.strengths.map((x) => x.skill.toLowerCase()));
    expect(d.gaps.every((g) => !strengthKeys.has(g.skill.toLowerCase()))).toBe(true);
    expect(d.components.proof).toMatchObject({ score: 70, details: { source: 'role_assessment',
      note: 'assessment taken 4 Dec, before your latest profile change' } }); // shown only: the score is unchanged
  } finally {
    await QuizAttempt.deleteOne({ _id: strongDocker._id });
    await Profile.updateOne({ userId: alice._id }, { $unset: { skillsChangedAt: 1 } });
  }
});

test('POST /api/profile/skills adds one skill to skills.manual (once, any case) and records the change time', async () => {
  const add = (skill, user = carol) => request(app).post('/api/profile/skills').set('Authorization', `Bearer ${sign(user)}`).send({ skill });
  expect((await request(app).post('/api/profile/skills').send({ skill: 'Docker' })).status).toBe(401);
  expect((await add('')).status).toBe(400);
  const first = await add('Docker');
  expect(first.status).toBe(201);
  expect(first.body).toMatchObject({ added: true, skill: 'Docker' });
  expect((await add('docker')).body).toMatchObject({ added: false });
  expect((await add('Go')).body).toMatchObject({ added: false }); // already a skill (manual)
  const p = await Profile.findOne({ userId: carol._id }).lean();
  expect(p.skills.manual).toEqual(['Go', 'Docker']);
  expect(p.skillsChangedAt).toBeInstanceOf(Date);
  expect(p.verifiedSkills).toEqual([]); // never verifies
});
