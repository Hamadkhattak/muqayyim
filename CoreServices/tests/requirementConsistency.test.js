import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Audit 2026-12-05 batch 2 (H1, H3, H4): Career Readiness and My Skills use ONE requirement rule
// (services/requirementStatus.js) and report the same requirement statuses and counts. The case from the audit:
// "React / Angular / Vue.js" is met by quiz-verified Angular; React was removed from the profile after an old role
// assessment rated it Strong → no React gap anywhere. A requirement held only through a related skill (SQL via MySQL)
// is a gap with "Learn" on both pages.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');
const { default: QuizAttempt } = await import('../backend/models/QuizAttempt.js');
const { AI_CONSENT_VERSION } = await import('../backend/constants/aiConsent.js');

const FS = 'curated:full-stack-developer';
const row = (name, status, extra = {}) => ({ name, key: name.toLowerCase(), status, ...extra });
const MEMBER = { profession_id: FS, title: 'Full-Stack Developer', score: 60, optional: [], required: [
  row('React / Angular / Vue.js', 'matched', { via: { name: 'Angular' }, group: { alternatives: ['React', 'Angular', 'Vue.js'] } }),
  row('HTML', 'matched', { via: { name: 'HTML' } }),
  row('Docker', 'missing'),
  row('SQL', 'related', { via: { name: 'MySQL', similarity: 0.81 } }),
] };

const server = http.createServer((req, res) => {
  const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/internal/matching/matches') {
    return json(200, { success: true, data: { results: [{ profession_id: FS, title: 'Full-Stack Developer', score: 60 }] } });
  }
  if (req.url.startsWith('/internal/matching/matches/')) {
    return json(200, { success: true, data: { profession_id: FS, title: 'Full-Stack Developer', score: 60, rank: 1, members: [MEMBER] } });
  }
  return json(404, { success: false });
});

let user;
const auth = (r) => r.set('Authorization', `Bearer ${jwt.sign({ userId: String(user._id), id: String(user._id), role: user.role }, process.env.JWT_SECRET)}`);

beforeAll(async () => {
  await new Promise((r) => server.listen(0, r));
  process.env.AI_SERVICE_URL = `http://localhost:${server.address().port}`;
  process.env.INTERVIEW_SERVICE_URL = 'http://127.0.0.1:9';
  await connectTestDb();
  user = await User.create({ name: 'Req Test', email: 'req-consistency@example.com', password: 'abcd1234',
    aiConsent: { granted: true, version: AI_CONSENT_VERSION, provider: 'Google Gemini' } });
  await Profile.create({ userId: user._id, skills: { manual: ['Angular', 'HTML', 'MySQL'] }, targetRolesBackfilled: true,
    targetRoles: [{ professionId: FS, title: 'Full-Stack Developer', selectedAt: new Date() }],
    verifiedSkills: [{ skill: 'Angular', skillKey: 'angular', level: 'Intermediate', score: 78, verifiedAt: new Date() }] });
  const at = new Date('2026-12-05T08:04:00Z');
  await QuizAttempt.create({ userId: user._id, skill: 'Full-Stack Developer', skillKey: `role:${FS}`, mode: 'role', status: 'graded',
    professionId: FS, roleTitle: 'Full-Stack Developer', startedAt: at, expiresAt: at, gradedAt: at,
    result: { earned: 9, total: 10, percent: 90, bySkill: [{ skill: 'React', held: true, earned: 3, total: 3, percent: 100, label: 'strong' }] } });
});

afterAll(async () => {
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await dropTestDb();
});

test('Career Readiness and My Skills agree: no React gap, SQL (related only) is a gap with Learn on both', async () => {
  const readiness = (await auth(request(app).get('/api/readiness'))).body.data;
  const skills = (await auth(request(app).get('/api/skill-verification/skills'))).body;
  const career = skills.careers.find((c) => c.professionId === FS);

  // Readiness: gaps are the missing requirements only; React is nowhere a gap or a "Learn" step.
  expect(readiness.gaps.map((g) => [g.skill, g.source])).toEqual([['Docker', 'missing'], ['SQL', 'related']]);
  expect(readiness.gaps.find((g) => g.skill === 'SQL').related).toBe('MySQL');
  expect(JSON.stringify(readiness.gaps)).not.toMatch(/React/);
  expect(readiness.strengths[0]).toMatchObject({ skill: 'Angular', source: 'verified', level: 'Intermediate' });
  expect(readiness.strengths[0].note).toMatch(/also Strong in React/);
  expect(readiness.recommendations.filter((r) => r.type === 'learn_skill').map((r) => r.title)).toEqual(['Learn Docker', 'Learn SQL']);

  // My Skills: the same requirements, statuses and counts.
  expect(career.missingRequired).toEqual(['Docker', 'SQL']);
  expect(career.counts).toEqual({ verified: 1, proven: 0, held: 1, practice: 0, missing: 2 });
  expect(career.requirements.find((r) => r.name === 'SQL')).toMatchObject({ status: 'missing', relatedOnly: true, relatedVia: 'MySQL' });
  expect(career.requirements.map((r) => [r.name, r.status, r.primary]))
    .toEqual(readiness.requirements.map((r) => [r.name, r.status, r.primary]));
  expect(readiness.gaps).toHaveLength(career.counts.missing);
});
