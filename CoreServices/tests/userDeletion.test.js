import http from 'http';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Account deletion across services (audit 2026-12-05 batch 1: C1, C2, H2). Admin deletes a user → Core removes the
// user's documents (profile with verified skills, generated CVs, quiz attempts, learning paths, pending LLM deletion),
// anonymises error logs / security events, redacts audit entries about the user; AIServices and InterviewService are
// asked (X-Internal-Key) to delete everything of that user. A down service is reported, queued and retryable.
// Another user is never touched.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');
const { default: GeneratedCv } = await import('../backend/models/GeneratedCv.js');
const { default: QuizAttempt } = await import('../backend/models/QuizAttempt.js');
const { default: LearningPath } = await import('../backend/models/LearningPath.js');
const { default: PendingLlmDeletion } = await import('../backend/models/PendingLlmDeletion.js');
const { default: PendingUserDeletion } = await import('../backend/models/PendingUserDeletion.js');
const { default: ErrorLog } = await import('../backend/models/ErrorLog.js');
const { default: SecurityEvent } = await import('../backend/models/SecurityEvent.js');
const { default: AdminLog } = await import('../backend/admin/models/AdminLog.js');
const { maskEmail } = await import('../backend/services/userDeletion.js');

const calls = [];
const stub = (name) => http.createServer((req, res) => {
  calls.push({ service: name, method: req.method, url: req.url, key: req.headers['x-internal-key'] });
  res.writeHead(200, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, data: {} }));
});
const ai = stub('ai');
const interview = stub('interview');
const url = (s) => `http://localhost:${s.address().port}`;
const DOWN = 'http://127.0.0.1:9';

let admin; let jobSeeker;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const asAdmin = (r) => r.set('Authorization', `Bearer ${sign(admin)}`);

const seedUser = async (name) => {
  const user = await User.create({ name: `${name} Test`, email: `${name.toLowerCase()}-del@example.com`, password: 'abcd1234' });
  const userId = user._id;
  await Profile.create({ userId, skills: { manual: ['Python'] },
    verifiedSkills: [{ skill: 'Python', skillKey: 'python', level: 'Advanced', score: 90, verifiedAt: new Date() }] });
  await GeneratedCv.create({ userId, title: `${name} CV` });
  await QuizAttempt.create({ userId, skill: 'Python', skillKey: 'python', mode: 'full', startedAt: new Date(), expiresAt: new Date() });
  await LearningPath.create({ userId, professionId: 'curated:web', title: 'Web', modules: [] });
  await PendingLlmDeletion.create({ userId: String(userId) });
  await ErrorLog.create({ level: 'warning', service: 'core', message: 'x', userId: String(userId) });
  await SecurityEvent.create({ event: 'LOGIN_FAILED', userId: String(userId) });
  await AdminLog.create({ adminId: admin._id, action: 'UPDATE_USER', resource: 'User', resourceId: String(userId),
    details: { name: user.name, email: user.email } });
  return user;
};

const coreCounts = async (user) => {
  const userId = user._id;
  return {
    user: await User.countDocuments({ _id: userId }), profile: await Profile.countDocuments({ userId }),
    cvs: await GeneratedCv.countDocuments({ userId }), attempts: await QuizAttempt.countDocuments({ userId }),
    paths: await LearningPath.countDocuments({ userId }), pendingLlm: await PendingLlmDeletion.countDocuments({ userId: String(userId) }),
    errorLogs: await ErrorLog.countDocuments({ userId: String(userId) }),
    securityEvents: await SecurityEvent.countDocuments({ userId: String(userId) }),
  };
};

beforeAll(async () => {
  await Promise.all([ai, interview].map((s) => new Promise((r) => s.listen(0, r))));
  await connectTestDb();
  admin = await User.create({ name: 'Admin Test', email: 'del-admin@example.com', password: 'admin1234', role: 'Admin' });
  jobSeeker = await User.create({ name: 'Job Seeker', email: 'del-js@example.com', password: 'abcd1234' });
});

afterAll(async () => {
  process.env.AI_SERVICE_URL = DOWN;
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  for (const s of [ai, interview]) {
    s.closeAllConnections();
    await new Promise((r) => s.close(r));
  }
  await dropTestDb();
});

beforeEach(() => {
  calls.length = 0;
  process.env.AI_SERVICE_URL = url(ai);
  process.env.INTERVIEW_SERVICE_URL = url(interview);
});

test('deleting a user removes all their data in every service; another user is untouched', async () => {
  const alice = await seedUser('Alice');
  const bob = await seedUser('Bob');
  const res = await asAdmin(request(app).delete(`/api/admin/users/${alice._id}`));
  expect(res.status).toBe(200);
  expect(res.body.cleanup).toEqual({ core: 'done', ai: 'done', interview: 'done' });
  expect(await coreCounts(alice)).toEqual({ user: 0, profile: 0, cvs: 0, attempts: 0, paths: 0, pendingLlm: 0, errorLogs: 0, securityEvents: 0 });
  expect(await coreCounts(bob)).toEqual({ user: 1, profile: 1, cvs: 1, attempts: 1, paths: 1, pendingLlm: 1, errorLogs: 1, securityEvents: 1 });
  expect(await ErrorLog.countDocuments({ message: 'x' })).toBe(2); // the events stay, without the user id
  // Remote deletes, with the internal key, for this user only.
  expect(calls.map(({ service, method, url: u }) => [service, method, u]).sort()).toEqual([
    ['ai', 'DELETE', `/internal/users/${alice._id}/data`], ['interview', 'DELETE', `/internal/users/${alice._id}/interviews`]]);
  expect(calls.every((c) => c.key === process.env.INTERNAL_API_KEY)).toBe(true);
  // Audit: earlier entries about the user lose personal details; the deletion is logged with a masked email only.
  const audit = await AdminLog.find({ resourceId: String(alice._id) }).lean();
  expect(audit.find((a) => a.action === 'UPDATE_USER').details).toEqual({ redacted: 'user deleted' });
  expect(audit.find((a) => a.action === 'DELETE_USER').details.email).toBe('a***@example.com');
  expect(JSON.stringify(audit)).not.toContain('alice-del@example.com');
  expect((await AdminLog.findOne({ resourceId: String(bob._id) }).lean()).details.email).toBe('bob-del@example.com');
  expect(await PendingUserDeletion.countDocuments()).toBe(0);
});

test('a service that is down is reported, queued and can be retried by an admin', async () => {
  const carol = await seedUser('Carol');
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  const res = await asAdmin(request(app).delete(`/api/admin/users/${carol._id}`));
  expect(res.status).toBe(200);
  expect(res.body.cleanup).toEqual({ core: 'done', ai: 'done', interview: 'failed' });
  expect(res.body.message).toMatch(/could not be deleted yet \(interview\)/);
  expect(await User.exists({ _id: carol._id })).toBeNull(); // Core data is gone regardless
  const warning = await ErrorLog.findOne({ errorType: 'INTERVIEW_DELETE_FAILED' }).lean();
  expect(warning.message).toBe("Could not delete the user's mock interviews: unreachable"); // no personal data
  const pending = (await asAdmin(request(app).get('/api/admin/users/deletions/pending'))).body.data;
  expect(pending).toMatchObject({ count: 1, items: [{ userId: String(carol._id), parts: ['interview'], attempts: 1 }] });

  // Still down: retry keeps it pending.
  let retry = (await asAdmin(request(app).post('/api/admin/users/deletions/retry'))).body.data;
  expect(retry).toEqual({ retried: 1, completed: 0, stillPending: 1 });
  // Back up: retry only asks the part that failed, then the entry is gone.
  process.env.INTERVIEW_SERVICE_URL = url(interview);
  calls.length = 0;
  retry = (await asAdmin(request(app).post('/api/admin/users/deletions/retry'))).body.data;
  expect(retry).toEqual({ retried: 1, completed: 1, stillPending: 0 });
  expect(calls.map((c) => [c.service, c.url])).toEqual([['interview', `/internal/users/${carol._id}/interviews`]]);
});

test('both services down: both parts pending; only admins may list or retry', async () => {
  const dave = await seedUser('Dave');
  process.env.AI_SERVICE_URL = DOWN;
  process.env.INTERVIEW_SERVICE_URL = DOWN;
  const res = await asAdmin(request(app).delete(`/api/admin/users/${dave._id}`));
  expect(res.body.cleanup).toEqual({ core: 'done', ai: 'failed', interview: 'failed' });
  expect((await PendingUserDeletion.findOne({ userId: String(dave._id) }).lean()).parts.sort()).toEqual(['ai', 'interview']);
  expect((await ErrorLog.findOne({ errorType: 'AI_USER_DATA_DELETE_FAILED' }).lean()).message)
    .toBe("Could not delete the user's AI data: unreachable");
  const js = (r) => r.set('Authorization', `Bearer ${sign(jobSeeker)}`);
  expect((await js(request(app).post('/api/admin/users/deletions/retry'))).status).toBe(403);
  expect((await js(request(app).get('/api/admin/users/deletions/pending'))).status).toBe(403);
  await PendingUserDeletion.deleteMany({});
});

test('maskEmail keeps only the first letter and the domain', () => {
  expect(maskEmail('someone@example.com')).toBe('s***@example.com');
  expect(maskEmail('')).toBe('***');
});
