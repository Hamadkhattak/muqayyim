import http from 'http';
import request from 'supertest';
import { INTERNAL_KEY, connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Module 8: GET /internal/users/:userId/interview-roles — the selected careers still in the user's matches (the Role
// Assessment rule), each with up to 10 requirement skills; internal key required; ?roleId= for one career; AI
// matching unavailable → 503.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');

const ROLE = 'curated:frontend-developer';
const OTHER = 'curated:backend-developer';
const GONE = 'curated:data-engineer'; // selected, but no longer in the matches
const row = (name, status) => ({ name, key: name.toLowerCase(), status });
const DETAIL = {
  [ROLE]: { title: 'Frontend Developer', required: ['React', 'CSS', 'JavaScript'].map((n) => row(n, 'matched')),
    optional: ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I'].map((n) => row(`Skill ${n}`, 'missing')) },
  [OTHER]: { title: 'Backend Developer', required: [row('Go', 'missing')], optional: [] },
};

const ai = { calls: [], list: null };
const server = http.createServer((req, res) => {
  ai.calls.push({ path: req.url, userId: req.headers['x-user-id'] });
  const json = (status, body) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(body)); };
  if (req.url === '/internal/matching/matches') {
    return json(...(ai.list || [200, { success: true, data: { results: [
      { profession_id: OTHER, title: 'Backend Developer', score: 70 },
      { profession_id: 'curated:not-selected', title: 'Not Selected', score: 65 },
      { profession_id: ROLE, title: 'Frontend Developer', score: 60 }] } }]));
  }
  const pid = decodeURIComponent(req.url.split('/').pop());
  if (DETAIL[pid]) return json(200, { success: true, data: { profession_id: pid, members: [{ profession_id: pid, ...DETAIL[pid] }] } });
  return json(404, { success: false, code: 'PROFESSION_NOT_FOUND' });
});

let alice; let bob;
const get = (user, query = '') => request(app).get(`/internal/users/${user._id}/interview-roles${query}`).set('X-Internal-Key', INTERNAL_KEY);

beforeAll(async () => {
  await new Promise((r) => server.listen(0, r));
  process.env.AI_SERVICE_URL = `http://localhost:${server.address().port}`;
  await connectTestDb();
  alice = await User.create({ name: 'Alice Test', email: 'ir-alice@example.com', password: 'abcd1234' });
  bob = await User.create({ name: 'Bob Test', email: 'ir-bob@example.com', password: 'abcd1234' });
  const at = new Date();
  await Profile.create({ userId: alice._id, targetRolesBackfilled: true, targetRoles: [ROLE, OTHER, GONE]
    .map((professionId) => ({ professionId, title: professionId, selectedAt: at })) });
  await Profile.create({ userId: bob._id, targetRolesBackfilled: true, targetRoles: [] });
});

afterAll(async () => {
  process.env.AI_SERVICE_URL = 'http://127.0.0.1:9';
  server.closeAllConnections();
  await new Promise((r) => server.close(r));
  await dropTestDb();
});

beforeEach(() => Object.assign(ai, { calls: [], list: null }));

test('the internal key is required', async () => {
  expect((await request(app).get(`/internal/users/${alice._id}/interview-roles`)).status).toBe(401);
  expect((await request(app).get(`/internal/users/${alice._id}/interview-roles`).set('X-Internal-Key', 'nope')).status).toBe(403);
});

test('only selected careers still in the matches, in match order, with up to 10 requirement skills', async () => {
  const res = await get(alice);
  expect(res.status).toBe(200);
  expect(res.body.data.map((r) => r.roleId)).toEqual([OTHER, ROLE]);
  const fe = res.body.data[1];
  expect(fe.title).toBe('Frontend Developer');
  expect(fe.requirements).toHaveLength(10);
  expect(fe.requirements.slice(0, 4)).toEqual(['React', 'CSS', 'JavaScript', 'Skill A']);
  expect(res.body.data[0].requirements).toEqual(['Go']);
  expect(ai.calls.every((c) => c.userId === String(alice._id))).toBe(true);
});

test('?roleId= returns that career only, or nothing when it is not selected / not matched', async () => {
  expect((await get(alice, `?roleId=${encodeURIComponent(ROLE)}`)).body.data.map((r) => r.roleId)).toEqual([ROLE]);
  expect((await get(alice, '?roleId=curated%3Anot-selected')).body.data).toEqual([]);
  expect((await get(alice, `?roleId=${encodeURIComponent(GONE)}`)).body.data).toEqual([]);
});

test('no selected careers → empty list without calling AI; unknown user id → 404', async () => {
  const res = await get(bob);
  expect(res.status).toBe(200);
  expect(res.body.data).toEqual([]);
  expect(ai.calls).toHaveLength(0);
  expect((await request(app).get('/internal/users/not-an-id/interview-roles').set('X-Internal-Key', INTERNAL_KEY)).status).toBe(404);
});

test('matching not ready / failing → 503 with the reason code', async () => {
  ai.list = [503, { success: false, code: 'EMBEDDINGS_PENDING' }];
  const pending = await get(alice);
  expect(pending.status).toBe(503);
  expect(pending.body.code).toBe('EMBEDDINGS_PENDING');
  ai.list = [500, { success: false }];
  expect((await get(alice)).body.code).toBe('MATCHING_UNAVAILABLE');
});
