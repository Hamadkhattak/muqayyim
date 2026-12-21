import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Module 10 batch 3: the admin Interviews page API — Core admin routes over InterviewService's internal admin routes
// (stubbed over HTTP). Auth, filters (user by email or id, career, status, dates, pages), user names added, privacy
// (private fields never returned, even if the service sent them), AdminLog for every view / end / reset, a down service.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: AdminLog } = await import('../backend/admin/models/AdminLog.js');

const SID = 'a'.repeat(24);
const calls = [];
let reply = {}; // path → [status, body]
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const stub = http.createServer((req, res) => {
  const [path, query] = req.url.split('?');
  calls.push({ method: req.method, path, query: Object.fromEntries(new URLSearchParams(query || '')), key: req.headers['x-internal-key'] });
  if (req.headers['x-internal-key'] !== process.env.INTERNAL_API_KEY) return json(res, 401, {});
  const r = reply[`${req.method} ${path}`];
  return r ? json(res, r[0], r[1]) : json(res, 404, { success: false, code: 'INTERVIEW_NOT_FOUND', message: 'Interview not found.' });
});
const DOWN = 'http://127.0.0.1:9';

let admin; let seeker;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const as = (r, u = admin) => r.set('Authorization', `Bearer ${sign(u)}`);
const item = (over = {}) => ({ id: SID, userId: String(seeker._id), roleId: 'curated:web-developer', roleTitle: 'Web Developer',
  difficulty: 'medium', mode: 'text', status: 'completed', createdAt: '2026-12-05T08:00:00Z', completedAt: null, total: 70,
  questionCount: 7, stuck: false, endedByAdmin: false, ...over });

beforeAll(async () => {
  await new Promise((r) => stub.listen(0, r));
  await connectTestDb();
  admin = await User.create({ name: 'Admin Interviews', email: 'iv-admin@example.com', password: 'admin1234', role: 'Admin' });
  seeker = await User.create({ name: 'Seeker Interviews', email: 'iv-seeker@example.com', password: 'abcd1234' });
});
afterAll(async () => {
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  stub.closeAllConnections();
  await new Promise((r) => stub.close(r));
  await dropTestDb();
});
beforeEach(async () => {
  process.env.INTERVIEW_SERVICE_URL = `http://localhost:${stub.address().port}`;
  calls.length = 0;
  reply = {};
  await AdminLog.deleteMany({});
});

test('every route is admin-only', async () => {
  const routes = [['get', '/api/admin/interviews/overview'], ['get', '/api/admin/interviews'], ['get', `/api/admin/interviews/${SID}`],
    ['post', `/api/admin/interviews/${SID}/end`], ['post', `/api/admin/users/${'b'.repeat(24)}/interview-limit/reset`]];
  for (const [method, path] of routes) {
    expect((await request(app)[method](path)).status).toBe(401);
    expect((await as(request(app)[method](path), seeker)).status).toBe(403);
  }
  expect(calls).toHaveLength(0);
});

test('overview: passed through with the internal key; "unavailable" when InterviewService is down', async () => {
  reply['GET /internal/admin/interviews/overview'] = [200, { success: true, data: { today: 2, last7Days: 5,
    last7DaysByStatus: { completed: 3, abandoned: 1, expired: 0, inProgress: 1 }, averageByCareer: [], aiBusy: { today: 1, last7Days: 4 } } }];
  const ok = (await as(request(app).get('/api/admin/interviews/overview'))).body.data;
  expect(ok).toMatchObject({ available: true, today: 2, last7Days: 5, aiBusy: { today: 1, last7Days: 4 } });
  expect(calls[0].key).toBe(process.env.INTERNAL_API_KEY);
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  const down = await as(request(app).get('/api/admin/interviews/overview'));
  expect([down.status, down.body.data]).toEqual([200, { available: false }]);
});

test('list: filters reach InterviewService (user by email or id), names are added, private fields removed', async () => {
  reply['GET /internal/admin/interviews'] = [200, { success: true, data: { items: [item({ plan: ['x'], promptRefs: { a: 1 } })],
    total: 1, page: 2, limit: 10, pages: 1, careers: [] } }];
  const res = await as(request(app).get('/api/admin/interviews')).query({ user: 'IV-Seeker@Example.com', career: 'curated:web-developer',
    status: 'completed', from: '2026-12-01', to: '2026-12-05', page: 2, limit: 10 });
  expect(res.status).toBe(200);
  expect(calls[0].query).toEqual({ userId: String(seeker._id), roleId: 'curated:web-developer', status: 'completed',
    from: '2026-12-01', to: '2026-12-05', page: '2', limit: '10' });
  expect(res.body.data.items[0].user).toEqual({ name: 'Seeker Interviews', email: 'iv-seeker@example.com' });
  expect(res.text).not.toMatch(/"plan"|"promptRefs"/);
  await as(request(app).get('/api/admin/interviews')).query({ user: String(seeker._id) });
  expect(calls[1].query.userId).toBe(String(seeker._id));
  const unknown = await as(request(app).get('/api/admin/interviews')).query({ user: 'nobody@example.com' });
  expect(unknown.body.data).toMatchObject({ items: [], total: 0, userNotFound: true });
  expect(calls).toHaveLength(2); // an unknown user never reaches InterviewService
  for (const bad of [{ career: 'web' }, { status: 'done' }, { from: '05/12/2026' }]) {
    expect((await as(request(app).get('/api/admin/interviews')).query(bad)).body.code).toBe('VALIDATION_ERROR');
  }
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  const down = await as(request(app).get('/api/admin/interviews'));
  expect([down.status, down.body.code]).toEqual([503, 'INTERVIEW_SERVICE_UNAVAILABLE']);
});

test('detail: read-only, private fields never returned, and each view writes AdminLog', async () => {
  reply[`GET /internal/admin/interviews/${SID}`] = [200, { success: true, data: { ...item(),
    questions: [{ idx: 0, text: 'Q1', expectedPoints: ['SECRET POINT'], note: 'private note',
      turns: [{ t: 0, prompt: 'Q1', answer: { text: 'My answer' } }], evaluation: { scores: { technical: 70 }, feedback: 'Good' } }],
    plan: [{ topic: 'PRIVATE TOPIC' }], overall: { total: 70 }, confidenceBreakdown: { delivery: 60 }, report: { summary: 'S', promptRef: 'r@v1' } } }];
  const res = await as(request(app).get(`/api/admin/interviews/${SID}`));
  expect(res.status).toBe(200);
  expect(res.body.data.questions[0]).toMatchObject({ text: 'Q1', evaluation: { feedback: 'Good' }, turns: [{ answer: { text: 'My answer' } }] });
  expect(res.body.data).toMatchObject({ overall: { total: 70 }, confidenceBreakdown: { delivery: 60 }, user: { name: 'Seeker Interviews' } });
  for (const secret of ['SECRET POINT', 'private note', 'PRIVATE TOPIC', 'promptRef', 'expectedPoints']) expect(res.text).not.toContain(secret);
  await as(request(app).get(`/api/admin/interviews/${SID}`));
  const logs = await AdminLog.find({ action: 'VIEW_INTERVIEW_SESSION' }).lean();
  expect(logs).toHaveLength(2);
  expect(logs[0]).toMatchObject({ resource: 'InterviewSession', resourceId: SID, details: { description: 'viewed interview session' } });
  const missing = await as(request(app).get(`/api/admin/interviews/${'c'.repeat(24)}`));
  expect([missing.status, missing.body.code]).toEqual([404, 'INTERVIEW_NOT_FOUND']);
  expect((await as(request(app).get('/api/admin/interviews/not-an-id'))).status).toBe(404);
  expect(await AdminLog.countDocuments({ action: 'VIEW_INTERVIEW_SESSION' })).toBe(2); // refused views are not "viewed"
});

test('end a stuck interview: AdminLog on success and on a refusal (409 relayed)', async () => {
  reply[`POST /internal/admin/interviews/${SID}/end`] = [200, { success: true, data: item({ status: 'abandoned', total: null, endedByAdmin: true }) }];
  const res = await as(request(app).post(`/api/admin/interviews/${SID}/end`));
  expect(res.body.data).toMatchObject({ status: 'abandoned', total: null, endedByAdmin: true });
  expect(await AdminLog.findOne({ action: 'END_INTERVIEW_SESSION', status: 'success' }).lean()).toMatchObject({ resourceId: SID });
  reply[`POST /internal/admin/interviews/${SID}/end`] = [409, { success: false, code: 'NOT_IN_PROGRESS', message: 'This interview is completed, not in progress.' }];
  const refused = await as(request(app).post(`/api/admin/interviews/${SID}/end`));
  expect([refused.status, refused.body.code]).toEqual([409, 'NOT_IN_PROGRESS']);
  expect(await AdminLog.countDocuments({ action: 'END_INTERVIEW_SESSION', status: 'failure' })).toBe(1);
});

test('reset a user\'s daily interview limit (and AI quota): user must exist; AdminLog with the counts', async () => {
  const path = `/internal/admin/users/${seeker._id}/interview-limit/reset`;
  reply[`POST ${path}`] = [200, { success: true, data: { userId: String(seeker._id), resetAt: '2026-12-05T10:00:00Z',
    interviewsCountedBefore: 3, aiCallsUsedBefore: 40 } }];
  const res = await as(request(app).post(`/api/admin/users/${seeker._id}/interview-limit/reset`));
  expect(res.body.data).toMatchObject({ interviewsCountedBefore: 3, aiCallsUsedBefore: 40, user: { email: 'iv-seeker@example.com' } });
  expect(await AdminLog.findOne({ action: 'RESET_INTERVIEW_LIMIT' }).lean()).toMatchObject({ resource: 'User',
    resourceId: String(seeker._id), details: { interviewsCountedBefore: 3, aiCallsUsedBefore: 40 } });
  expect((await as(request(app).post(`/api/admin/users/${'d'.repeat(24)}/interview-limit/reset`))).body.code).toBe('USER_NOT_FOUND');
  expect((await as(request(app).post('/api/admin/users/xyz/interview-limit/reset'))).body.code).toBe('VALIDATION_ERROR');
  expect(calls.filter((c) => c.path.includes('interview-limit'))).toHaveLength(1);
});

test('the old interview-domain and question-bank routes are gone', async () => {
  for (const path of ['/api/admin/interview-domains', '/api/admin/questions']) {
    expect((await as(request(app).get(path))).status).toBe(404);
  }
});
