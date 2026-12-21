import http from 'http';
import request from 'supertest';
import { createApp } from '../app.js';
import { isLongAiRequest, loadConfig } from '../config.js';

// Module 8: /api/interview goes to InterviewService (its own FastAPI service, default http://127.0.0.1:8100);
// /internal/* stays blocked; POST /api/interview/sessions* gets the long AI timeout; /health lists the service.
const hits = { core: [], ai: [], interview: [] };
const stub = (name) =>
  http.createServer((req, res) => {
    hits[name].push({ method: req.method, url: req.url, auth: req.headers.authorization, rid: req.headers['x-request-id'] });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ from: name }));
  });
const servers = { core: stub('core'), ai: stub('ai'), interview: stub('interview') };
let app;

beforeAll(async () => {
  await Promise.all(Object.values(servers).map((s) => new Promise((r) => s.listen(0, r))));
  app = createApp(loadConfig({
    ...process.env,
    AUTH_SERVICE_URL: `http://localhost:${servers.core.address().port}`,
    CV_SERVICE_URL: `http://localhost:${servers.ai.address().port}`,
    INTERVIEW_SERVICE_URL: `http://localhost:${servers.interview.address().port}`,
  }));
});
afterAll(() => Promise.all(Object.values(servers).map((s) => new Promise((r) => s.close(r)))));
beforeEach(() => { hits.core = []; hits.ai = []; hits.interview = []; });

test.each([['get', '/api/interview/status'], ['post', '/api/interview/sessions'], ['get', '/api/interview/sessions/abc'],
  ['post', '/api/interview/sessions/abc/answers']])('%s %s is proxied to InterviewService with the token and a request id',
  async (method, path) => {
    const res = await request(app)[method](path).set('Authorization', 'Bearer t').send({});
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ from: 'interview' });
    const hit = hits.interview.at(-1);
    expect([hit.url, hit.auth]).toEqual([path, 'Bearer t']);
    expect(hit.rid).toBeTruthy();
    expect([...hits.core, ...hits.ai]).toEqual([]);
  });

test('/internal/* is still blocked (also for the interview service)', async () => {
  for (const path of ['/internal/users/x/auth-state', '/internal/interview/anything']) {
    const res = await request(app).get(path).set('X-Internal-Key', 'guess');
    expect(res.status).toBe(404);
  }
  expect([...hits.core, ...hits.ai, ...hits.interview]).toEqual([]);
});

test('POST /api/interview/sessions* gets the long AI timeout; other interview calls keep the default', () => {
  const req = (method, url) => ({ method, originalUrl: url });
  expect(isLongAiRequest(req('POST', '/api/interview/sessions'))).toBe(true);
  expect(isLongAiRequest(req('POST', '/api/interview/sessions/abc/answers'))).toBe(true);
  expect(isLongAiRequest(req('GET', '/api/interview/sessions/abc'))).toBe(false);
  expect(isLongAiRequest(req('POST', '/api/interview/status'))).toBe(false);
  expect(isLongAiRequest(req('POST', '/api/interview/sessionsX'))).toBe(false);
  expect(isLongAiRequest(req('POST', '/api/skill-verification/quizzes'))).toBe(true); // unchanged
});

test('the default InterviewService URL, /health map and root endpoints', async () => {
  expect(loadConfig({}).interviewServiceUrl).toBe('http://127.0.0.1:8100');
  const health = await request(app).get('/health');
  expect(health.body.routes['/api/interview/*']).toBe(`http://localhost:${servers.interview.address().port}`);
  const root = await request(app).get('/');
  expect(root.body.endpoints).toContain('/api/interview');
});

test('InterviewService down → the gateway answers 502 with a safe message', async () => {
  const down = createApp(loadConfig({ ...process.env, INTERVIEW_SERVICE_URL: 'http://127.0.0.1:9' }));
  const res = await request(down).get('/api/interview/status').set('Authorization', 'Bearer t');
  expect([502, 503, 504]).toContain(res.status);
  expect(JSON.stringify(res.body)).not.toMatch(/127\.0\.0\.1:9|ECONNREFUSED/);
});
