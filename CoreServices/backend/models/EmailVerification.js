import mongoose from 'mongoose';

// One record per (user, purpose): the current 6-digit code (HMAC only, never the code), its expiry and
// wrong-attempt count, plus the resend cooldown and hourly send cap. Purged by a TTL index once both the
// code and the hourly window are over.
const emailVerificationSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
    purpose: { type: String, enum: ['signup', 'email_change'], required: true },
    email: { type: String, default: null }, // the address the current code was sent to
    codeHash: { type: String, default: null },
    expiresAt: { type: Date, default: null },
    attempts: { type: Number, default: 0 },
    voided: { type: Boolean, default: true }, // true until a code is issued; again after use or 5 wrong tries
    lastSentAt: { type: Date, default: null },
    windowStart: { type: Date, default: null },
    sendsInWindow: { type: Number, default: 0 },
    purgeAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'email_verifications' },
);

emailVerificationSchema.index({ userId: 1, purpose: 1 }, { unique: true });
emailVerificationSchema.index({ purgeAt: 1 }, { expireAfterSeconds: 0 });

const EmailVerification = mongoose.model('EmailVerification', emailVerificationSchema);
export default EmailVerification;
