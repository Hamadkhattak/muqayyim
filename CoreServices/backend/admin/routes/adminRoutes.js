import express from 'express';
import * as taxonomy from '../controllers/adminTaxonomyController.js';
import { adminAuthMiddleware } from '../middleware/adminMiddleware.js';

import { createAdminUser } from '../controllers/adminAuthController.js';
import { getDashboardMetrics, getDashboardSummary } from '../controllers/adminDashboardController.js';
import { listUsers, getUserById, updateUser, toggleUserStatus, updateUserRole, deleteUser, unlockUser,
  resendVerification, verifyUserEmail,
  listPendingDeletions, retryPendingDeletions } from '../controllers/adminUserController.js';
import { getSystemHealth, getSystemStatus, getAdminLogs } from '../controllers/adminSystemController.js';
import { getAiUsage } from '../controllers/adminAiUsageController.js';
import {
  listErrorLogs, getErrorLog, acknowledgeErrorLog, listSecurityEvents, getLogSummary,
} from '../controllers/adminLogController.js';
import { getAllConfigs, createConfig, updateConfig, deleteConfig } from '../controllers/adminConfigController.js';
import { getSettings, updateSettings, revertSettings, resetSettings } from '../controllers/adminSettingsController.js';
import {
  listProfessions, createProfession, updateProfession, deleteProfession,
  listSkills, createSkill, updateSkill, deleteSkill,
} from '../controllers/adminProfessionController.js';
import { interviewOverview, listInterviewSessions, getInterviewSession, endInterviewSession, resetInterviewLimit }
  from '../controllers/adminInterviewSessionsController.js';

const router = express.Router();

// ─── Admin Account Management ─────────────────────────────────────────────────
// Existing admins can promote users or create new admin accounts.
// First admin must be created via the seed utility (adminSeed.js).
router.post('/auth/create-admin', adminAuthMiddleware, createAdminUser);

// ─── Dashboard ────────────────────────────────────────────────────────────────
router.get('/dashboard/metrics', adminAuthMiddleware, getDashboardMetrics);
router.get('/dashboard/summary', adminAuthMiddleware, getDashboardSummary);

// ─── User Management ──────────────────────────────────────────────────────────
router.get('/users', adminAuthMiddleware, listUsers);
// Account deletion follow-up (declared before '/users/:id')
router.get('/users/deletions/pending', adminAuthMiddleware, listPendingDeletions);
router.post('/users/deletions/retry', adminAuthMiddleware, retryPendingDeletions);
router.get('/users/:id', adminAuthMiddleware, getUserById);
router.put('/users/:id', adminAuthMiddleware, updateUser);
router.patch('/users/:id/status', adminAuthMiddleware, toggleUserStatus);
router.post('/users/:id/unlock', adminAuthMiddleware, unlockUser);
router.post('/users/:id/verification/resend', adminAuthMiddleware, resendVerification);
router.post('/users/:id/verify', adminAuthMiddleware, verifyUserEmail);
router.patch('/users/:id/role', adminAuthMiddleware, updateUserRole);
router.delete('/users/:id', adminAuthMiddleware, deleteUser);

// ─── System Health & Monitoring ───────────────────────────────────────────────
router.get('/system/health', adminAuthMiddleware, getSystemHealth);
// Module 10: AI usage per key profile (read-only; never a key)
router.get('/ai-usage', adminAuthMiddleware, getAiUsage);
router.get('/system/status', adminAuthMiddleware, getSystemStatus);
router.get('/system/logs', adminAuthMiddleware, getAdminLogs);

// ─── Error logs & security events (all services) ──────────────────────────────
router.get('/logs/errors', adminAuthMiddleware, listErrorLogs);
router.get('/logs/errors/:service/:id', adminAuthMiddleware, getErrorLog);
router.patch('/logs/errors/:service/:id/acknowledge', adminAuthMiddleware, acknowledgeErrorLog);
router.get('/logs/security', adminAuthMiddleware, listSecurityEvents);
router.get('/logs/summary', adminAuthMiddleware, getLogSummary);

// ─── System Configuration ─────────────────────────────────────────────────────
router.get('/config', adminAuthMiddleware, getAllConfigs);
router.post('/config', adminAuthMiddleware, createConfig);
router.put('/config/:key', adminAuthMiddleware, updateConfig);
router.delete('/config/:key', adminAuthMiddleware, deleteConfig);
// Module 10 batch 2: the Configuration page (only the listed settings; validated, versioned, AdminLog)
router.get('/settings', adminAuthMiddleware, getSettings);
router.put('/settings', adminAuthMiddleware, updateSettings);
router.post('/settings/revert', adminAuthMiddleware, revertSettings);
router.post('/settings/reset', adminAuthMiddleware, resetSettings);

// ─── Profession Database & Skill Taxonomy ────────────────────────────────────
// ─── Taxonomy admin (Module 10 FE-4 / FR12.5): pass-through to AIServices ────
// adminAuthMiddleware runs first on every route, so a non-admin is refused before
// an upload body is read or anything reaches AIServices.
router.get('/taxonomy/sources', adminAuthMiddleware, taxonomy.getSources);
router.get('/taxonomy/lock', adminAuthMiddleware, taxonomy.getLock);
router.get('/taxonomy/jobs', adminAuthMiddleware, taxonomy.listJobs);
router.post('/taxonomy/jobs', adminAuthMiddleware, taxonomy.uploadTaxonomy);
router.get('/taxonomy/jobs/:id', adminAuthMiddleware, taxonomy.getJob);
router.get('/taxonomy/jobs/:id/diff', adminAuthMiddleware, taxonomy.getJobDiff);
router.post('/taxonomy/jobs/:id/preview', adminAuthMiddleware, taxonomy.previewJob);
router.post('/taxonomy/jobs/:id/publish', adminAuthMiddleware, taxonomy.publishJob);
router.post('/taxonomy/jobs/:id/cancel', adminAuthMiddleware, taxonomy.cancelJob);
router.get('/taxonomy/snapshots', adminAuthMiddleware, taxonomy.listSnapshots);
router.get('/taxonomy/snapshots/:id', adminAuthMiddleware, taxonomy.getSnapshot);
router.post('/taxonomy/snapshots/:id/restore', adminAuthMiddleware, taxonomy.restoreSnapshot);
router.get('/taxonomy/restores', adminAuthMiddleware, taxonomy.listRestores);
router.get('/taxonomy/restores/:id', adminAuthMiddleware, taxonomy.getRestore);
router.get('/taxonomy/professions', adminAuthMiddleware, taxonomy.listProfessions);
router.get('/taxonomy/professions/:id', adminAuthMiddleware, taxonomy.getProfession);
router.patch('/taxonomy/professions/:id', adminAuthMiddleware, taxonomy.editProfession);
router.post('/taxonomy/professions/:id/reset', adminAuthMiddleware, taxonomy.resetProfession);
router.get('/taxonomy/skills', adminAuthMiddleware, taxonomy.listSkills);
router.post('/taxonomy/skills/validate', adminAuthMiddleware, taxonomy.validateSkill);
router.post('/taxonomy/skills', adminAuthMiddleware, taxonomy.createSkill);
router.get('/taxonomy/skills/:name', adminAuthMiddleware, taxonomy.getSkill);
router.put('/taxonomy/skills/:name', adminAuthMiddleware, taxonomy.updateSkill);

router.get('/professions', adminAuthMiddleware, listProfessions);
router.post('/professions', adminAuthMiddleware, createProfession);
router.put('/professions/:id', adminAuthMiddleware, updateProfession);
router.delete('/professions/:id', adminAuthMiddleware, deleteProfession);

router.get('/skills', adminAuthMiddleware, listSkills);
router.post('/skills', adminAuthMiddleware, createSkill);
router.put('/skills/:id', adminAuthMiddleware, updateSkill);
router.delete('/skills/:id', adminAuthMiddleware, deleteSkill);

// ─── Mock interviews (Module 10 batch 3; data from InterviewService) ──────────
// The old interview-domain / question-bank routes were removed: interview domains are the user's selected careers
// and questions are AI-generated (FR12.6). Their MongoDB collections, if any, were left as they are (not dropped).
router.get('/interviews/overview', adminAuthMiddleware, interviewOverview);
router.get('/interviews', adminAuthMiddleware, listInterviewSessions);
router.get('/interviews/:id', adminAuthMiddleware, getInterviewSession);
router.post('/interviews/:id/end', adminAuthMiddleware, endInterviewSession);
router.post('/users/:id/interview-limit/reset', adminAuthMiddleware, resetInterviewLimit);

export default router;
