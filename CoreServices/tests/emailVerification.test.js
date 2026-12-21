import { jest } from '@jest/globals';
import crypto from 'crypto';
import request from 'supertest';
import jwt from 'jsonwebtoken';
import { connectTestDb, dropTestDb } from './helpers.js';
import { mail } from './authMocks.js';

// Email verification (backend): 6-digit codes (HMAC only, 10 min, 5 tries, 60 s cooldown, hourly cap),
// login / old tokens blocked while unverified, re-register, reset verifies, email change, migration,
// admin resend / manual verify / email edit with AdminLog. Mail is mocked; the code is read from it.

const { default: app } = await import('../app.js');
const { default: User } = await import('../backend/models/User.js');
const { default: AdminLog } = await import('../backend/admin/models/AdminLog.js');
const { default: EmailVerification } = await import('../backend/models/EmailVerification.js');
const { migrateEmailVerified } = await import('../backend/migrations/emailVerified.js');
const { verificationSecret, assertVerificationSecret, SENDS_PER_HOUR } = await import('../backend/config/verification.js');

const STRONG = 'abcd1234';
let n = 0;
const uniqueEmail = () => `ev${Date.now()}_${n++}@example.com`;
const sign = (user) => jwt.sign({ userId: String(user._id), id: String(user._id), role: user.role }, process.env.JWT_SECRET);
const auth = (token) => ({ Authorization: `Bearer ${token}` });

const register = (email, { name = 'New User', password = STRONG } = {}) =>
  request(app).post('/api/auth/register').send({ name, email, password, passwordConfirm: password });
const login = (email, password = STRONG) => request(app).post('/api/auth/login').send({ email, password });
const verify = (email, code) => request(app).post('/api/auth/verify-email').send({ email, code });
const resend = (email) => request(app).post('/api/auth/resend-code').send({ email });

// Mail sent to `email` by the verification flow, newest last.
const codeMails = (email) => mail.sendEmail.mock.calls.filter((c) => c[0] === email && c[1] === 'Your Muqayyim verification code');
const lastCode = (email) => {
  const calls = codeMails(email);
  expect(calls.length).toBeGreaterThan(0);
  return calls[calls.length - 1][3].match(/\b(\d{6})\b/)[1];
};
const otherCode = (code) => String((Number(code) + 1) % 1_000_000).padStart(6, '0');
const record = (user, purpose = 'signup') => EmailVerification.findOne({ userId: user._id ?? user, purpose });
const ageSend = (userId, purpose, ms) => EmailVerification.updateOne({ userId, purpose }, { $set: { lastSentAt: new Date(Date.now() - ms) } });

let admin;
let adminToken;

beforeAll(async () => {
  await connectTestDb();
  await User.init();
  await EmailVerification.init();
  admin = await User.create({ name: 'Admin', email: 'ev-admin@example.com', password: 'admin1234', role: 'Admin' });
  adminToken = sign(admin);
});

afterAll(dropTestDb);

beforeEach(() => {
  mail.sendEmail.mockClear();
  mail.sendEmail.mockImplementation(async () => true);
});

describe('sign-up with a code', () => {
  test('register → code by email → verify → token; the code is stored only as an HMAC and never logged', async () => {
    const log = jest.spyOn(console, 'log').mockImplementation(() => {});
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const email = uniqueEmail();
    const res = await register(email);
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ success: true, verificationRequired: true, codeSent: true, email });
    expect(res.body.token).toBeUndefined();
    const user = await User.findOne({ email });
    expect(user.emailVerified).toBe(false);

    const [call] = codeMails(email);
    const [, subject, html, text] = call;
    expect(subject).toBe('Your Muqayyim verification code');
    expect(text).toMatch(/expires in 10 minutes/);
    expect(text).toMatch(/If you didn't sign up/);
    const code = lastCode(email);
    expect(html).toContain(code);

    const stored = await record(user);
    expect(stored.codeHash).toMatch(/^[0-9a-f]{64}$/);
    const expected = crypto.createHmac('sha256', verificationSecret()).update(`${user._id}:signup:${code}`).digest('hex');
    expect(stored.codeHash).toBe(expected);
    expect(JSON.stringify(stored.toObject())).not.toContain(code);

    const ok = await verify(email.toUpperCase(), code);
    expect(ok.status).toBe(200);
    expect(typeof ok.body.token).toBe('string');
    expect((await request(app).get('/api/auth/profile').set(auth(ok.body.token))).body.user).toMatchObject({ email, emailVerified: true });
    expect(await User.findById(user._id).lean()).toMatchObject({ emailVerified: true, verifiedVia: 'code' });

    // Used once: the same code again fails.
    expect((await verify(email, code)).status).toBe(400);
    const logged = [...log.mock.calls, ...warn.mock.calls].map((c) => c.join(' ')).join('\n');
    expect(logged).not.toContain(code);
    log.mockRestore();
    warn.mockRestore();
  });

  test('5 wrong codes void it: the right code then fails too; all failures look the same', async () => {
    const email = uniqueEmail();
    await register(email);
    const code = lastCode(email);
    for (let i = 0; i < 5; i++) {
      const res = await verify(email, otherCode(code));
      expect(res.status).toBe(400);
      expect(res.body.code).toBe('INVALID_CODE');
    }
    const after = await verify(email, code);
    expect(after.status).toBe(400);
    expect(after.body).toEqual((await verify('nobody@example.com', code)).body); // same reply as no account
    expect((await User.findOne({ email })).emailVerified).toBe(false);
  });

  test('an expired code is refused', async () => {
    const email = uniqueEmail();
    await register(email);
    const code = lastCode(email);
    const user = await User.findOne({ email });
    await EmailVerification.updateOne({ userId: user._id, purpose: 'signup' }, { $set: { expiresAt: new Date(Date.now() - 1000) } });
    const res = await verify(email, code);
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('INVALID_CODE');
  });

  test('a badly formed code → 400 VALIDATION_ERROR (not counted)', async () => {
    const res = await verify(uniqueEmail(), '12ab');
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });
});

describe('resend', () => {
  test('60 s cooldown, then a new code (the old one stops working); same reply for unknown emails', async () => {
    const email = uniqueEmail();
    await register(email);
    const first = lastCode(email);
    const user = await User.findOne({ email });

    const soon = await resend(email);
    expect(soon.status).toBe(200);
    expect(codeMails(email)).toHaveLength(1); // cooldown: nothing sent
    expect(soon.body).toEqual((await resend('nobody-here@example.com')).body);

    await ageSend(user._id, 'signup', 61 * 1000);
    expect((await resend(email)).status).toBe(200);
    expect(codeMails(email)).toHaveLength(2);
    const second = lastCode(email);
    if (second !== first) expect((await verify(email, first)).status).toBe(400);
    expect((await verify(email, second)).status).toBe(200);
  });

  test(`hourly cap: at most ${SENDS_PER_HOUR} codes per hour, then sends resume after the window`, async () => {
    const email = uniqueEmail();
    await register(email); // send 1
    const user = await User.findOne({ email });
    for (let i = 1; i < SENDS_PER_HOUR + 2; i++) {
      await ageSend(user._id, 'signup', 61 * 1000);
      await resend(email);
    }
    expect(codeMails(email)).toHaveLength(SENDS_PER_HOUR);

    await EmailVerification.updateOne({ userId: user._id, purpose: 'signup' },
      { $set: { windowStart: new Date(Date.now() - 61 * 60 * 1000), lastSentAt: new Date(Date.now() - 61 * 1000) } });
    await resend(email);
    expect(codeMails(email)).toHaveLength(SENDS_PER_HOUR + 1);
    expect((await record(user)).sendsInWindow).toBe(1);
  });
});

describe('login and sessions while unverified', () => {
  test('right password but unverified → 403 EMAIL_NOT_VERIFIED, no token; a wrong password is still 401', async () => {
    const email = uniqueEmail();
    await register(email);
    const res = await login(email);
    expect(res.status).toBe(403);
    expect(res.body).toMatchObject({ code: 'EMAIL_NOT_VERIFIED', email });
    expect(res.body.token).toBeUndefined();
    expect((await login(email, 'wrong-pass1')).status).toBe(401);
  });

  test('an existing token stops working once the account is unverified; accounts without the field still work', async () => {
    const legacy = await User.create({ name: 'Old', email: uniqueEmail(), password: STRONG });
    expect(legacy.emailVerified).toBeUndefined();
    const token = sign(legacy);
    expect((await request(app).get('/api/auth/profile').set(auth(token))).status).toBe(200);

    await User.updateOne({ _id: legacy._id }, { $set: { emailVerified: false } });
    const res = await request(app).get('/api/auth/profile').set(auth(token));
    expect(res.status).toBe(403);
    expect(res.body.code).toBe('EMAIL_NOT_VERIFIED');
  });
});

describe('re-register', () => {
  test('an unverified account takes the new name and password and gets a fresh code', async () => {
    const email = uniqueEmail();
    await register(email, { name: 'First Try', password: 'first1234' });
    const user = await User.findOne({ email });
    await ageSend(user._id, 'signup', 61 * 1000);

    const again = await register(email, { name: 'Second Try', password: 'second1234' });
    expect(again.status).toBe(201);
    expect(again.body).toMatchObject({ verificationRequired: true, codeSent: true });
    expect(codeMails(email)).toHaveLength(2);
    expect(await User.countDocuments({ email })).toBe(1);

    expect((await verify(email, lastCode(email))).status).toBe(200);
    expect((await User.findOne({ email })).name).toBe('Second Try');
    expect((await login(email, 'second1234')).status).toBe(200);
    expect((await login(email, 'first1234')).status).toBe(401);
  });

  test('within the cooldown the account is still updated but no second code is sent', async () => {
    const email = uniqueEmail();
    await register(email);
    const res = await register(email, { name: 'Quick Again' });
    expect(res.status).toBe(201);
    expect(res.body).toMatchObject({ codeSent: false });
    expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
    expect(codeMails(email)).toHaveLength(1);
  });

  test('verified and legacy accounts keep the duplicate error', async () => {
    const verified = await User.create({ name: 'V', email: uniqueEmail(), password: STRONG, emailVerified: true, verifiedVia: 'code' });
    const legacy = await User.create({ name: 'L', email: uniqueEmail(), password: STRONG });
    for (const u of [verified, legacy]) {
      const res = await register(u.email);
      expect(res.status).toBe(409);
      expect(res.body.message).toBe('Email already in use');
    }
    expect(mail.sendEmail).not.toHaveBeenCalled();
  });
});

describe('password reset', () => {
  const setResetToken = async (userId) => {
    const token = crypto.randomBytes(32).toString('hex');
    await User.updateOne({ _id: userId }, {
      $set: { resetToken: crypto.createHash('sha256').update(token).digest('hex'), resetTokenExpiry: Date.now() + 60_000 },
    });
    return token;
  };

  test('a reset via the email link verifies the email (verifiedVia "reset")', async () => {
    const email = uniqueEmail();
    await register(email);
    const user = await User.findOne({ email });
    const token = await setResetToken(user._id);
    const res = await request(app).post(`/api/auth/reset-password/${token}`).send({ password: 'newpass99', passwordConfirm: 'newpass99' });
    expect(res.status).toBe(200);
    expect(await User.findById(user._id).lean()).toMatchObject({ emailVerified: true, verifiedVia: 'reset' });
    expect((await login(email, 'newpass99')).status).toBe(200);
  });

  test('an already verified (legacy) account keeps its verifiedVia', async () => {
    const user = await User.create({ name: 'L', email: uniqueEmail(), password: STRONG, emailVerified: true, verifiedVia: 'legacy' });
    const token = await setResetToken(user._id);
    await request(app).post(`/api/auth/reset-password/${token}`).send({ password: 'newpass99', passwordConfirm: 'newpass99' });
    expect((await User.findById(user._id).lean()).verifiedVia).toBe('legacy');
  });
});

describe('email change', () => {
  const makeVerified = () =>
    User.create({ name: 'Changer', email: uniqueEmail(), password: STRONG, emailVerified: true, verifiedVia: 'code' });
  const change = (token, email) => request(app).put('/api/auth/profile').set(auth(token)).send({ email });
  const confirm = (token, code) => request(app).post('/api/auth/email-change/verify').set(auth(token)).send({ code });

  test('the new email waits for its code; the old one stays until then; then it is swapped', async () => {
    const user = await makeVerified();
    const token = sign(user);
    const next = uniqueEmail();

    const res = await change(token, next.toUpperCase());
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({ emailChangePending: true, pendingEmail: next, codeSent: true });
    expect(res.body.user.email).toBe(user.email);
    expect(await User.findById(user._id).lean()).toMatchObject({ email: user.email, pendingEmail: next, emailVerified: true });
    expect(codeMails(user.email)).toHaveLength(0); // sent to the new address only

    const code = lastCode(next);
    expect((await confirm(token, otherCode(code))).status).toBe(400);
    const ok = await confirm(token, code);
    expect(ok.status).toBe(200);
    expect(ok.body.user.email).toBe(next);
    const after = await User.findById(user._id).lean();
    expect(after).toMatchObject({ email: next, emailVerified: true, verifiedVia: 'code' });
    expect(after.pendingEmail).toBeUndefined();
    expect((await login(next)).status).toBe(200); // the session also still works
  });

  test('if the new email was taken meanwhile → 409 and the pending change is dropped', async () => {
    const user = await makeVerified();
    const token = sign(user);
    const next = uniqueEmail();
    await change(token, next);
    const code = lastCode(next);
    await User.create({ name: 'Faster', email: next, password: STRONG });

    const res = await confirm(token, code);
    expect(res.status).toBe(409);
    expect(res.body.message).toBe('Email already in use');
    const after = await User.findById(user._id).lean();
    expect(after.email).toBe(user.email);
    expect(after.pendingEmail).toBeUndefined();
  });

  test('cancel: the pending email is dropped, the current email stays and the code stops working', async () => {
    const user = await makeVerified();
    const token = sign(user);
    const next = uniqueEmail();
    await change(token, next);
    const code = lastCode(next);

    const res = await request(app).delete('/api/auth/email-change').set(auth(token));
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe(user.email);
    expect((await User.findById(user._id).lean()).pendingEmail).toBeUndefined();
    expect((await confirm(token, code)).body.code).toBe('NO_PENDING_EMAIL');
    expect((await record(user, 'email_change')).voided).toBe(true);
  });

  test('resend for a pending change: cooldown → 429 with retryAfterSeconds; nothing pending → 400', async () => {
    const user = await makeVerified();
    const token = sign(user);
    expect((await request(app).post('/api/auth/email-change/resend').set(auth(token))).body.code).toBe('NO_PENDING_EMAIL');
    await change(token, uniqueEmail());
    const res = await request(app).post('/api/auth/email-change/resend').set(auth(token));
    expect(res.status).toBe(429);
    expect(res.body.retryAfterSeconds).toBeGreaterThan(0);
  });
});

describe('admin', () => {
  const asAdmin = (req) => req.set(auth(adminToken));

  test('resend: sends a code to an unverified user and logs RESEND_VERIFICATION; cooldown → 429; verified → 400', async () => {
    const email = uniqueEmail();
    await register(email);
    const user = await User.findOne({ email });
    await ageSend(user._id, 'signup', 61 * 1000);

    const res = await asAdmin(request(app).post(`/api/admin/users/${user._id}/verification/resend`));
    expect(res.status).toBe(200);
    expect(codeMails(email)).toHaveLength(2);
    expect(await AdminLog.findOne({ action: 'RESEND_VERIFICATION', resourceId: String(user._id), status: 'success' })).not.toBeNull();

    const again = await asAdmin(request(app).post(`/api/admin/users/${user._id}/verification/resend`));
    expect(again.status).toBe(429);
    expect(await AdminLog.findOne({ action: 'RESEND_VERIFICATION', resourceId: String(user._id), status: 'failure' })).not.toBeNull();

    const verified = await asAdmin(request(app).post(`/api/admin/users/${admin._id}/verification/resend`));
    expect(verified.status).toBe(400);
    expect(verified.body.code).toBe('ALREADY_VERIFIED');
  });

  test('manual verify: verifiedVia "admin", AdminLog MANUAL_VERIFY, open code voided, the user can log in', async () => {
    const email = uniqueEmail();
    await register(email);
    const code = lastCode(email);
    const user = await User.findOne({ email });

    const res = await asAdmin(request(app).post(`/api/admin/users/${user._id}/verify`));
    expect(res.status).toBe(200);
    expect(await User.findById(user._id).lean()).toMatchObject({ emailVerified: true, verifiedVia: 'admin' });
    expect(await AdminLog.findOne({ action: 'MANUAL_VERIFY', resourceId: String(user._id) })).not.toBeNull();
    expect((await login(email)).status).toBe(200);
    expect((await verify(email, code)).status).toBe(400);
    expect((await asAdmin(request(app).post(`/api/admin/users/${user._id}/verify`))).status).toBe(400);
  });

  test('non-admins cannot use the admin routes', async () => {
    const seeker = await User.create({ name: 'S', email: uniqueEmail(), password: STRONG });
    const res = await request(app).post(`/api/admin/users/${seeker._id}/verify`).set(auth(sign(seeker)));
    expect(res.status).toBe(403);
  });

  test('admin email edit: the user becomes unverified, a code goes to the new address, AdminLog says so; own email → 400', async () => {
    const user = await User.create({ name: 'Edited', email: uniqueEmail(), password: STRONG, emailVerified: true, verifiedVia: 'code' });
    const next = uniqueEmail();
    const res = await asAdmin(request(app).put(`/api/admin/users/${user._id}`).send({ email: next }));
    expect(res.status).toBe(200);
    expect(res.body.data).toMatchObject({ email: next, emailVerified: false, codeSent: true });
    expect(await User.findById(user._id).lean()).toMatchObject({ email: next, emailVerified: false });
    expect(codeMails(next)).toHaveLength(1);
    const entry = await AdminLog.findOne({ action: 'UPDATE_USER', resourceId: String(user._id) }).lean();
    expect(entry.details).toMatchObject({ emailVerificationReset: true, codeSent: true });

    expect((await verify(next, lastCode(next))).status).toBe(200);

    const self = await asAdmin(request(app).put(`/api/admin/users/${admin._id}`).send({ email: uniqueEmail() }));
    expect(self.status).toBe(400);
    expect(self.body.code).toBe('SELF_EMAIL_CHANGE');
  });

  test('create-admin makes a verified account (verifiedVia "admin"); the list filters by verification', async () => {
    const email = uniqueEmail();
    const res = await asAdmin(request(app).post('/api/admin/auth/create-admin').send({ name: 'New Admin', email, password: 'admin5678' }));
    expect(res.status).toBe(201);
    expect(await User.findOne({ email }).lean()).toMatchObject({ emailVerified: true, verifiedVia: 'admin' });

    const pending = uniqueEmail();
    await register(pending);
    const list = await asAdmin(request(app).get('/api/admin/users?verified=false&limit=100'));
    const emails = list.body.data.map((u) => u.email);
    expect(emails).toContain(pending);
    expect(emails).not.toContain(email);
    expect(list.body.data.every((u) => u.emailVerified === false)).toBe(true);
  });
});

describe('migration', () => {
  test('marks accounts without the field as legacy; idempotent; never deletes; dry run changes nothing', async () => {
    await User.deleteMany({});
    await User.create([
      { name: 'Old A', email: uniqueEmail(), password: STRONG },
      { name: 'Old B', email: uniqueEmail(), password: STRONG },
      { name: 'Waiting', email: uniqueEmail(), password: STRONG, emailVerified: false },
      { name: 'Done', email: uniqueEmail(), password: STRONG, emailVerified: true, verifiedVia: 'code' },
    ]);

    const dry = await migrateEmailVerified({ dryRun: true });
    expect(dry).toEqual({ dryRun: true, total: 4, alreadyVerified: 1, unverified: 1, toMigrate: 2, migrated: 0, deleted: 0 });
    expect(await User.countDocuments({ emailVerified: { $exists: false } })).toBe(2);

    const first = await migrateEmailVerified();
    expect(first).toMatchObject({ total: 4, toMigrate: 2, migrated: 2, deleted: 0 });
    expect(await User.countDocuments({ verifiedVia: 'legacy', emailVerified: true })).toBe(2);
    expect(await User.countDocuments({ emailVerified: false })).toBe(1); // waiting accounts stay waiting

    const second = await migrateEmailVerified();
    expect(second).toMatchObject({ total: 4, toMigrate: 0, migrated: 0 });
    expect(await User.countDocuments({})).toBe(4);
  });
});

describe('secret', () => {
  test('missing or short VERIFICATION_CODE_SECRET → startup refuses with a clear message that never shows the value', () => {
    const saved = process.env.VERIFICATION_CODE_SECRET;
    const exit = jest.spyOn(process, 'exit').mockImplementation(() => {});
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      delete process.env.VERIFICATION_CODE_SECRET;
      expect(() => verificationSecret()).toThrow(/VERIFICATION_CODE_SECRET is not set/);
      assertVerificationSecret();
      expect(exit).toHaveBeenCalledWith(1);
      expect(err.mock.calls[0][0]).toMatch(/VERIFICATION_CODE_SECRET is not set/);

      process.env.VERIFICATION_CODE_SECRET = 'short-secret-value';
      expect(() => verificationSecret()).toThrow(/too short/);
      assertVerificationSecret();
      expect(err.mock.calls.map((c) => c.join(' ')).join('\n')).not.toContain('short-secret-value');
    } finally {
      process.env.VERIFICATION_CODE_SECRET = saved;
      exit.mockRestore();
      err.mockRestore();
    }
  });

  test('without the secret no code is issued (register fails instead of using a fallback)', async () => {
    const saved = process.env.VERIFICATION_CODE_SECRET;
    const err = jest.spyOn(console, 'error').mockImplementation(() => {});
    try {
      delete process.env.VERIFICATION_CODE_SECRET;
      const email = uniqueEmail();
      const res = await register(email);
      expect(res.status).toBe(500);
      expect(mail.sendEmail).not.toHaveBeenCalled();
      expect(await User.countDocuments({ email })).toBe(0);
    } finally {
      process.env.VERIFICATION_CODE_SECRET = saved;
      err.mockRestore();
    }
  });
});
