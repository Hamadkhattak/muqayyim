import express from 'express';
import requireInternalKey from '../middleware/internalAuth.js';
import { setUserCvStatus, getUserAuthState } from '../controllers/internalController.js';
import { ingestLogs, receiveAlert } from '../controllers/internalLogController.js';
import { getInterviewRoles } from '../controllers/interviewRolesController.js';
import { getInternalSettings } from '../admin/controllers/adminSettingsController.js';

// Service-to-service routes. Mounted at /internal (not /api) and never
// proxied by the API Gateway.
const router = express.Router();
router.use(requireInternalKey);

router.put('/users/:userId/cv-status', setUserCvStatus);
router.get('/users/:userId/auth-state', getUserAuthState);
router.get('/users/:userId/interview-roles', getInterviewRoles); // Module 8: selected careers still in the matches
router.post('/logs', ingestLogs);
router.post('/alerts', receiveAlert);
router.get('/settings', getInternalSettings); // Module 10 batch 2: admin settings for AIServices / InterviewService

export default router;
