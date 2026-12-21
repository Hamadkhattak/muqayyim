import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Module 10 batch 1: dashboard metrics (interviews, generated CVs, quizzes; a down service → "unavailable", the page
// still loads), health of InterviewService and the Gateway, the admin user detail with the profile, and the AI usage
// page data (per key profile, limits flags; never any key). Stub AIServices / InterviewService / Gateway over HTTP.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');
const { default: QuizAttempt } = await import('../backend/models/QuizAttempt.js');
const { default: GeneratedCv } = await import('../backend/models/GeneratedCv.js');

const SECRET = 'AIzaSy-this-is-not-a-real-key-123';
const json = (res, status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
const llmStatus = (profiles, enabled = true) => ({
  enabled: true, provider: 'gemini', model: 'gemini-test', api_key: SECRET, // a leak attempt: must never reach the admin
  configured: { LLM_ENABLED: true, api_key_set: true },
  key_profiles: Object.fromEntries(profiles.map((p) => [p, { key_variable: 'GEMINI_API_KEY_X', api_key_set: true, enabled: true }])),
  limits: { effective: { rpm: 12, rpd: 400 }, user_daily_quota: 20, daily_limits_enabled: enabled },
  today_by_profile: Object.fromEntries(profiles.map((p, i) => [p, { requests: 10 * (i + 1), pacific_day: '2026-12-05' }])),
  minute_by_profile: Object.fromEntries(profiles.map((p) => [p, { requests: 2, limit: 12 }])),
  user_quota_hits_today: 3,
});
const stub = (routes) => http.createServer((req, res) => {
  const path = req.url.split('?')[0];
  if (req.url !== '/health' && req.headers['x-internal-key'] !== process.env.INTERNAL_API_KEY) return json(res, 401, {});
  const route = routes[path];
  return route ? json(res, 200, route()) : json(res, 404, { success: false });
});
const ai = stub({
  '/health': () => ({ status: 'healthy' }),
  '/internal/llm/status': () => ({ success: true, data: llmStatus(['default', 'assessment'], true) }),
  '/internal/llm/usage': () => ({ success: true, data: [{ feature: 'cv_assist', calls: 5, provider_attempts: 6, cached: 1, errors: 0,
    input_tokens: 100, output_tokens: 50, mean_latency_ms: 900, api_key: SECRET }] }),
});
const interview = stub({
  '/health': () => ({ status: 'ok' }),
  '/internal/stats/interviews': () => ({ success: true, data: { total: 9, completed: 6, inProgress: 1, abandoned: 2, expired: 0 } }),
  '/internal/llm/status': () => ({ success: true, data: llmStatus(['interview'], false) }),
  '/internal/llm/usage': () => ({ success: true, data: [] }),
});
const gateway = stub({ '/health': () => ({ status: 'ok' }) });
const url = (s) => `http://localhost:${s.address().port}`;
const DOWN = 'http://127.0.0.1:9';

let admin; let seeker;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const asAdmin = (r) => r.set('Authorization', `Bearer ${sign(admin)}`);

beforeAll(async () => {
  await Promise.all([ai, interview, gateway].map((s) => new Promise((r) => s.listen(0, r))));
  await connectTestDb();
  admin = await User.create({ name: 'Admin M10', email: 'm10-admin@example.com', password: 'admin1234', role: 'Admin' });
  seeker = await User.create({ name: 'Seeker M10', email: 'm10-seeker@example.com', password: 'abcd1234' });
  await Profile.create({ userId: seeker._id, skills: { manual: ['React'] }, education: [{ institution: 'NUST', degree: 'BS CS' }],
    targetRoles: [{ professionId: 'curated:web', title: 'Web Developer', selectedAt: new Date() }] });
  const at = new Date();
  const attempt = (mode, level) => ({ userId: seeker._id, skill: 'React', skillKey: 'react', mode, status: 'graded', startedAt: at,
    expiresAt: at, gradedAt: at, result: { percent: 80, level } });
  await QuizAttempt.create([attempt('full', 'Advanced'), attempt('full', 'Developing'), attempt('practice'), attempt('role')]);
  await GeneratedCv.create({ userId: seeker._id, title: 'My CV' });
});
afterAll(async () => {
  process.env.AI_SERVICE_URL = DOWN;
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  delete process.env.API_GATEWAY_URL;
  for (const s of [ai, interview, gateway]) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  await dropTestDb();
});
beforeEach(() => {
  process.env.AI_SERVICE_URL = url(ai);
  process.env.INTERVIEW_SERVICE_URL = url(interview);
  process.env.API_GATEWAY_URL = url(gateway);
});

test('FR12.1: the summary has interviews conducted, generated CVs and quizzes taken / passed', async () => {
  const s = (await asAdmin(request(app).get('/api/admin/dashboard/summary'))).body.summary;
  expect(s).toMatchObject({ interviewsConducted: 6, interviewsTotal: 9, cvsGenerated: 1, quizzesTaken: 2, quizzesPassed: 1 });
  expect(typeof s.confirmedCVs).toBe('number'); // cvStatus 'verified' count, shown as "Confirmed"
  expect(s).not.toHaveProperty('learningProgress'); // stale "not_available" placeholders removed
  expect(s).not.toHaveProperty('careerMatches');
});

test('system status has no hard-coded module list (module status comes from health)', async () => {
  const res = await asAdmin(request(app).get('/api/admin/system/status'));
  expect(res.status).toBe(200);
  expect(res.body).toMatchObject({ success: true, status: 'operational' });
  expect(res.body).not.toHaveProperty('modules');
});

test('FR12.1: InterviewService down → its tiles are "unavailable" and the summary still loads', async () => {
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  const res = await asAdmin(request(app).get('/api/admin/dashboard/summary'));
  expect(res.status).toBe(200);
  expect(res.body.summary).toMatchObject({ interviewsConducted: 'unavailable', interviewsTotal: 'unavailable', totalUsers: 2, quizzesTaken: 2 });
});

test('FR12.4: health covers InterviewService and the Gateway with status and response time', async () => {
  const res = await asAdmin(request(app).get('/api/admin/system/health'));
  const { interviewService, apiGateway } = res.body.services;
  expect(interviewService).toMatchObject({ name: 'Interview Service', status: 'healthy', url: url(interview) });
  expect(apiGateway).toMatchObject({ name: 'API Gateway', status: 'healthy', url: url(gateway) });
  expect(typeof interviewService.responseTimeMs).toBe('number');
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  const down = (await asAdmin(request(app).get('/api/admin/system/health'))).body;
  expect(down.services.interviewService.status).not.toBe('healthy');
  expect(down.status).toBe('degraded');
});

test('FR12.3: the admin user detail includes the profile (read-only data)', async () => {
  const d = (await asAdmin(request(app).get(`/api/admin/users/${seeker._id}`))).body.data;
  expect(d.profile.skills.manual).toEqual(['React']);
  expect(d.profile.targetRoles[0].title).toBe('Web Developer');
  expect(d.profile.education[0].institution).toBe('NUST');
});

test('AI usage: per key profile from both services, limits flags, and never any key', async () => {
  const res = await asAdmin(request(app).get('/api/admin/ai-usage'));
  expect(res.status).toBe(200);
  expect(res.text).not.toContain(SECRET);
  expect(res.text).not.toContain('api_key"'); // no raw key fields
  expect(res.text).not.toContain('GEMINI_API_KEY'); // not even the variable names
  const { ai: a, interview: i } = res.body.data;
  expect(a).toMatchObject({ available: true, dailyLimitsEnabled: true, userDailyQuota: 20, userQuotaHitsToday: 3 });
  expect(a.profiles.map((p) => [p.profile, p.today.requests, p.today.limit, p.minute.requests, p.minute.limit, p.keySet]))
    .toEqual([['default', 10, 400, 2, 12, true], ['assessment', 20, 400, 2, 12, true]]);
  expect(a.usage).toEqual([{ feature: 'cv_assist', calls: 5, providerAttempts: 6, cached: 1, errors: 0, inputTokens: 100,
    outputTokens: 50, meanLatencyMs: 900 }]);
  expect(i).toMatchObject({ available: true, dailyLimitsEnabled: false, profiles: [expect.objectContaining({ profile: 'interview' })] });
});

test('AI usage: a service that is down is reported; admins only', async () => {
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  const d = (await asAdmin(request(app).get('/api/admin/ai-usage'))).body.data;
  expect(d.interview).toEqual({ available: false, dailyLimitsEnabled: null, userDailyQuota: null, userQuotaHitsToday: null,
    profiles: [], usage: [] });
  expect(d.ai.available).toBe(true);
  const seekerRes = await request(app).get('/api/admin/ai-usage').set('Authorization', `Bearer ${sign(seeker)}`);
  expect(seekerRes.status).toBe(403);
});
