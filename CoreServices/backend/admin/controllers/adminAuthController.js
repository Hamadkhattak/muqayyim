import User from '../../models/User.js';
import { auditLog } from '../utils/auditLog.js';
import { markAdminEmailsStale } from '../../services/alertService.js';
import { validatePassword, passwordErrorResponse } from '../../utils/passwordPolicy.js';
import { normalizeEmail, isDuplicateKeyError, emailInUse } from '../../utils/apiErrors.js';
import { handleServerError } from '../../utils/serverError.js';
import { validateEmail } from '../../utils/emailValidator.js';

// @route   POST /api/admin/auth/create-admin
// @desc    Promote an existing user to Admin OR create a new Admin account
// @access  Admin only
export const createAdminUser = async (req, res) => {
  try {
    const { name, password } = req.body;
    const email = normalizeEmail(req.body.email);

    if (!email) {
      return res.status(400).json({ success: false, message: 'Email is required' });
    }

    let user = await User.findOne({ email });

    if (user) {
      if (user.role === 'Admin') {
        return res.status(409).json({ success: false, message: 'User is already an Admin' });
      }

      user.role = 'Admin';
      await user.save();

      await auditLog(req.user.userId, 'PROMOTE_TO_ADMIN', 'User', user._id, { email }, req);
      markAdminEmailsStale();

      return res.json({
        success: true,
        message: `${email} promoted to Admin`,
        data: { id: user._id, email: user.email, role: user.role },
      });
    }

    // Create a brand-new Admin account
    if (!name || !password) {
      return res.status(400).json({
        success: false,
        message: 'name and password are required when creating a new Admin',
      });
    }

    const passwordCheck = validatePassword(password);
    if (!passwordCheck.valid) {
      return res.status(400).json(passwordErrorResponse(passwordCheck.errors));
    }

    // Same checks as sign-up: format, disposable domain, DNS MX record.
    const emailCheck = await validateEmail(email);
    if (!emailCheck.valid) {
      return res.status(400).json({ success: false, field: 'email', code: emailCheck.code || 'EMAIL_INVALID', message: emailCheck.reason });
    }

    // Created by an admin, who vouches for the address: verified, via 'admin'.
    user = await User.create({
      name,
      email,
      password,
      role: 'Admin',
      emailVerified: true,
      emailVerifiedAt: new Date(),
      verifiedVia: 'admin',
    });

    await auditLog(req.user.userId, 'CREATE_ADMIN', 'User', user._id, { email }, req);
    markAdminEmailsStale();

    return res.status(201).json({
      success: true,
      message: 'Admin user created',
      data: { id: user._id, name: user.name, email: user.email, role: user.role },
    });
  } catch (error) {
    if (isDuplicateKeyError(error)) return emailInUse(res);
    return handleServerError(res, req, error, { module: 'admin', message: 'Failed to create admin user' });
  }
};
