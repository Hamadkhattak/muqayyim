import User from '../../models/User.js';
import Profile from '../../models/Profile.js';
import { auditLog } from '../utils/auditLog.js';
import { markAdminEmailsStale } from '../../services/alertService.js';
import { normalizeEmail, isDuplicateKeyError, emailInUse } from '../../utils/apiErrors.js';
import { handleServerError } from '../../utils/serverError.js';
import { validateEmail } from '../../utils/emailValidator.js';
import { PURPOSES, issueCode, voidCodes } from '../../services/emailVerification.js';
import PendingUserDeletion from '../../models/PendingUserDeletion.js';
import { deleteUserEverywhere, maskEmail, retryPendingUserDeletions } from '../../services/userDeletion.js';

const SAFE_FIELDS = '-password -resetToken -resetTokenExpiry';

// True when `user` is the only active admin left (so it must not be removed,
// deactivated or demoted). Defense in depth: through the API the acting admin
// is itself an active admin and cannot target itself, so this guards future
// endpoints/scripts against leaving the system with no active admin.
export const isLastActiveAdmin = async (user) => {
  if (user.role !== 'Admin' || user.isActive === false) return false;
  const others = await User.countDocuments({ _id: { $ne: user._id }, role: 'Admin', isActive: { $ne: false } });
  return others === 0;
};

// Adds the temporary-lock state (separate from admin deactivation) to a user.
const withLockState = (user) => {
  const obj = user.toObject();
  return { ...obj, isLocked: user.isLocked(), lockUntil: user.isLocked() ? user.lockUntil : null };
};

// @route   GET /api/admin/users
// @desc    Paginated, filterable user list
// @access  Admin
export const listUsers = async (req, res) => {
  try {
    const {
      page = 1,
      limit = 20,
      role,
      status,
      verified,
      search,
      sortBy = 'createdAt',
      sortOrder = 'desc',
    } = req.query;

    const filter = {};
    if (role) filter.role = role;
    if (status === 'active') filter.isActive = { $ne: false };
    if (status === 'inactive') filter.isActive = false;
    // Accounts without the field (before the migration) count as verified.
    if (verified === 'false') filter.emailVerified = false;
    if (verified === 'true') filter.emailVerified = { $ne: false };
    if (search) {
      filter.$or = [
        { name: { $regex: search, $options: 'i' } },
        { email: { $regex: search, $options: 'i' } },
      ];
    }

    const skip = (parseInt(page) - 1) * parseInt(limit);
    const sort = { [sortBy]: sortOrder === 'asc' ? 1 : -1 };

    const [users, total] = await Promise.all([
      User.find(filter)
        .sort(sort)
        .skip(skip)
        .limit(parseInt(limit))
        .select(SAFE_FIELDS),
      User.countDocuments(filter),
    ]);

    return res.json({
      success: true,
      data: users.map(withLockState),
      pagination: {
        total,
        page: parseInt(page),
        limit: parseInt(limit),
        pages: Math.ceil(total / parseInt(limit)),
      },
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to fetch users' });
  }
};

// @route   GET /api/admin/users/:id
// @desc    Get a single user + their profile
// @access  Admin
export const getUserById = async (req, res) => {
  try {
    const user = await User.findById(req.params.id).select(SAFE_FIELDS);
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    const profile = await Profile.findOne({ userId: user._id });

    return res.json({ success: true, data: { user: withLockState(user), profile: profile || null } });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to fetch user' });
  }
};

// @route   PUT /api/admin/users/:id
// @desc    Update basic user info (name, email)
// @access  Admin
export const updateUser = async (req, res) => {
  try {
    const { name } = req.body;
    const email = req.body.email !== undefined ? normalizeEmail(req.body.email) : undefined;

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const changingEmail = Boolean(email && email !== user.email);
    if (changingEmail) {
      // An admin changing their own email here would lock themselves out until they verify it.
      if (String(user._id) === String(req.user.userId)) {
        return res.status(400).json({
          success: false,
          code: 'SELF_EMAIL_CHANGE',
          message: 'Change your own email from your profile, where the new address is confirmed with a code.',
        });
      }
      const emailCheck = await validateEmail(email);
      if (!emailCheck.valid) {
        return res.status(400).json({ success: false, field: 'email', code: emailCheck.code || 'EMAIL_INVALID', message: emailCheck.reason });
      }
      const taken = await User.exists({ email, _id: { $ne: user._id } });
      if (taken) return emailInUse(res);
    }

    if (name) user.name = name;
    if (changingEmail) {
      // The new address has to be verified by the user: unverified until they enter the code.
      user.email = email;
      user.pendingEmail = undefined;
      user.emailVerified = false;
      user.emailVerifiedAt = undefined;
      user.verifiedVia = undefined;
    }

    await user.save();
    let codeSent;
    if (changingEmail) {
      await voidCodes(user._id);
      codeSent = (await issueCode(user._id, PURPOSES.SIGNUP, user.email)).sent;
    }
    await auditLog(req.user.userId, 'UPDATE_USER', 'User', user._id,
      { name, email, ...(changingEmail ? { emailVerificationReset: true, codeSent } : {}) }, req);
    markAdminEmailsStale();

    return res.json({
      success: true,
      message: changingEmail ? 'User updated. The new email must be verified with the code sent to it.' : 'User updated',
      data: {
        id: user._id, name: user.name, email: user.email, role: user.role,
        emailVerified: user.emailVerified !== false, ...(changingEmail ? { codeSent } : {}),
      },
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) return emailInUse(res);
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to update user' });
  }
};

// @route   POST /api/admin/users/:id/unlock
// @desc    Clear a temporary login lockout (failed-attempt counter + lock)
// @access  Admin
export const unlockUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    const wasLocked = user.isLocked();
    const previousAttempts = user.failedLoginAttempts || 0;

    await User.updateOne({ _id: user._id }, { $set: { failedLoginAttempts: 0, lockUntil: null } });
    await auditLog(req.user.userId, 'UNLOCK_USER', 'User', user._id, { wasLocked, previousAttempts }, req);

    return res.json({
      success: true,
      message: wasLocked ? 'User unlocked' : 'User was not locked; failed attempts cleared',
      data: { userId: user._id, isLocked: false, lockUntil: null },
    });
  } catch (error) {
    if (error.name === 'CastError') {
      return res.status(404).json({ success: false, message: 'User not found' });
    }
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to unlock user' });
  }
};

// @route   POST /api/admin/users/:id/verification/resend
// @desc    Send an unverified user a new signup code (same cooldown and hourly cap as the user's own resend)
// @access  Admin
export const resendVerification = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    if (user.emailVerified !== false) {
      return res.status(400).json({ success: false, code: 'ALREADY_VERIFIED', message: 'This email is already verified' });
    }

    const result = await issueCode(user._id, PURPOSES.SIGNUP, user.email);
    await auditLog(req.user.userId, 'RESEND_VERIFICATION', 'User', user._id,
      { sent: result.sent, ...(result.reason ? { reason: result.reason } : {}) }, req, result.sent ? 'success' : 'failure');

    if (!result.sent && result.retryAfterSeconds) {
      return res.status(429).json({
        success: false,
        code: 'RESEND_TOO_SOON',
        message: `A code was sent recently. Try again in ${result.retryAfterSeconds} s.`,
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
    if (!result.sent) return res.status(502).json({ success: false, code: 'EMAIL_SEND_FAILED', message: 'The code could not be sent' });
    return res.json({ success: true, message: 'Verification code sent', data: { userId: user._id } });
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ success: false, message: 'User not found' });
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to resend the verification code' });
  }
};

// @route   POST /api/admin/users/:id/verify
// @desc    Mark a user's email as verified by hand (verifiedVia 'admin'); open codes are voided
// @access  Admin
export const verifyUserEmail = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    if (user.emailVerified !== false) {
      return res.status(400).json({ success: false, code: 'ALREADY_VERIFIED', message: 'This email is already verified' });
    }

    await User.updateOne(
      { _id: user._id },
      { $set: { emailVerified: true, emailVerifiedAt: new Date(), verifiedVia: 'admin' } },
    );
    await voidCodes(user._id, PURPOSES.SIGNUP);
    await auditLog(req.user.userId, 'MANUAL_VERIFY', 'User', user._id, {}, req);

    return res.json({ success: true, message: 'Email marked as verified', data: { userId: user._id, emailVerified: true, verifiedVia: 'admin' } });
  } catch (error) {
    if (error.name === 'CastError') return res.status(404).json({ success: false, message: 'User not found' });
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to verify the email' });
  }
};

// @route   PATCH /api/admin/users/:id/status
// @desc    Activate or deactivate a user account
// @access  Admin
export const toggleUserStatus = async (req, res) => {
  try {
    const { isActive } = req.body;

    if (typeof isActive !== 'boolean') {
      return res.status(400).json({ success: false, message: 'isActive must be a boolean' });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    if (user._id.toString() === req.user.userId && !isActive) {
      return res.status(400).json({ success: false, message: 'Cannot deactivate your own account' });
    }

    if (!isActive && (await isLastActiveAdmin(user))) {
      return res.status(400).json({ success: false, message: 'Cannot deactivate the last active admin' });
    }

    user.isActive = isActive;
    await user.save();

    const action = isActive ? 'ACTIVATE_USER' : 'DEACTIVATE_USER';
    await auditLog(req.user.userId, action, 'User', user._id, { isActive }, req);
    markAdminEmailsStale();

    return res.json({
      success: true,
      message: `User ${isActive ? 'activated' : 'deactivated'}`,
      data: { userId: user._id, isActive: user.isActive },
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to update user status' });
  }
};

// @route   PATCH /api/admin/users/:id/role
// @desc    Change a user's role
// @access  Admin
export const updateUserRole = async (req, res) => {
  try {
    const { role } = req.body;
    const allowedRoles = ['JobSeeker', 'Admin'];

    if (!role || !allowedRoles.includes(role)) {
      return res.status(400).json({
        success: false,
        message: `role must be one of: ${allowedRoles.join(', ')}`,
      });
    }

    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    if (user._id.toString() === req.user.userId) {
      return res.status(400).json({ success: false, message: 'Cannot change your own role' });
    }

    if (role !== 'Admin' && (await isLastActiveAdmin(user))) {
      return res.status(400).json({ success: false, message: 'Cannot demote the last active admin' });
    }

    const previousRole = user.role;
    user.role = role;
    await user.save();

    await auditLog(req.user.userId, 'CHANGE_USER_ROLE', 'User', user._id, { previousRole, newRole: role }, req);
    markAdminEmailsStale();

    return res.json({
      success: true,
      message: 'User role updated',
      data: { userId: user._id, role: user.role },
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to update user role' });
  }
};

// @route   DELETE /api/admin/users/:id
// @desc    Permanently delete a user and their profile
// @access  Admin
// GET /api/admin/users/deletions/pending → deleted users whose data in another service is still to be deleted.
export const listPendingDeletions = async (req, res) => {
  try {
    const items = await PendingUserDeletion.find({}).sort({ createdAt: 1 }).select('-_id userId parts attempts lastTriedAt').lean();
    return res.json({ success: true, data: { count: items.length, items } });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to list pending deletions' });
  }
};

// POST /api/admin/users/deletions/retry → retry every pending deletion now.
export const retryPendingDeletions = async (req, res) => {
  try {
    const result = await retryPendingUserDeletions(req);
    await auditLog(req.user.userId, 'RETRY_USER_DELETIONS', 'User', null, result, req);
    return res.json({ success: true, data: result });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to retry pending deletions' });
  }
};

export const deleteUser = async (req, res) => {
  try {
    const user = await User.findById(req.params.id);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });

    if (user._id.toString() === req.user.userId) {
      return res.status(400).json({ success: false, message: 'Cannot delete your own account' });
    }

    if (await isLastActiveAdmin(user)) {
      return res.status(400).json({ success: false, message: 'Cannot delete the last active admin' });
    }

    // Every service (services/userDeletion.js): Core data now, then AIServices and InterviewService (one attempt each;
    // a failed part is queued and reported, and can be retried from the Users page).
    const { remote } = await deleteUserEverywhere(user._id, req);
    // After the cascade (which redacts earlier entries about this user): the deletion itself, masked email only.
    await auditLog(req.user.userId, 'DELETE_USER', 'User', user._id, { email: maskEmail(user.email), remote }, req);

    const failed = Object.keys(remote).filter((part) => remote[part] !== 'done');
    return res.json({
      success: true,
      message: failed.length
        ? `User deleted. Some of their data could not be deleted yet (${failed.join(', ')}); use "Retry pending deletions".`
        : 'User deleted successfully',
      cleanup: { core: 'done', ...remote },
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to delete user' });
  }
};
