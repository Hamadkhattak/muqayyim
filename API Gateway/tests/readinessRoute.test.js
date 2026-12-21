import http from 'http';
import request from 'supertest';
import { createApp } from '../app.js';
import { isLongAiRequest, loadConfig } from '../config.js';

// /api/readiness (Module 9) goes to Core, which calls AIServices and InterviewService itself; it gets the long AI
// timeout because Core waits for the career matches.
const hits = { core: [], ai: [] };
let delayMs = 0;
const stub = (name) =>
  http.createServer((req, res) => {
    hits[name].push({ url: req.url, auth: req.headers.authorization });
    setTimeout(() => {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ from: name }));
    }, name === 'core' ? delayMs : 0);
  });
const core = stub('core');
const ai = stub('ai');
const appWith = (env = {}) => createApp(loadConfig({
  ...process.env,
  AUTH_SERVICE_URL: `http://localhost:${core.address().port}`,
  CV_SERVICE_URL: `http://localhost:${ai.address().port}`,
  ...env,
}));

beforeAll(() => Promise.all([core, ai].map((s) => new Promise((r) => s.listen(0, r)))));
afterAll(() => Promise.all([core, ai].map((s) => { s.closeAllConnections(); return new Promise((r) => s.close(r)); })));
beforeEach(() => { hits.core = []; hits.ai = []; delayMs = 0; });

test.each(['/api/readiness', '/api/readiness?roleId=curated%3Aweb-developer'])('%s is proxied to Core with the token', async (path) => {
  const res = await request(appWith()).get(path).set('Authorization', 'Bearer t');
  expect(res.status).toBe(200);
  expect(res.body).toEqual({ from: 'core' });
  expect(hits.core.at(-1)).toEqual({ url: path, auth: 'Bearer t' });
  expect(hits.ai).toEqual([]);
});

test('GET /api/readiness gets the long AI timeout; other readiness requests keep the default', async () => {
  const req = (method, url) => ({ method, originalUrl: url });
  expect(isLongAiRequest(req('GET', '/api/readiness'))).toBe(true);
  expect(isLongAiRequest(req('GET', '/api/readiness?roleId=x'))).toBe(true);
  expect(isLongAiRequest(req('POST', '/api/readiness'))).toBe(false);
  expect(isLongAiRequest(req('GET', '/api/readiness/other'))).toBe(false);
  // Core answers after 300 ms: past the 100 ms default timeout, within the 2 s long AI timeout.
  delayMs = 300;
  const app = appWith({ GATEWAY_PROXY_TIMEOUT_MS: '100', GATEWAY_AI_TIMEOUT_MS: '2000' });
  expect((await request(app).get('/api/readiness').set('Authorization', 'Bearer t')).status).toBe(200);
  expect((await request(app).get('/api/career-matches').set('Authorization', 'Bearer t')).status).toBe(504);
});

test('/health lists the readiness route', async () => {
  const res = await request(appWith()).get('/health');
  expect(res.body.routes['/api/readiness']).toBe(`http://localhost:${core.address().port}`);
});
