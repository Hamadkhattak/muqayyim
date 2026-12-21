import express from 'express';
import { getReadiness } from '../controllers/readinessController.js';
import authMiddleware from '../middleware/auth.js';

// Module 9 — Career Readiness Dashboard (the signed-in user's own data only)
const router = express.Router();
router.use(authMiddleware);

router.get('/', getReadiness);

export default router;
