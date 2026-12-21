// Run with: npm test  (node --test)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { sanitizeCode, isCompleteCode, verifyPath, homeFor, emailCheckMessage, verifyErrorMessage } from './verification.js';

test('codes keep digits only, at most 6 (pasting "123 456" or "Code: 123456-7" works)', () => {
  assert.equal(sanitizeCode('123 456'), '123456');
  assert.equal(sanitizeCode('Code: 123456-7'), '123456');
  assert.equal(sanitizeCode('12a'), '12');
  assert.equal(isCompleteCode('12345'), false);
  assert.equal(isCompleteCode(' 123456 '), true);
});

test('verify page path and home page', () => {
  assert.equal(verifyPath('a+b@example.com'), '/verify-email?email=a%2Bb%40example.com');
  assert.equal(verifyPath(''), '/verify-email');
  assert.equal(homeFor({ role: 'Admin' }), '/admin/dashboard');
  assert.equal(homeFor({ role: 'JobSeeker' }), '/dashboard');
});

test('email check codes become clear field messages; other errors are left alone', () => {
  assert.match(emailCheckMessage({ field: 'email', code: 'EMAIL_DOMAIN' }), /can't receive mail/);
  assert.match(emailCheckMessage({ field: 'email', code: 'EMAIL_DISPOSABLE' }), /Disposable/);
  assert.equal(emailCheckMessage({ field: 'email', code: 'X', message: 'Server says no' }), 'Server says no');
  assert.equal(emailCheckMessage({ message: 'Passwords do not match', field: 'passwordConfirm' }), null);
});

test('code errors: one message for wrong / expired / too many tries; format; rate limit', () => {
  assert.match(verifyErrorMessage(400, { code: 'INVALID_CODE' }), /wrong or has expired.*5 wrong tries/);
  assert.equal(verifyErrorMessage(400, { code: 'VALIDATION_ERROR' }), 'Enter the 6-digit code from the email.');
  assert.match(verifyErrorMessage(429, {}), /Too many/);
});
