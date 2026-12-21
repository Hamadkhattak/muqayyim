import request from 'supertest';
import './helpers.js';

// Sign-up email checks (real validator, no DNS needed for these two): the 400 names the email field and the
// check's code, so the form can show a clear message under the email field.
const { default: app } = await import('../app.js');

const register = (email) =>
  request(app).post('/api/auth/register').send({ name: 'Check User', email, password: 'abcd1234', passwordConfirm: 'abcd1234' });

test('a disposable domain → 400 on the email field, code EMAIL_DISPOSABLE', async () => {
  const res = await register('someone@mailinator.com');
  expect(res.status).toBe(400);
  expect(res.body).toMatchObject({ success: false, field: 'email', code: 'EMAIL_DISPOSABLE' });
});

test('a malformed address → 400 on the email field, code EMAIL_FORMAT', async () => {
  const res = await register('not-an-email');
  expect(res.status).toBe(400);
  expect(res.body).toMatchObject({ field: 'email', code: 'EMAIL_FORMAT' });
});
