import axios from 'axios';
import User from '../models/User.js';
import Profile from '../models/Profile.js';
import GeneratedCv from '../models/GeneratedCv.js';
import QuizAttempt from '../models/QuizAttempt.js';
import LearningPath from '../models/LearningPath.js';
import PendingLlmDeletion from '../models/PendingLlmDeletion.js';
import PendingUserDeletion from '../models/PendingUserDeletion.js';
import ErrorLog from '../models/ErrorLog.js';
import SecurityEvent from '../models/SecurityEvent.js';
import AdminLog from '../admin/models/AdminLog.js';
import { logError } from './errorLogger.js';

// Account deletion across all services (audit 2026-12-05 batch 1: C1, C2, H2).
//
// Core (core_db), awaited: the user, profile (incl. verified skills, target roles), generated CVs, quiz attempts,
//   learning paths, a pending LLM-cache deletion; error logs and security events keep the event but lose the user id;
//   admin audit entries about the user lose their personal details (who did what, and when, stays).
// AIServices (DELETE /internal/users/:id/data) and InterviewService (DELETE /internal/users/:id/interviews), awaited,
//   one attempt each, X-Internal-Key: everything user-linked there (see those services). A failed part is recorded in
//   pending_user_deletions and reported to the admin, who can retry; a warning is logged without personal data.

export const PARTS = ['ai', 'interview'];
const key = () => ({ 'X-Internal-Key': process.env.INTERNAL_API_KEY || '' });
const aiUrl = () => process.env.AI_SERVICE_URL || 'http://localhost:8000';
const interviewUrl = () => process.env.INTERVIEW_SERVICE_URL || 'http://127.0.0.1:8100';
const timeoutMs = () => Number(process.env.USER_DELETE_TIMEOUT_MS) || 15000;

const REMOTE = {
  ai: {
    call: (id) => axios.delete(`${aiUrl()}/internal/users/${encodeURIComponent(id)}/data`, { headers: key(), timeout: timeoutMs(),
      validateStatus: () => true }),
    errorType: 'AI_USER_DATA_DELETE_FAILED',
    message: (why) => `Could not delete the user's AI data: ${why}`,
  },
  interview: {
    call: (id) => axios.delete(`${interviewUrl()}/internal/users/${encodeURIComponent(id)}/interviews`, { headers: key(),
      timeout: timeoutMs(), validateStatus: () => true }),
    errorType: 'INTERVIEW_DELETE_FAILED',
    message: (why) => `Could not delete the user's mock interviews: ${why}`,
  },
};

/** One attempt per part → { ai: 'done' | 'failed', interview: … }; failures are queued for a retry. */
export const deleteRemoteData = async (userId, parts = PARTS, req) => {
  const id = String(userId);
  const results = {};
  await Promise.all(parts.map(async (part) => {
    let why = null;
    try {
      const res = await REMOTE[part].call(id);
      if (res.status !== 200) why = `HTTP ${res.status}`;
    } catch {
      why = 'unreachable';
    }
    results[part] = why ? 'failed' : 'done';
    if (why) {
      await logError({ level: 'warning', module: 'internal-client', errorType: REMOTE[part].errorType,
        message: REMOTE[part].message(why), req });
    }
  }));
  const failed = parts.filter((p) => results[p] === 'failed');
  const done = parts.filter((p) => results[p] === 'done');
  const pending = await PendingUserDeletion.findOne({ userId: id });
  const remaining = [...new Set([...(pending?.parts || []).filter((p) => !done.includes(p)), ...failed])];
  if (remaining.length) {
    await PendingUserDeletion.updateOne({ userId: id }, {
      $set: { parts: remaining, lastTriedAt: new Date(), lastError: failed.length ? failed.join(',') : '' },
      $inc: { attempts: 1 }, $setOnInsert: { createdAt: new Date() },
    }, { upsert: true });
  } else if (pending) {
    await PendingUserDeletion.deleteOne({ userId: id });
  }
  return results;
};

/** Core's own data of the user (core_db). → counts. */
export const deleteCoreData = async (userId) => {
  const id = String(userId);
  const [user, profile, cvs, attempts, paths, llm] = await Promise.all([
    User.deleteOne({ _id: id }),
    Profile.deleteMany({ userId: id }),
    GeneratedCv.deleteMany({ userId: id }),
    QuizAttempt.deleteMany({ userId: id }),
    LearningPath.deleteMany({ userId: id }),
    PendingLlmDeletion.deleteMany({ userId: id }), // the AIServices deletion below removes the LLM cache too
  ]);
  const [errors, security, audit] = await Promise.all([
    ErrorLog.updateMany({ userId: id }, { $unset: { userId: 1 } }),
    SecurityEvent.updateMany({ userId: id }, { $unset: { userId: 1 } }),
    AdminLog.updateMany({ resource: 'User', resourceId: id }, { $set: { details: { redacted: 'user deleted' } } }),
  ]);
  return {
    user: user.deletedCount, profile: profile.deletedCount, generatedCvs: cvs.deletedCount, quizAttempts: attempts.deletedCount,
    learningPaths: paths.deletedCount, pendingLlmDeletion: llm.deletedCount,
    errorLogsAnonymised: errors.modifiedCount, securityEventsAnonymised: security.modifiedCount, auditEntriesRedacted: audit.modifiedCount,
  };
};

/** Everything: Core first, then the other services. → { core: counts, remote: { ai, interview } } */
export const deleteUserEverywhere = async (userId, req) => {
  const core = await deleteCoreData(userId);
  const remote = await deleteRemoteData(userId, PARTS, req);
  return { core, remote };
};

/** Retry every pending remote deletion. → { retried, completed, stillPending } */
export const retryPendingUserDeletions = async (req) => {
  const pending = await PendingUserDeletion.find({}).lean();
  let completed = 0;
  for (const p of pending) {
    const results = await deleteRemoteData(p.userId, p.parts.length ? p.parts : PARTS, req);
    if (Object.values(results).every((r) => r === 'done')) completed += 1;
  }
  return { retried: pending.length, completed, stillPending: await PendingUserDeletion.countDocuments() };
};

/** "a***@example.com" — enough for an audit trail, not the address. */
export const maskEmail = (email) => {
  const [local, domain] = String(email || '').split('@');
  return domain ? `${local.slice(0, 1)}***@${domain}` : '***';
};
