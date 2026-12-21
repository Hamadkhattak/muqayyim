import { effectiveSettings, resetDefaults, revertLatest, saveSettings, SettingsError, settingsView } from '../../services/adminSettings.js';
import { auditLog } from '../utils/auditLog.js';
import { handleServerError } from '../../utils/serverError.js';

// Module 10 batch 2: the Configuration page (admin only). Only the settings in services/adminSettings.js can be
// edited; the server validates type, range and the readiness weights sum. Every change stores a version (who, when,
// old → new) and writes an AdminLog entry. Changes apply to new calculations and new interviews only.

const version = (req) => (Number.isInteger(req.body?.expectedVersion) ? req.body.expectedVersion : undefined);

const fail = (res, req, err, message) => {
  if (err instanceof SettingsError) {
    return res.status(err.status).json({ success: false, code: err.code, message: err.message, errors: err.details || [] });
  }
  return handleServerError(res, req, err, { module: 'admin', message });
};

const done = async (req, res, action, v) => {
  await auditLog(req.user.userId, action, 'Settings', String(v.version),
    { version: v.version, ...(v.revertOf ? { revertOf: v.revertOf } : {}), changes: v.changes }, req);
  return res.json({ success: true, data: await settingsView() });
};

// @route GET /api/admin/settings
export const getSettings = async (req, res) => {
  try {
    return res.json({ success: true, data: await settingsView() });
  } catch (err) {
    return fail(res, req, err, 'Failed to load the settings');
  }
};

// @route PUT /api/admin/settings   body { changes: { key: value }, expectedVersion? }
export const updateSettings = async (req, res) => {
  try {
    return await done(req, res, 'UPDATE_SETTINGS', await saveSettings({ adminId: req.user.userId, changes: req.body?.changes,
      expectedVersion: version(req) }));
  } catch (err) {
    return fail(res, req, err, 'Failed to save the settings');
  }
};

// @route POST /api/admin/settings/revert   body { expectedVersion? } — undo the latest change
export const revertSettings = async (req, res) => {
  try {
    return await done(req, res, 'REVERT_SETTINGS', await revertLatest({ adminId: req.user.userId, expectedVersion: version(req) }));
  } catch (err) {
    return fail(res, req, err, 'Failed to revert the settings');
  }
};

// @route POST /api/admin/settings/reset   body { expectedVersion? } — every setting back to its default
export const resetSettings = async (req, res) => {
  try {
    return await done(req, res, 'RESET_SETTINGS', await resetDefaults({ adminId: req.user.userId, expectedVersion: version(req) }));
  } catch (err) {
    return fail(res, req, err, 'Failed to reset the settings');
  }
};

// @route GET /internal/settings (X-Internal-Key) — the values in use, for AIServices and InterviewService
export const getInternalSettings = async (req, res) => {
  const { values, version: v } = await effectiveSettings(); // never throws: defaults on a database error
  return res.json({ success: true, data: { values, version: v } });
};
