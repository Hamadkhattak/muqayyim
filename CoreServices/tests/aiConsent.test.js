import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import './authMocks.js';

// One AI consent for all AI features (version 2026-12-03): a consent to an older notice (2026-10-18) counts as no
// consent for CV assist, learning paths and skill quizzes; agreeing once to the current notice unlocks all of them
// without further prompts; withdrawing locks all of them again. AIServices is unreachable here (closed port), so an
// unlocked AI call answers "unavailable" instead of AI_CONSENT_REQUIRED — the consent gate was passed.

process.env.LLM_DELETE_RETRY_DELAYS_MS = '0,0'; // the withdrawal's cache deletion retries without waiting

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: Profile } = await import('../backend/models/Profile.js');
const { AI_CONSENT_VERSION } = await import('../backend/constants/aiConsent.js');
const { flushLlmDeletes } = await import('../backend/services/aiLlmClient.js');

let user;
const sign = (u) => jwt.sign({ userId: String(u._id), id: String(u._id), role: u.role }, process.env.JWT_SECRET);
const as = (r) => r.set('Authorization', `Bearer ${sign(user)}`);
const features = {
  cvAssist: () => as(request(app).post('/api/ai/cv-assist')).send({ target: 'summary', mode: 'generate', currentText: 'x' }),
  learningPath: () => as(request(app).post('/api/learning-paths')).send({ professionId: 'curated:frontend-developer',
    preferences: { cost: 'free', hoursPerWeek: 5 } }),
  quizSkills: () => as(request(app).get('/api/skill-verification/skills')),
  quizStart: () => as(request(app).post('/api/skill-verification/quizzes')).send({ skill: 'React', mode: 'full' }),
};
const codes = async () => Object.fromEntries(await Promise.all(Object.entries(features).map(async ([k, f]) => {
  const res = await f();
  return [k, res.body.code === 'AI_CONSENT_REQUIRED' ? 'consent' : 'open'];
})));

beforeAll(async () => {
  await connectTestDb();
  user = await User.create({ name: 'Consent Test', email: 'consent-all@example.com', password: 'abcd1234' });
  await Profile.create({ userId: user._id, skills: { manual: ['React'] } });
});
afterAll(async () => {
  await flushLlmDeletes();
  await dropTestDb();
});

test('the version was bumped to 2026-12-03', () => {
  expect(AI_CONSENT_VERSION).toBe('2026-12-03');
});

test('a consent to the previous notice (2026-10-18) is not a consent for any AI feature', async () => {
  await User.updateOne({ _id: user._id }, { $set: { aiConsent: { granted: true, version: '2026-10-18', provider: 'Google Gemini' } } });
  const state = await as(request(app).get('/api/ai/consent'));
  expect(state.body.data).toMatchObject({ granted: false, version: '2026-10-18', currentVersion: '2026-12-03' });
  expect(await codes()).toEqual({ cvAssist: 'consent', learningPath: 'consent', quizSkills: 'consent', quizStart: 'consent' });
  expect((await as(request(app).post('/api/ai/consent')).send({ agree: true, version: '2026-10-18' })).body.code)
    .toBe('CONSENT_VERSION_CHANGED');
});

test('agreeing once to the current notice unlocks CV assist, learning paths and skill quizzes; withdrawing locks them again', async () => {
  const agreed = await as(request(app).post('/api/ai/consent')).send({ agree: true, version: '2026-12-03' });
  expect(agreed.body.data.granted).toBe(true);
  expect(await codes()).toEqual({ cvAssist: 'open', learningPath: 'open', quizSkills: 'open', quizStart: 'open' });
  expect((await features.quizSkills()).status).toBe(200);
  expect(await codes()).toEqual({ cvAssist: 'open', learningPath: 'open', quizSkills: 'open', quizStart: 'open' }); // no new prompt
  const withdrawn = await as(request(app).delete('/api/ai/consent'));
  expect(withdrawn.body.data.granted).toBe(false);
  expect(await codes()).toEqual({ cvAssist: 'consent', learningPath: 'consent', quizSkills: 'consent', quizStart: 'consent' });
});
