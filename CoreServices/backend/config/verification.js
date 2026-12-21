// Email verification settings and the code-hashing secret.

export const CODE_TTL_MS = 10 * 60 * 1000; // a code is valid for 10 minutes
export const MAX_CODE_ATTEMPTS = 5; // wrong tries before the code is void
export const RESEND_COOLDOWN_MS = 60 * 1000; // at most one code per minute
export const SENDS_PER_HOUR = 5; // and at most this many per hour (per user and purpose)
export const SEND_WINDOW_MS = 60 * 60 * 1000;

export const SECRET_VAR = 'VERIFICATION_CODE_SECRET';
const MIN_SECRET_LENGTH = 32;

// The secret, or an Error saying what is wrong. Never a fallback value; the secret itself is never logged.
export const verificationSecret = () => {
  const secret = process.env[SECRET_VAR];
  if (!secret || !secret.trim()) {
    throw new Error(`${SECRET_VAR} is not set. Add it to CoreServices/.env (see .env.example).`);
  }
  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`${SECRET_VAR} is too short (at least ${MIN_SECRET_LENGTH} characters).`);
  }
  return secret;
};

// Startup check (server.js): Core refuses to start without a usable secret.
export const assertVerificationSecret = () => {
  try {
    verificationSecret();
  } catch (err) {
    console.error(`[Startup] ${err.message} Email verification codes cannot be hashed without it. ` +
      'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"');
    process.exit(1);
  }
};
