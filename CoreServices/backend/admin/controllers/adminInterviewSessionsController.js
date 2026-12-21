import User from '../../models/User.js';
import { auditLog } from '../utils/auditLog.js';
import { normalizeEmail } from '../../utils/apiErrors.js';
import { handleServerError } from '../../utils/serverError.js';
import {
  interviewAdminDetail, interviewAdminEnd, interviewAdminList, interviewAdminOverview, interviewAdminResetLimit,
} from '../services/adminServiceClient.js';

// Module 10 batch 3: the admin Interviews page. All interview data comes from InterviewService's internal admin routes
// (X-Internal-Key); Core adds the user's name and email and writes the AdminLog entries (every session view, end and
// limit reset). InterviewService never returns the private plan, the interviewer's notes or expectedPoints.

const OBJECT_ID = /^[a-f0-9]{24}$/;
const ROLE_ID = /^(onet|esco|curated|manual):[A-Za-z0-9._-]{1,100}$/;
const STATUSES = ['in_progress', 'completed', 'abandoned', 'expired'];
const DATE = /^\d{4}-\d{2}-\d{2}$/;

const unavailable = (res) => res.status(503).json({ success: false, code: 'INTERVIEW_SERVICE_UNAVAILABLE',
  message: 'The interview service is unavailable right now.' });

/** InterviewService refused or could not be reached → the same status and code for the admin. */
const relay = (res, r) => (r.status === 0 || r.status >= 500 ? unavailable(res)
  : res.status(r.status).json({ success: false, code: r.code || 'INTERVIEW_ERROR', message: r.message || 'Request refused.' }));

// Defence in depth: InterviewService already leaves these out; Core removes them again at any depth.
export const PRIVATE_KEYS = new Set(['plan', 'expectedPoints', 'note', 'notes', 'avoidTexts', 'promptRef', 'promptRefs',
  'topicBudgetSec']);
export const stripPrivate = (value) => {
  if (Array.isArray(value)) return value.map(stripPrivate);
  if (value && typeof value === 'object') {
    return Object.fromEntries(Object.entries(value).filter(([k]) => !PRIVATE_KEYS.has(k)).map(([k, v]) => [k, stripPrivate(v)]));
  }
  return value;
};

const usersById = async (ids) => {
  const valid = [...new Set(ids.filter((id) => OBJECT_ID.test(String(id || ''))))];
  const users = valid.length ? await User.find({ _id: { $in: valid } }, { name: 1, email: 1 }).lean() : [];
  return new Map(users.map((u) => [String(u._id), { name: u.name, email: u.email }]));
};
const withUser = (item, users) => ({ ...item, user: users.get(item.userId) || null });

// @route GET /api/admin/interviews/overview
export const interviewOverview = async (req, res) => {
  const r = await interviewAdminOverview();
  return res.json({ success: true, data: r.ok ? { available: true, ...r.data } : { available: false } });
};

// @route GET /api/admin/interviews?user=<email or id>&career=<roleId>&status=&from=YYYY-MM-DD&to=YYYY-MM-DD&page=&limit=
export const listInterviewSessions = async (req, res) => {
  try {
    const { user, career, status, from, to } = req.query;
    const page = Math.max(1, Number.parseInt(req.query.page, 10) || 1);
    const limit = Math.min(100, Math.max(1, Number.parseInt(req.query.limit, 10) || 20));
    const bad = (message) => res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message });
    if (career && !ROLE_ID.test(String(career))) return bad('Invalid career.');
    if (status && !STATUSES.includes(status)) return bad(`status must be one of: ${STATUSES.join(', ')}`);
    if ((from && !DATE.test(String(from))) || (to && !DATE.test(String(to)))) return bad('Dates must be YYYY-MM-DD.');
    let userId;
    if (user) {
      const text = String(user).trim();
      if (OBJECT_ID.test(text)) userId = text;
      else {
        const found = await User.findOne({ email: normalizeEmail(text) }, { _id: 1 }).lean();
        if (!found) return res.json({ success: true, data: { items: [], total: 0, page, limit, pages: 1, careers: [], userNotFound: true } });
        userId = String(found._id);
      }
    }
    const params = Object.fromEntries(Object.entries({ userId, roleId: career, status, from, to, page, limit })
      .filter(([, v]) => v !== undefined && v !== ''));
    const r = await interviewAdminList(params);
    if (!r.ok) return relay(res, r);
    const users = await usersById(r.data.items.map((i) => i.userId));
    return res.json({ success: true, data: { ...r.data, items: r.data.items.map((i) => withUser(stripPrivate(i), users)) } });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to list interviews' });
  }
};

// @route GET /api/admin/interviews/:id — read-only; AdminLog "viewed interview session"
export const getInterviewSession = async (req, res) => {
  try {
    if (!OBJECT_ID.test(req.params.id)) return res.status(404).json({ success: false, code: 'INTERVIEW_NOT_FOUND', message: 'Interview not found.' });
    const r = await interviewAdminDetail(req.params.id);
    if (!r.ok) return relay(res, r);
    await auditLog(req.user.userId, 'VIEW_INTERVIEW_SESSION', 'InterviewSession', req.params.id,
      { description: 'viewed interview session', userId: r.data.userId }, req);
    const users = await usersById([r.data.userId]);
    return res.json({ success: true, data: withUser(stripPrivate(r.data), users) });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to load the interview' });
  }
};

// @route POST /api/admin/interviews/:id/end — a stuck in-progress interview → abandoned (no score)
export const endInterviewSession = async (req, res) => {
  try {
    if (!OBJECT_ID.test(req.params.id)) return res.status(404).json({ success: false, code: 'INTERVIEW_NOT_FOUND', message: 'Interview not found.' });
    const r = await interviewAdminEnd(req.params.id);
    if (!r.ok) {
      await auditLog(req.user.userId, 'END_INTERVIEW_SESSION', 'InterviewSession', req.params.id, { code: r.code || 'UNAVAILABLE' }, req, 'failure');
      return relay(res, r);
    }
    await auditLog(req.user.userId, 'END_INTERVIEW_SESSION', 'InterviewSession', req.params.id,
      { description: 'ended a stuck interview (marked abandoned, no score)', userId: r.data.userId }, req);
    const users = await usersById([r.data.userId]);
    return res.json({ success: true, data: withUser(stripPrivate(r.data), users) });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to end the interview' });
  }
};

// @route POST /api/admin/users/:id/interview-limit/reset — today's interview limit and interview AI quota
export const resetInterviewLimit = async (req, res) => {
  try {
    if (!OBJECT_ID.test(req.params.id)) return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Invalid user id.' });
    const user = await User.findById(req.params.id, { name: 1, email: 1 }).lean();
    if (!user) return res.status(404).json({ success: false, code: 'USER_NOT_FOUND', message: 'User not found.' });
    const r = await interviewAdminResetLimit(req.params.id);
    if (!r.ok) {
      await auditLog(req.user.userId, 'RESET_INTERVIEW_LIMIT', 'User', req.params.id, { code: r.code || 'UNAVAILABLE' }, req, 'failure');
      return relay(res, r);
    }
    await auditLog(req.user.userId, 'RESET_INTERVIEW_LIMIT', 'User', req.params.id,
      { description: "reset today's interview limit and interview AI quota", interviewsCountedBefore: r.data.interviewsCountedBefore,
        aiCallsUsedBefore: r.data.aiCallsUsedBefore }, req);
    return res.json({ success: true, data: { ...r.data, user: { name: user.name, email: user.email } } });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: "Failed to reset the user's interview limit" });
  }
};
