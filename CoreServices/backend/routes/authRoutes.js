import express from 'express';
import {
  register,
  login,
  getProfile,
  updateProfile,
  forgotPassword,
  resetPassword,
  getCVStatus,
  changePassword,
  verifyEmail,
  resendCode,
  verifyEmailChange,
  resendEmailChange,
  cancelEmailChange,
} from '../controllers/authController.js';
import authMiddleware from '../middleware/auth.js';

const router = express.Router();

// Public routes
router.post('/register', register);
router.post('/login', login);
router.post('/forgot-password', forgotPassword);
router.post('/reset-password/:token', resetPassword);
router.post('/verify-email', verifyEmail);
router.post('/resend-code', resendCode);

// Protected routes
router.get('/profile', authMiddleware, getProfile);
router.put('/profile', authMiddleware, updateProfile);
router.put('/password', authMiddleware, changePassword);
router.post('/email-change/verify', authMiddleware, verifyEmailChange);
router.post('/email-change/resend', authMiddleware, resendEmailChange);
router.delete('/email-change', authMiddleware, cancelEmailChange);

// CV status is read-only here; it is written only by AIServices via /internal routes.
router.get('/cv-status', authMiddleware, getCVStatus);

export default router;
