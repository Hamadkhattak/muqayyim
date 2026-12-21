// Email verification helpers shared by the verify page, register / login and the profile email change.
// Framework-free so they can be tested with `node --test`.

export const CODE_LENGTH = 6;
export const RESEND_COOLDOWN_SECONDS = 60;
export const SENDS_PER_HOUR = 5;

// Keeps digits only (so a pasted "123 456" or "Code: 123456" works), at most 6.
export const sanitizeCode = (value) => String(value ?? '').replace(/\D/g, '').slice(0, CODE_LENGTH);

export const isCompleteCode = (code) => sanitizeCode(code).length === CODE_LENGTH;

export const verifyPath = (email) => `/verify-email${email ? `?email=${encodeURIComponent(email)}` : ''}`;

export const homeFor = (user) => (user?.role === 'Admin' ? '/admin/dashboard' : '/dashboard');

// Sign-up / profile email checks from the server (format, disposable domain, MX) → a clear field message.
const EMAIL_CHECK_MESSAGES = {
  EMAIL_DOMAIN: "This email domain can't receive mail. Check the part after the @ for typos.",
  EMAIL_DISPOSABLE: "Disposable or temporary email addresses can't be used. Please use your real email.",
  EMAIL_FORMAT: 'Enter a valid email address, e.g. name@example.com.',
  EMAIL_REJECTED: "The mail server for this address doesn't accept it. Check the address.",
  EMAIL_REQUIRED: 'Email is required.',
};

export const emailCheckMessage = (body) => {
  if (!body) return null;
  if (EMAIL_CHECK_MESSAGES[body.code]) return EMAIL_CHECK_MESSAGES[body.code];
  if (body.field === 'email') return body.message || 'Check this email address.';
  return null;
};

// Message for a failed code check. The server gives one answer for a wrong, expired or used-up code
// (it does not say which, or how many tries are left), so the message covers all three.
export const verifyErrorMessage = (status, body) => {
  if (status === 400 && body?.code === 'VALIDATION_ERROR') return 'Enter the 6-digit code from the email.';
  if (status === 400 && body?.code === 'INVALID_CODE') {
    return 'That code is wrong or has expired. A code works for 10 minutes and stops after 5 wrong tries, so request a new one if needed.';
  }
  if (status === 409) return body?.message || 'This email is already used by another account.';
  if (status === 429) return body?.message || 'Too many attempts. Please wait a little and try again.';
  return body?.message || 'Something went wrong. Please try again.';
};
