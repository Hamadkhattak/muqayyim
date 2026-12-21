import { jest } from '@jest/globals';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// Module 10 batch 2: the Configuration page API. Only the listed keys; server-side validation (type, range, unknown
// key, readiness weights sum); every change stores a version (who, when, old, new) and writes AdminLog; revert and
// reset; per-key fallback to the default for a missing or invalid stored value; GET /internal/settings for the
// other services; the generic /api/admin/config refuses the managed keys.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: SystemConfig } = await import('../backend/admin/models/SystemConfig.js');
const { default: ConfigVersion } = await import('../backend/admin/models/ConfigVersion.js');
const { default: AdminLog } = await import('../backend/admin/models/AdminLog.js');
const settings = await import('../backend/services/adminSettings.js');

let admin; let seeker;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const as = (r, u = admin) => r.set('Authorization', `Bearer ${sign(u)}`);
const getView = async () => (await as(request(app).get('/api/admin/settings'))).body.data;
const put = (changes, extra = {}) => as(request(app).put('/api/admin/settings')).send({ changes, ...extra });
const valueOf = (view, key) => view.settings.find((s) => s.key === key).value;

beforeAll(async () => {
  await connectTestDb();
  await ConfigVersion.syncIndexes();
  admin = await User.create({ name: 'Admin Settings', email: 'set-admin@example.com', password: 'admin1234', role: 'Admin' });
  seeker = await User.create({ name: 'Seeker Settings', email: 'set-seeker@example.com', password: 'abcd1234' });
});
afterAll(dropTestDb);
beforeEach(async () => {
  await SystemConfig.deleteMany({ key: { $in: settings.SETTING_KEYS } });
  await ConfigVersion.deleteMany({});
  await AdminLog.deleteMany({});
  settings.clearSettingsCache();
});

test('GET lists only the editable settings with range and default; the defaults are today\'s values', async () => {
  const view = await getView();
  expect(view.settings.map((s) => s.key)).toEqual(settings.SETTING_KEYS);
  expect(Object.fromEntries(view.settings.map((s) => [s.key, s.value]))).toEqual({
    'readiness.weights.proof': 40, 'readiness.weights.match': 20, 'readiness.weights.interview': 25,
    'readiness.weights.learning': 15, 'quiz.passMark': 70, 'matching.relatedThreshold': 0.73,
    'interview.topicMinutes.standard': 4, 'interview.topicMinutes.deep': 6, 'interview.maxPerDay': 3,
    'interview.voiceMode': true, 'interview.cameraPresence': true });
  expect(view.settings.find((s) => s.key === 'matching.relatedThreshold')).toMatchObject({ min: 0.6, max: 0.85, default: 0.73 });
  expect(view.settings.find((s) => s.key === 'quiz.passMark')).toMatchObject({ min: 50, max: 90, default: 70 });
  expect(view.settings.every((s) => !('category' in s))).toBe(true);
  expect(view.versions).toEqual([]);
});

test('validation: range, type, unknown key, weights sum — nothing is stored when refused', async () => {
  const cases = [
    [{ 'quiz.passMark': 95 }, 'VALIDATION_ERROR'],
    [{ 'quiz.passMark': 49 }, 'VALIDATION_ERROR'],
    [{ 'quiz.passMark': 72.5 }, 'VALIDATION_ERROR'],
    [{ 'quiz.passMark': '80' }, 'VALIDATION_ERROR'],
    [{ 'matching.relatedThreshold': 0.59 }, 'VALIDATION_ERROR'],
    [{ 'matching.relatedThreshold': 0.86 }, 'VALIDATION_ERROR'],
    [{ 'interview.topicMinutes.deep': 11 }, 'VALIDATION_ERROR'],
    [{ 'interview.maxPerDay': 0 }, 'VALIDATION_ERROR'],
    [{ 'interview.voiceMode': 'false' }, 'VALIDATION_ERROR'],
    [{ 'readiness.weights.proof': 61, 'readiness.weights.match': 0, 'readiness.weights.interview': 24, 'readiness.weights.learning': 15 }, 'VALIDATION_ERROR'],
    [{ 'readiness.weights.proof': 45 }, 'WEIGHTS_SUM'], // 105
    [{ 'scoring.secret': 1 }, 'UNKNOWN_SETTING'],
    [{ 'quiz.passMark': 80, 'matching.related_credit': true }, 'UNKNOWN_SETTING'],
  ];
  for (const [changes, code] of cases) {
    const res = await put(changes);
    expect([res.status, res.body.code]).toEqual([400, code]);
  }
  expect((await put([1, 2])).status).toBe(400);
  expect((await put({ 'quiz.passMark': 70 })).body.code).toBe('NO_CHANGES');
  expect(await SystemConfig.countDocuments({ key: { $in: settings.SETTING_KEYS } })).toBe(0);
  expect(await ConfigVersion.countDocuments()).toBe(0);
});

test('admins only', async () => {
  expect((await as(request(app).get('/api/admin/settings'), seeker)).status).toBe(403);
  expect((await as(request(app).put('/api/admin/settings'), seeker).send({ changes: { 'quiz.passMark': 80 } })).status).toBe(403);
  expect((await request(app).post('/api/admin/settings/reset')).status).toBe(401);
});

test('save stores a version (who, when, old → new) and AdminLog; revert and reset, each versioned and logged', async () => {
  let res = await put({ 'readiness.weights.proof': 50, 'readiness.weights.learning': 5, 'quiz.passMark': 80,
    'matching.relatedThreshold': 0.7, 'interview.voiceMode': false, 'readiness.weights.match': 20 }, { expectedVersion: 0 });
  expect(res.status).toBe(200);
  expect(res.body.data.version).toBe(1);
  const v1 = await ConfigVersion.findOne({ version: 1 }).lean();
  expect(v1).toMatchObject({ action: 'save', adminId: admin._id });
  expect(v1.createdAt).toBeInstanceOf(Date);
  expect(v1.changes).toEqual([ // the unchanged match weight is not a change
    { key: 'readiness.weights.proof', old: 40, new: 50 }, { key: 'readiness.weights.learning', old: 15, new: 5 },
    { key: 'quiz.passMark', old: 70, new: 80 }, { key: 'matching.relatedThreshold', old: 0.73, new: 0.7 },
    { key: 'interview.voiceMode', old: true, new: false }]);
  expect(res.body.data.versions[0]).toMatchObject({ version: 1, action: 'save', by: { name: 'Admin Settings' } });
  let log = await AdminLog.findOne({ action: 'UPDATE_SETTINGS' }).lean();
  expect(log).toMatchObject({ resource: 'Settings', resourceId: '1', details: { version: 1 } });
  expect(log.details.changes).toHaveLength(5);
  expect(valueOf(res.body.data, 'quiz.passMark')).toBe(80);
  expect(await settings.quizPassMark()).toBe(80);
  expect(await settings.readinessWeights()).toEqual({ proof: 0.5, match: 0.2, interview: 0.25, learning: 0.05 });

  // a stale page (expectedVersion 0) is refused
  res = await put({ 'interview.maxPerDay': 5 }, { expectedVersion: 0 });
  expect([res.status, res.body.code]).toEqual([409, 'SETTINGS_CHANGED']);

  res = await put({ 'interview.maxPerDay': 5 }, { expectedVersion: 1 });
  expect(res.body.data.version).toBe(2);

  // revert undoes the latest change only (version 2)
  res = await as(request(app).post('/api/admin/settings/revert')).send({ expectedVersion: 2 });
  expect(res.status).toBe(200);
  expect(valueOf(res.body.data, 'interview.maxPerDay')).toBe(3);
  expect(valueOf(res.body.data, 'quiz.passMark')).toBe(80);
  expect(res.body.data.versions[0]).toMatchObject({ version: 3, action: 'revert', revertOf: 2,
    changes: [{ key: 'interview.maxPerDay', old: 5, new: 3 }] });
  expect(await AdminLog.countDocuments({ action: 'REVERT_SETTINGS' })).toBe(1);

  // reset: every setting back to its default, as one version
  res = await as(request(app).post('/api/admin/settings/reset')).send({});
  expect(res.status).toBe(200);
  expect(res.body.data.settings.every((s) => s.value === s.default)).toBe(true);
  expect(res.body.data.versions[0]).toMatchObject({ version: 4, action: 'reset' });
  expect(res.body.data.versions[0].changes.map((c) => c.key).sort()).toEqual(['interview.voiceMode', 'matching.relatedThreshold',
    'quiz.passMark', 'readiness.weights.learning', 'readiness.weights.proof']);
  log = await AdminLog.findOne({ action: 'RESET_SETTINGS' }).lean();
  expect(log.details.version).toBe(4);
  expect((await as(request(app).post('/api/admin/settings/reset')).send({})).body.code).toBe('NO_CHANGES');
});

test('revert with no history → NOTHING_TO_REVERT', async () => {
  const res = await as(request(app).post('/api/admin/settings/revert')).send({});
  expect([res.status, res.body.code]).toEqual([400, 'NOTHING_TO_REVERT']);
});

test('fallback: a missing or invalid stored value → its default; weights not adding up to 100 → all four defaults', async () => {
  await SystemConfig.create([
    { key: 'quiz.passMark', value: 'eighty' },
    { key: 'matching.relatedThreshold', value: 2 },
    { key: 'interview.maxPerDay', value: 7 }, // valid: kept
    { key: 'readiness.weights.proof', value: 50 }, // valid alone, but the sum is 110
  ]);
  settings.clearSettingsCache();
  const { values, fallbacks } = await settings.effectiveSettings();
  expect(values).toMatchObject({ 'quiz.passMark': 70, 'matching.relatedThreshold': 0.73, 'interview.maxPerDay': 7,
    'readiness.weights.proof': 40 });
  expect(fallbacks.sort()).toEqual(['matching.relatedThreshold', 'quiz.passMark', 'readiness.weights.proof']);
  expect(await settings.readinessWeights()).toEqual({ proof: 0.4, match: 0.2, interview: 0.25, learning: 0.15 });
  const view = await getView();
  expect(view.settings.find((s) => s.key === 'quiz.passMark')).toMatchObject({ value: 70, usingDefaultBecauseInvalid: true });
  // the internal route gives the same safe values
  const res = await request(app).get('/internal/settings').set('X-Internal-Key', process.env.INTERNAL_API_KEY);
  expect(res.status).toBe(200);
  expect(res.body.data.values).toMatchObject({ 'quiz.passMark': 70, 'matching.relatedThreshold': 0.73, 'interview.maxPerDay': 7 });
});

test('GET /internal/settings needs X-Internal-Key; it returns every value in use and the version', async () => {
  expect((await request(app).get('/internal/settings')).status).toBe(401);
  await put({ 'interview.topicMinutes.deep': 8, 'interview.cameraPresence': false });
  const res = await request(app).get('/internal/settings').set('X-Internal-Key', process.env.INTERNAL_API_KEY);
  expect(res.body.data).toMatchObject({ version: 1, values: { 'interview.topicMinutes.deep': 8, 'interview.cameraPresence': false,
    'interview.topicMinutes.standard': 4 } });
  expect(Object.keys(res.body.data.values)).toEqual(settings.SETTING_KEYS);
});

test('the generic /api/admin/config cannot create, change or delete a managed key', async () => {
  const create = await as(request(app).post('/api/admin/config')).send({ key: 'quiz.passMark', value: 10 });
  const update = await as(request(app).put('/api/admin/config/quiz.passMark')).send({ value: 10 });
  const del = await as(request(app).delete('/api/admin/config/quiz.passMark'));
  expect([create, update, del].map((r) => [r.status, r.body.code])).toEqual(Array(3).fill([400, 'MANAGED_SETTING']));
  expect(await SystemConfig.countDocuments({ key: 'quiz.passMark' })).toBe(0);
});

test('a database error while reading → the defaults, never an exception', async () => {
  const spy = jest.spyOn(SystemConfig, 'find').mockImplementation(() => { throw new Error('db down'); });
  try {
    settings.clearSettingsCache();
    const { values } = await settings.effectiveSettings();
    expect(values).toEqual(settings.DEFAULTS);
  } finally {
    spy.mockRestore();
  }
});
