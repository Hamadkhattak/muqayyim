import jwt from 'jsonwebtoken';
import crypto from 'crypto';
import bcryptjs from 'bcryptjs';
import User from '../models/User.js';
import { sendPasswordResetEmail, sendPasswordChangedEmail } from '../utils/emailService.js';
import { validateEmail } from '../utils/emailValidator.js';
import { validatePassword, passwordErrorResponse } from '../utils/passwordPolicy.js';
import { checkName } from '../validation/rules.js';
import { sendValidationError } from '../validation/formatErrors.js';
import { MAX_LOGIN_ATTEMPTS, LOCK_DURATION_MS } from '../config/security.js';
import { logSecurityEvent } from '../utils/securityLog.js';
import { normalizeEmail, isDuplicateKeyError, emailInUse } from '../utils/apiErrors.js';
import { passwordChangedTimestamp } from '../utils/passwordChangedAt.js';
import { handleServerError } from '../utils/serverError.js';
import { PURPOSES, issueCode, checkCode, isCodeFormat, voidCodes } from '../services/emailVerification.js';
import { verificationSecret } from '../config/verification.js';

const INVALID_CREDENTIALS = 'Invalid email or password';

// Compared against when the email is unknown, so the response takes as long as
// a real password check and timing doesn't reveal whether the email exists.
const DUMMY_PASSWORD_HASH = bcryptjs.hashSync(crypto.randomBytes(16).toString('hex'), 10);

const minutesUntil = (date) => Math.max(1, Math.ceil((date.getTime() - Date.now()) / 60000));

const lockedResponse = (res, lockUntil) => {
  const retryAfterMinutes = minutesUntil(lockUntil);
  return res.status(423).json({
    success: false,
    message: `Account temporarily locked due to too many failed attempts. Try again in ${retryAfterMinutes} minute${retryAfterMinutes === 1 ? '' : 's'}.`,
    retryAfterMinutes,
  });
};

// Generate JWT token
const generateToken = (userId, role) => {
  return jwt.sign({ userId, id: userId, role }, process.env.JWT_SECRET, {
    expiresIn: process.env.JWT_EXPIRE || '7d',
  });
};

// Email checks (format, disposable domain, MX): an error on the email field with the check's code.
const emailRejected = (res, check) => res.status(400).json({
  success: false,
  field: 'email',
  code: check.code || 'EMAIL_INVALID',
  message: check.reason,
});

const publicUser = (user) => ({
  id: user._id,
  name: user.name,
  email: user.email,
  role: user.role,
  cvStatus: user.cvStatus,
});

// ── Email verification replies ────────────────────────────────────────────────
const INVALID_CODE = {
  success: false,
  code: 'INVALID_CODE',
  message: 'That code is not valid or has expired. Check it, or request a new code.',
};
// Same reply whether or not the email has an account waiting for verification.
const RESEND_REPLY = {
  success: true,
  message: 'If this email has an account waiting for verification, a new code has been sent.',
  cooldownSeconds: 60,
};

const sendStatus = (result) => ({
  codeSent: result.sent,
  ...(result.retryAfterSeconds ? { retryAfterSeconds: result.retryAfterSeconds } : {}),
});

const registeredReply = (res, user, result) => res.status(201).json({
  success: true,
  verificationRequired: true,
  message: result.sent
    ? 'We sent a 6-digit code to your email. Enter it to finish signing up.'
    : 'Your account is waiting for verification. Request a new code to finish signing up.',
  email: user.email,
  ...sendStatus(result),
  user: publicUser(user),
});

// An unverified account registering again: take the new name and password and send a fresh code
// (subject to the resend cooldown and hourly cap).
const reRegister = async (res, existing, name, password) => {
  existing.name = name;
  existing.password = password;
  await existing.save();
  const result = await issueCode(existing._id, PURPOSES.SIGNUP, existing.email);
  return registeredReply(res, existing, result);
};

// @route   POST /api/auth/register
// @desc    Register a new user
// @access  Public
export const register = async (req, res) => {
  try {
    const { name, password, passwordConfirm } = req.body;
    const email = normalizeEmail(req.body.email);

    // Validation
    if (!name || !email || !password || !passwordConfirm) {
      return res.status(400).json({
        success: false,
        message: 'Please provide all required fields',
      });
    }

    const nameCheck = checkName(name);
    if (nameCheck.error) return sendValidationError(res, [{ field: 'name', message: nameCheck.error }]);

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return res.status(400).json(passwordErrorResponse(passwordCheck.errors));
    }

    if (password !== passwordConfirm) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match',
        field: 'passwordConfirm',
      });
    }

    // Email validation: format → disposable domain → DNS MX record
    const emailCheck = await validateEmail(email);
    if (!emailCheck.valid) return emailRejected(res, emailCheck);

    verificationSecret(); // no secret → fail before any account is created or changed

    // Existing account: unverified → re-register; verified or legacy → duplicate.
    const existingUser = await User.findOne({ email });
    if (existingUser) {
      if (existingUser.emailVerified === false) return await reRegister(res, existingUser, nameCheck.value, password);
      return emailInUse(res);
    }

    // Create the account unverified; no token until the code is entered.
    let user;
    try {
      user = await User.create({ name: nameCheck.value, email, password, emailVerified: false });
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error;
      // A parallel registration created it first.
      const raced = await User.findOne({ email });
      if (raced?.emailVerified === false) return await reRegister(res, raced, nameCheck.value, password);
      return emailInUse(res);
    }

    const result = await issueCode(user._id, PURPOSES.SIGNUP, user.email);
    return registeredReply(res, user, result);
  } catch (error) {
    if (isDuplicateKeyError(error)) return emailInUse(res);
    return handleServerError(res, req, error, { module: 'auth', message: 'Registration failed' });
  }
};

// @route   POST /api/auth/verify-email
// @desc    Enter the 6-digit signup code; returns a token like login
// @access  Public
export const verifyEmail = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    const code = typeof req.body.code === 'string' ? req.body.code.trim() : '';
    if (!email || !isCodeFormat(code)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Enter your email and the 6-digit code.' });
    }

    const user = await User.findOne({ email, emailVerified: false });
    if (!user) return res.status(400).json(INVALID_CODE);

    const result = await checkCode(user._id, PURPOSES.SIGNUP, code);
    if (!result.ok || result.email !== user.email) return res.status(400).json(INVALID_CODE);

    if (user.isActive === false) {
      return res.status(403).json({ success: false, message: 'Your account has been deactivated. Please contact support.' });
    }

    await User.updateOne(
      { _id: user._id },
      {
        $set: { emailVerified: true, emailVerifiedAt: new Date(), verifiedVia: 'code', lastLogin: new Date(), failedLoginAttempts: 0, lockUntil: null },
      },
    );
    logSecurityEvent('Email verified', { userId: String(user._id), ip: req.ip, requestId: req.requestId });

    return res.status(200).json({
      success: true,
      message: 'Email verified',
      token: generateToken(user._id, user.role),
      user: publicUser(user),
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Email verification failed' });
  }
};

// @route   POST /api/auth/resend-code
// @desc    Send a new signup code (60 s cooldown, hourly cap). Same reply either way.
// @access  Public
export const resendCode = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);
    if (!email) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Please provide an email' });
    }
    const user = await User.findOne({ email, emailVerified: false });
    if (user && user.isActive !== false) await issueCode(user._id, PURPOSES.SIGNUP, user.email);
    return res.status(200).json(RESEND_REPLY);
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to resend the code' });
  }
};

// @route   POST /api/auth/login
// @desc    Login user
// @access  Public
export const login = async (req, res) => {
  try {
    const { password } = req.body;
    const email = normalizeEmail(req.body.email);

    // Validation
    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide email and password',
      });
    }

    // Find user and select password
    const user = await User.findOne({ email }).select('+password');

    if (!user) {
      await bcryptjs.compare(String(password), DUMMY_PASSWORD_HASH);
      return res.status(401).json({ success: false, message: INVALID_CREDENTIALS });
    }

    // Locked: refuse without checking the password.
    if (user.isLocked()) {
      return lockedResponse(res, user.lockUntil);
    }

    // Compare passwords
    const isPasswordValid = await user.comparePassword(String(password));
    if (!isPasswordValid) {
      // One atomic update so parallel requests can't skip the counter:
      // an expired lock restarts the count at 1; reaching the limit sets the lock.
      const now = new Date();
      const lockUntil = new Date(now.getTime() + LOCK_DURATION_MS);
      const lockExpired = {
        $and: [{ $ne: [{ $ifNull: ['$lockUntil', null] }, null] }, { $lte: ['$lockUntil', now] }],
      };
      const updated = await User.findOneAndUpdate(
        { _id: user._id },
        [
          {
            $set: {
              failedLoginAttempts: {
                $cond: [lockExpired, 1, { $add: [{ $ifNull: ['$failedLoginAttempts', 0] }, 1] }],
              },
              lockUntil: { $cond: [lockExpired, null, { $ifNull: ['$lockUntil', null] }] },
            },
          },
          {
            $set: {
              lockUntil: {
                $cond: [
                  { $and: [{ $gte: ['$failedLoginAttempts', MAX_LOGIN_ATTEMPTS] }, { $eq: ['$lockUntil', null] }] },
                  lockUntil,
                  '$lockUntil',
                ],
              },
            },
          },
        ],
        { new: true },
      );

      if (updated?.isLocked()) {
        // Log only when this attempt set the lock (not a parallel one).
        if (updated.lockUntil.getTime() === lockUntil.getTime()) {
          logSecurityEvent('Account locked', {
            userId: String(user._id),
            ip: req.ip,
            requestId: req.requestId,
            failedLoginAttempts: updated.failedLoginAttempts,
            lockUntil: updated.lockUntil.toISOString(),
          });
        }
        return lockedResponse(res, updated.lockUntil);
      }
      return res.status(401).json({ success: false, message: INVALID_CREDENTIALS });
    }

    // Reject deactivated accounts
    if (user.isActive === false) {
      return res.status(403).json({
        success: false,
        message: 'Your account has been deactivated. Please contact support.',
      });
    }

    // Right password but the email is not verified yet: no token; the client opens the verify page.
    if (user.emailVerified === false) {
      return res.status(403).json({
        success: false,
        code: 'EMAIL_NOT_VERIFIED',
        message: 'Please verify your email first. Enter the code we sent you, or request a new one.',
        email: user.email,
      });
    }

    // Success: clear any failed-attempt state and record the login.
    await User.updateOne(
      { _id: user._id },
      { $set: { failedLoginAttempts: 0, lockUntil: null, lastLogin: new Date() } },
    );

    // Generate token
    const token = generateToken(user._id, user.role);

    return res.status(200).json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        cvStatus: user.cvStatus,
      },
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Login failed' });
  }
};

// @route   GET /api/auth/profile
// @desc    Get user profile
// @access  Private
export const getProfile = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    return res.status(200).json({
      success: true,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: user.role,
        // Owned by the server: pushed by AIServices via /internal routes.
        cvStatus: user.cvStatus,
        createdAt: user.createdAt,
        emailVerified: user.emailVerified !== false,
        pendingEmail: user.pendingEmail || null,
      },
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to fetch profile' });
  }
};

// @route   PUT /api/auth/profile
// @desc    Update user profile
// @access  Private
export const updateProfile = async (req, res) => {
  try {
    const { name } = req.body;
    const email = req.body.email !== undefined ? normalizeEmail(req.body.email) : undefined;

    // Find and update user
    let user = await User.findById(req.user.userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    // Check if new email is valid and not already in use
    if (email && email !== user.email) {
      const emailCheck = await validateEmail(email);
      if (!emailCheck.valid) return emailRejected(res, emailCheck);
      const existingUser = await User.findOne({ email, _id: { $ne: user._id } });
      if (existingUser) return emailInUse(res);
    }

    // Update fields
    if (name !== undefined) {
      const nameCheck = checkName(name);
      if (nameCheck.error) return sendValidationError(res, [{ field: 'name', message: nameCheck.error }]);
      user.name = nameCheck.value;
    }
    // A new email is not applied yet: it waits for the code sent to it; the current email stays.
    const changingEmail = Boolean(email && email !== user.email);
    if (changingEmail) user.pendingEmail = email;

    user = await user.save();
    const sent = changingEmail ? await issueCode(user._id, PURPOSES.EMAIL_CHANGE, email) : null;

    return res.status(200).json({
      success: true,
      message: changingEmail
        ? 'Profile updated. Enter the code we sent to your new email to finish changing it.'
        : 'Profile updated successfully',
      ...(changingEmail ? { emailChangePending: true, pendingEmail: email, ...sendStatus(sent) } : {}),
      user: publicUser(user),
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) return emailInUse(res);
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to update profile' });
  }
};

// @route   POST /api/auth/forgot-password
// @desc    Send password reset email
// @access  Public
export const forgotPassword = async (req, res) => {
  try {
    const email = normalizeEmail(req.body.email);

    if (!email) {
      return res.status(400).json({
        success: false,
        message: 'Please provide an email',
      });
    }

    // Find user
    const user = await User.findOne({ email });

    if (!user) {
      // Don't reveal if user exists for security
      return res.status(200).json({
        success: true,
        message: 'If email exists, password reset link will be sent',
      });
    }

    // Generate reset token
    const resetToken = crypto.randomBytes(32).toString('hex');
    user.resetToken = crypto.createHash('sha256').update(resetToken).digest('hex');
    user.resetTokenExpiry = Date.now() + 60 * 60 * 1000; // 1 hour

    await user.save();

    // Send email
    const emailSent = await sendPasswordResetEmail(user.email, resetToken);

    if (!emailSent) {
      return res.status(500).json({
        success: false,
        message: 'Failed to send reset email',
      });
    }

    return res.status(200).json({
      success: true,
      message: 'Password reset link sent to email',
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to process forgot password' });
  }
};

// @route   POST /api/auth/reset-password/:token
// @desc    Reset password with token
// @access  Public
export const resetPassword = async (req, res) => {
  try {
    const { token } = req.params;
    const { password, passwordConfirm } = req.body;

    if (!password || !passwordConfirm) {
      return res.status(400).json({
        success: false,
        message: 'Please provide new password',
      });
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return res.status(400).json(passwordErrorResponse(passwordCheck.errors));
    }

    if (password !== passwordConfirm) {
      return res.status(400).json({
        success: false,
        message: 'Passwords do not match',
        field: 'passwordConfirm',
      });
    }

    // Hash token to compare
    const hashedToken = crypto
      .createHash('sha256')
      .update(token)
      .digest('hex');

    // Find user with valid token
    const user = await User.findOne({
      resetToken: hashedToken,
      resetTokenExpiry: { $gt: Date.now() },
    });

    if (!user) {
      return res.status(400).json({
        success: false,
        message: 'Invalid or expired reset token',
      });
    }

    // Update password
    user.password = password;
    user.resetToken = undefined;
    user.resetTokenExpiry = undefined;
    // Revokes every existing session (tokens issued before this moment).
    user.passwordChangedAt = passwordChangedTimestamp();
    // A successful reset also clears any lockout.
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    // The link reached this inbox, so the email is proven.
    if (user.emailVerified !== true) {
      user.emailVerified = true;
      user.emailVerifiedAt = new Date();
      user.verifiedVia = 'reset';
    }

    await user.save();

    logSecurityEvent('Password reset', { userId: String(user._id), ip: req.ip, requestId: req.requestId });

    return res.status(200).json({
      success: true,
      message: 'Password reset successful',
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to reset password' });
  }
};

// @route   PUT /api/auth/password
// @desc    Change password for the logged-in user (returns a fresh token)
// @access  Private
export const changePassword = async (req, res) => {
  try {
    const { currentPassword, newPassword } = req.body;

    if (!currentPassword) {
      return res.status(400).json({
        success: false,
        field: 'currentPassword',
        message: 'Current password is required',
      });
    }

    const passwordCheck = validatePassword(newPassword);
    if (!passwordCheck.valid) {
      return res.status(400).json(passwordErrorResponse(passwordCheck.errors, 'newPassword'));
    }

    const user = await User.findById(req.user.userId).select('+password');
    if (!user) {
      return res.status(404).json({ success: false, message: 'User not found' });
    }

    // 400 (not 401): a wrong current password must not look like an expired session.
    if (!(await user.comparePassword(String(currentPassword)))) {
      return res.status(400).json({
        success: false,
        field: 'currentPassword',
        message: 'Current password is incorrect',
      });
    }

    if (await user.comparePassword(newPassword)) {
      return res.status(400).json({
        success: false,
        field: 'newPassword',
        message: 'New password must be different from your current password',
      });
    }

    user.password = newPassword; // hashed by the pre-save hook
    // Revokes older tokens; the fresh token issued below is newer and stays valid.
    user.passwordChangedAt = passwordChangedTimestamp();
    user.failedLoginAttempts = 0;
    user.lockUntil = null;
    await user.save();

    logSecurityEvent('Password changed', { userId: String(user._id), ip: req.ip, requestId: req.requestId });

    // Non-blocking notification; a mail failure never fails the request.
    sendPasswordChangedEmail(user.email, user.name)
      .then((sent) => {
        if (!sent) console.error(`Password-changed email not sent for user ${user._id}`);
      })
      .catch((err) => console.error(`Password-changed email error for user ${user._id}:`, err.message));

    // Fresh token so the current session stays signed in.
    const token = generateToken(user._id, user.role);

    return res.status(200).json({
      success: true,
      message: 'Password changed successfully',
      token,
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to change password' });
  }
};

// @route   POST /api/auth/email-change/verify
// @desc    Enter the code sent to the new email; the new email replaces the old one
// @access  Private
export const verifyEmailChange = async (req, res) => {
  try {
    const code = typeof req.body.code === 'string' ? req.body.code.trim() : '';
    if (!isCodeFormat(code)) {
      return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Enter the 6-digit code.' });
    }
    const user = await User.findById(req.user.userId);
    if (!user?.pendingEmail) {
      return res.status(400).json({ success: false, code: 'NO_PENDING_EMAIL', message: 'There is no email change waiting for a code.' });
    }

    const result = await checkCode(user._id, PURPOSES.EMAIL_CHANGE, code);
    if (!result.ok || result.email !== user.pendingEmail) return res.status(400).json(INVALID_CODE);

    // Checked again: the address may have been taken since the change was requested.
    const taken = await User.exists({ email: user.pendingEmail, _id: { $ne: user._id } });
    if (taken) {
      user.pendingEmail = undefined;
      await user.save();
      return emailInUse(res);
    }

    user.email = user.pendingEmail;
    user.pendingEmail = undefined;
    user.emailVerified = true;
    user.emailVerifiedAt = new Date();
    user.verifiedVia = 'code';
    await user.save();
    logSecurityEvent('Email changed', { userId: String(user._id), ip: req.ip, requestId: req.requestId });

    return res.status(200).json({ success: true, message: 'Email changed', user: publicUser(user) });
  } catch (error) {
    if (isDuplicateKeyError(error)) return emailInUse(res);
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to change email' });
  }
};

// @route   DELETE /api/auth/email-change
// @desc    Cancel a pending email change (the current email stays; open codes are voided)
// @access  Private
export const cancelEmailChange = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user) return res.status(404).json({ success: false, message: 'User not found' });
    const hadPending = Boolean(user.pendingEmail);
    if (hadPending) {
      user.pendingEmail = undefined;
      await user.save();
    }
    await voidCodes(user._id, PURPOSES.EMAIL_CHANGE);
    return res.status(200).json({ success: true, message: hadPending ? 'Email change cancelled' : 'No email change was pending', user: publicUser(user) });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to cancel the email change' });
  }
};

// @route   POST /api/auth/email-change/resend
// @desc    Send a new code to the pending email (60 s cooldown, hourly cap)
// @access  Private
export const resendEmailChange = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);
    if (!user?.pendingEmail) {
      return res.status(400).json({ success: false, code: 'NO_PENDING_EMAIL', message: 'There is no email change waiting for a code.' });
    }
    const result = await issueCode(user._id, PURPOSES.EMAIL_CHANGE, user.pendingEmail);
    if (!result.sent && result.retryAfterSeconds) {
      return res.status(429).json({
        success: false,
        code: 'RESEND_TOO_SOON',
        message: `Please wait ${result.retryAfterSeconds} s before asking for another code.`,
        retryAfterSeconds: result.retryAfterSeconds,
      });
    }
    if (!result.sent) return res.status(502).json({ success: false, code: 'EMAIL_SEND_FAILED', message: 'The code could not be sent. Try again later.' });
    return res.status(200).json({ success: true, message: 'A new code has been sent', pendingEmail: user.pendingEmail });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to resend the code' });
  }
};

// @route   GET /api/auth/cv-status
// @desc    Get CV status for authenticated user
// @access  Private
export const getCVStatus = async (req, res) => {
  try {
    const user = await User.findById(req.user.userId);

    if (!user) {
      return res.status(404).json({
        success: false,
        message: 'User not found',
      });
    }

    return res.status(200).json({
      success: true,
      cvStatus: user.cvStatus,
      userId: user._id,
    });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'auth', message: 'Failed to fetch CV status' });
  }
};
