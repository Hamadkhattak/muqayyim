import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Module 7/9: GET /api/skill-verification/skills tells, per profile skill, which SELECTED careers need it
// (neededFor: required / optional, from the career-match detail rows joined on the skill key) and, per selected
// career, the required skills the user is missing; a fake AIServices over HTTP. Matching unavailable → no neededFor,
// matching: 'unavailable'. No scoring changes.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');
const { default: LearningPath } = await import('../backend/models/LearningPath.js');
const { default: QuizAttempt } = await import('../backend/models/QuizAttempt.js');
const { AI_CONSENT_VERSION } = await import('../backend/constants/aiConsent.js');
const { requirementKinds } = await import('../backend/services/careerNeeds.js');

const FE = 'curated:frontend-developer';
const BE = 'curated:backend-developer';
const QA = 'curated:qa-engineer';
const GONE = 'curated:gone';
const row = (name, status, extra = {}) => ({ name, key: name.toLowerCase(), status, ...extra });
const MEMBERS = {
  [FE]: { profession_id: FE, title: 'Frontend Developer',
    required: [row('Python', 'matched', { via: { name: 'Python' } }),
      row('React / Angular', 'matched', { via: { name: 'angular' }, group: { alternatives: ['React', 'Angular'] } }),
      row('Vue / Svelte', 'missing', { group: { alternatives: ['Vue', 'Svelte'] } })],
    optional: [row('Docker', 'matched', { via: { name: 'Docker' } }), row('Python', 'matched')] },
  [BE]: { profession_id: BE, title: 'Backend Developer', required: [row('Go', 'missing'), row('SQL', 'missing')],
    optional: [row('Python', 'matched', { via: { name: 'Python' } })] },
  [QA]: { profession_id: QA, title: 'QA Engineer', required: [row('Testing', 'missing')], optional: [] },
};

const ai = { calls: [], inflight: 0, peak: 0, failDetail: false };
const server = http.createServer((req, res) => {
  ai.calls.push(req.url);
  const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/internal/matching/matches') return json(200, { success: true, data: { results: [] } });
  if (req.url.startsWith('/internal/embeddings/') || req.url === '/internal/llm/user-data') return json(200, { success: true });
  const pid = decodeURIComponent(req.url.split('/').pop());
  ai.inflight += 1;
  ai.peak = Math.max(ai.peak, ai.inflight);
  return setTimeout(() => {
    ai.inflight -= 1;
    if (ai.failDetail) return json(500, { success: false });
    const m = MEMBERS[pid];
    return m ? json(200, { success: true, data: { profession_id: pid, title: m.title, members: [m] } })
      : json(404, { success: false, code: 'PROFESSION_NOT_FOUND' });
  }, 30);
});

let alice; let bob;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const skills = (user = alice) => request(app).get('/api/skill-verification/skills').set('Authorization', `Bearer ${sign(user)}`);
const target = (professionId, title) => ({ professionId, title, selectedAt: new Date() });
const consent = (u) => User.updateOne({ _id: u._id }, { $set: { aiConsent: { granted: true, version: AI_CONSENT_VERSION, provider: 'Google Gemini' } } });
const byName = (rows) => Object.fromEntries(rows.map((r) => [r.skill, r]));

beforeAll(async () => {
  await new Promise((r) => server.listen(0, r));
  process.env.AI_SERVICE_URL = `http://localhost:${server.address().port}`;
  await connectTestDb();
  alice = await User.create({ name: 'Alice Test', email: 'sn-alice@example.com', password: 'abcd1234' });
  bob = await User.create({ name: 'Bob Test', email: 'sn-bob@example.com', password: 'abcd1234' });
  await Profile.create({ userId: alice._id, skills: { manual: ['Python', 'angular', 'Docker', 'Excel'] }, targetRolesBackfilled: true,
    targetRoles: [target(FE, 'Frontend Developer'), target(BE, 'Backend Developer'), target(QA, 'QA Engineer'), target(GONE, 'Old')] });
  await Profile.create({ userId: bob._id, skills: { manual: ['Go'] }, targetRolesBackfilled: true, targetRoles: [] });
  await LearningPath.create({ userId: alice._id, professionId: FE, title: 'Frontend Developer', modules: [{ key: 'vue', skill: 'Vue' }] });
  await LearningPath.create({ userId: bob._id, professionId: BE, title: 'Bob path', modules: [{ key: 'go', skill: 'Go' }] });
  await consent(alice);
  await consent(bob);
});

afterAll(async () => {
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await dropTestDb();
});

beforeEach(() => {
  Object.assign(ai, { calls: [], inflight: 0, peak: 0, failDetail: false });
  process.env.AI_SERVICE_URL = `http://localhost:${server.address().port}`;
});

test('requirementKinds: rows, matched options and any-of alternatives by skill key; required wins', () => {
  const kinds = requirementKinds(MEMBERS[FE]);
  expect(kinds.get('python')).toBe('required'); // also optional: required wins
  expect(kinds.get('angular')).toBe('required');
  expect(kinds.get('svelte')).toBe('required');
  expect(kinds.get('docker')).toBe('optional');
  expect(kinds.has('excel')).toBe(false);
});

test('each skill lists the selected careers that need it; each career its missing required skills', async () => {
  const res = await skills();
  expect(res.status).toBe(200);
  expect(res.body.matching).toBe('ok');
  const rows = byName(res.body.data);
  expect(rows.Python.neededFor).toEqual([
    { professionId: FE, title: 'Frontend Developer', kind: 'required' },
    { professionId: BE, title: 'Backend Developer', kind: 'optional' },
  ]);
  expect(rows.angular.neededFor).toEqual([{ professionId: FE, title: 'Frontend Developer', kind: 'required' }]);
  expect(rows.Docker.neededFor).toEqual([{ professionId: FE, title: 'Frontend Developer', kind: 'optional' }]);
  expect(rows.Excel.neededFor).toEqual([]);
  // The career no longer in the matches (404) is left out; Bob's learning path is not Alice's.
  const extra = { roleAssessment: null };
  // Each requirement once (any-of group = one), with its status from the SHARED rule (requirementStatus.js).
  const view = (c) => ({ id: c.professionId, missing: c.missingRequired, counts: c.counts, path: c.learningPathId,
    reqs: c.requirements.map((r) => [r.name, r.status, r.primary, r.options]) });
  expect(res.body.careers.map(view)).toEqual([
    { id: FE, missing: ['Vue / Svelte'], counts: { verified: 0, proven: 0, held: 2, practice: 0, missing: 1 }, path: expect.any(String),
      reqs: [['Python', 'held', 'Python', ['Python']], ['React / Angular', 'held', 'Angular', ['React', 'Angular']],
        ['Vue / Svelte', 'missing', null, ['Vue', 'Svelte']]] },
    { id: BE, missing: ['Go', 'SQL'], counts: { verified: 0, proven: 0, held: 0, practice: 0, missing: 2 }, path: null,
      reqs: [['Go', 'missing', null, ['Go']], ['SQL', 'missing', null, ['SQL']]] },
    { id: QA, missing: ['Testing'], counts: { verified: 0, proven: 0, held: 0, practice: 0, missing: 1 }, path: null,
      reqs: [['Testing', 'missing', null, ['Testing']]] },
  ]);
  expect(res.body.careers.every((c) => c.roleAssessment === null)).toBe(true);
  // The existing fields are unchanged.
  expect(rows.Python).toMatchObject({ skillKey: 'python', source: 'manual', verified: null, attemptsLeft: { full: 3, practice: 5 } });
  expect(ai.peak).toBeLessThanOrEqual(3);
  expect(ai.calls.filter((c) => c.startsWith('/internal/matching/matches/'))).toHaveLength(4);
});

test('matching unavailable → skills without neededFor and matching "unavailable"', async () => {
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  const res = await skills();
  expect(res.status).toBe(200);
  expect(res.body.matching).toBe('unavailable');
  expect(res.body.data.map((r) => r.skill)).toEqual(['Python', 'angular', 'Docker', 'Excel']);
  expect(res.body.data.every((r) => !('neededFor' in r))).toBe(true);
  expect(res.body.careers.every((c) => c.missingRequired === null && c.requirements === null)).toBe(true);
});

test('an error from AIServices on a career detail is also "unavailable" (no partial answer)', async () => {
  ai.failDetail = true;
  const res = await skills();
  expect(res.body.matching).toBe('unavailable');
  expect(res.body.data.every((r) => !('neededFor' in r))).toBe(true);
});

test('no selected careers → no AI detail calls, empty neededFor, no careers', async () => {
  const res = await skills(bob);
  expect(res.body).toMatchObject({ matching: 'ok', careers: [] });
  expect(res.body.data).toEqual([expect.objectContaining({ skill: 'Go', neededFor: [] })]);
  expect(ai.calls.some((c) => c.startsWith('/internal/matching/matches/'))).toBe(false);
});

test('each skill gets the result of the MOST RECENT graded role assessment that included it; verified is unaffected', async () => {
  const graded = (professionId, roleTitle, gradedAt, bySkill, status = 'graded') => QuizAttempt.create({
    userId: alice._id, skill: roleTitle, skillKey: `role:${professionId}`, mode: 'role', status, professionId, roleTitle,
    startedAt: gradedAt, expiresAt: gradedAt, gradedAt, result: { earned: 1, total: 2, percent: 50, bySkill } });
  const older = await graded(FE, 'Frontend Developer', new Date('2026-12-01T10:00:00Z'), [
    { skill: 'Python', label: 'strong', earned: 3, total: 3, percent: 100 },
    { skill: 'docker', label: 'gap', earned: 0, total: 3, percent: 0 }]);
  const newer = await graded(BE, 'Backend Developer', new Date('2026-12-03T10:00:00Z'), [
    { skill: 'python', label: 'partial', earned: 2, total: 3, percent: 66.7 }]);
  await graded(QA, 'QA Engineer', new Date('2026-12-04T10:00:00Z'), [
    { skill: 'Excel', label: 'strong', earned: 3, total: 3, percent: 100 }], 'in_progress'); // not graded: ignored
  try {
    const rows = byName((await skills()).body.data);
    expect(rows.Python.roleAssessment).toEqual({ label: 'partial', earned: 2, total: 3, percent: 66.7, roleTitle: 'Backend Developer',
      professionId: BE, gradedAt: '2026-12-03T10:00:00.000Z', attemptId: String(newer._id) }); // most recent wins
    expect(rows.Docker.roleAssessment).toMatchObject({ label: 'gap', roleTitle: 'Frontend Developer', attemptId: String(older._id) });
    expect(rows.Excel.roleAssessment).toBeNull();
    expect(rows.angular.roleAssessment).toBeNull();
    // Per career: that career's latest graded role assessment (bySkill), for the My Skills career sections.
    const careers = Object.fromEntries((await skills()).body.careers.map((c) => [c.professionId, c]));
    expect(careers[FE].roleAssessment).toEqual({ attemptId: String(older._id), gradedAt: '2026-12-01T10:00:00.000Z',
      bySkill: [{ skill: 'Python', label: 'strong', earned: 3, total: 3, percent: 100 }, { skill: 'docker', label: 'gap', earned: 0, total: 3, percent: 0 }] });
    expect(careers[BE].roleAssessment.attemptId).toBe(String(newer._id));
    expect(careers[QA].roleAssessment).toBeNull(); // only an in-progress attempt
    // A role assessment never verifies a skill.
    expect(Object.values(rows).every((r) => r.verified === null)).toBe(true);
    expect((await Profile.findOne({ userId: alice._id }).lean()).verifiedSkills).toEqual([]);
  } finally {
    await QuizAttempt.deleteMany({ userId: alice._id });
  }
});
