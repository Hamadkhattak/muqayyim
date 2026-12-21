import crypto from 'crypto';
import EmailVerification from '../models/EmailVerification.js';
import {
  CODE_TTL_MS, MAX_CODE_ATTEMPTS, RESEND_COOLDOWN_MS, SENDS_PER_HOUR, SEND_WINDOW_MS, verificationSecret,
} from '../config/verification.js';
import { sendVerificationCodeEmail } from '../utils/verificationEmail.js';

// 6-digit email codes. Only an HMAC-SHA256 (keyed with VERIFICATION_CODE_SECRET, bound to the user and
// purpose) is stored; codes are never logged. Limits per user and purpose: 10-minute expiry, 5 wrong tries
// then the code is void, one send per 60 s, at most SENDS_PER_HOUR sends per hour.

export const PURPOSES = Object.freeze({ SIGNUP: 'signup', EMAIL_CHANGE: 'email_change' });

const hashCode = (userId, purpose, code) =>
  crypto.createHmac('sha256', verificationSecret()).update(`${userId}:${purpose}:${code}`).digest('hex');

const sameHash = (a, b) => {
  const x = Buffer.from(String(a || ''), 'hex');
  const y = Buffer.from(String(b || ''), 'hex');
  return x.length > 0 && x.length === y.length && crypto.timingSafeEqual(x, y);
};

export const generateCode = () => String(crypto.randomInt(0, 1_000_000)).padStart(6, '0');

export const isCodeFormat = (code) => typeof code === 'string' && /^\d{6}$/.test(code.trim());

const secondsUntil = (ms) => Math.max(1, Math.ceil(ms / 1000));

// Issues a new code and emails it, unless the cooldown or the hourly cap says no.
// → { sent: true } | { sent: false, reason: 'cooldown' | 'hourly_cap' | 'send_failed', retryAfterSeconds? }
export const issueCode = async (userId, purpose, email) => {
  verificationSecret(); // fail before touching the database when the secret is missing
  const now = new Date();
  const cooldownEdge = new Date(now.getTime() - RESEND_COOLDOWN_MS);
  const windowEdge = new Date(now.getTime() - SEND_WINDOW_MS);

  try {
    await EmailVerification.updateOne(
      { userId, purpose },
      { $setOnInsert: { userId, purpose } },
      { upsert: true },
    );
  } catch (err) {
    if (err?.code !== 11000) throw err; // a parallel request created it
  }

  const code = generateCode();
  const expiresAt = new Date(now.getTime() + CODE_TTL_MS);
  const windowReset = { $lte: [{ $ifNull: ['$windowStart', null] }, windowEdge] };

  // One atomic claim: passes only outside the cooldown and under the hourly cap.
  const claimed = await EmailVerification.findOneAndUpdate(
    {
      userId,
      purpose,
      $and: [
        { $or: [{ lastSentAt: null }, { lastSentAt: { $lte: cooldownEdge } }] },
        { $or: [{ windowStart: null }, { windowStart: { $lte: windowEdge } }, { sendsInWindow: { $lt: SENDS_PER_HOUR } }] },
      ],
    },
    [
      {
        $set: {
          sendsInWindow: { $cond: [windowReset, 1, { $add: [{ $ifNull: ['$sendsInWindow', 0] }, 1] }] },
          windowStart: { $cond: [windowReset, now, '$windowStart'] },
        },
      },
      {
        $set: {
          email,
          codeHash: hashCode(userId, purpose, code),
          expiresAt,
          attempts: 0,
          voided: false,
          lastSentAt: now,
          purgeAt: { $max: [expiresAt, { $add: ['$windowStart', SEND_WINDOW_MS] }] },
        },
      },
    ],
    { new: true },
  );

  if (!claimed) {
    const doc = await EmailVerification.findOne({ userId, purpose }).lean();
    const cooldownLeft = doc?.lastSentAt ? doc.lastSentAt.getTime() + RESEND_COOLDOWN_MS - now.getTime() : 0;
    if (cooldownLeft > 0) return { sent: false, reason: 'cooldown', retryAfterSeconds: secondsUntil(cooldownLeft) };
    const windowLeft = doc?.windowStart ? doc.windowStart.getTime() + SEND_WINDOW_MS - now.getTime() : 0;
    return { sent: false, reason: 'hourly_cap', retryAfterSeconds: secondsUntil(windowLeft) };
  }

  const ok = await sendVerificationCodeEmail(email, code);
  return ok ? { sent: true } : { sent: false, reason: 'send_failed' };
};

// Checks a code. Every check counts as an attempt; the 5th wrong one voids the code, and a used code
// is void too. → { ok: true, email } | { ok: false, reason: 'no_code' | 'expired' | 'too_many_attempts' | 'wrong_code' }
export const checkCode = async (userId, purpose, code) => {
  verificationSecret();
  const now = new Date();
  const counted = await EmailVerification.findOneAndUpdate(
    { userId, purpose, voided: false, codeHash: { $ne: null }, attempts: { $lt: MAX_CODE_ATTEMPTS } },
    { $inc: { attempts: 1 } },
    { new: true },
  );
  if (!counted) {
    const doc = await EmailVerification.findOne({ userId, purpose }).lean();
    return { ok: false, reason: doc && !doc.voided && doc.attempts >= MAX_CODE_ATTEMPTS ? 'too_many_attempts' : 'no_code' };
  }
  if (counted.expiresAt && counted.expiresAt.getTime() <= now.getTime()) {
    return { ok: false, reason: 'expired' };
  }

  if (!sameHash(hashCode(userId, purpose, String(code).trim()), counted.codeHash)) {
    if (counted.attempts >= MAX_CODE_ATTEMPTS) {
      await EmailVerification.updateOne({ _id: counted._id, codeHash: counted.codeHash }, { $set: { voided: true, codeHash: null } });
      return { ok: false, reason: 'too_many_attempts' };
    }
    return { ok: false, reason: 'wrong_code' };
  }

  // Use the code once: only the request that voids it wins.
  const used = await EmailVerification.findOneAndUpdate(
    { _id: counted._id, codeHash: counted.codeHash, voided: false },
    { $set: { voided: true, codeHash: null } },
  );
  return used ? { ok: true, email: counted.email } : { ok: false, reason: 'no_code' };
};

// Voids any open code (manual verify, admin email edit, cancelled change).
export const voidCodes = (userId, purpose) =>
  EmailVerification.updateMany(purpose ? { userId, purpose } : { userId }, { $set: { voided: true, codeHash: null } });
