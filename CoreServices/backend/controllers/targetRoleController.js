import Profile from '../models/Profile.js';
import { fetchMatch } from './careerMatchController.js';
import { matchFailure } from './skillVerificationController.js';
import { handleServerError } from '../utils/serverError.js';
import { ensureTargets } from '../services/targetRoles.js';

export { ensureTargets };

// ─── Selected careers (Module 7) ──────────────────────────────────────────────
// GET    /api/career-matches/targets                 the careers the user chose to work towards
// POST   /api/career-matches/targets                 { professionId } select one (must be one of the user's matches)
// DELETE /api/career-matches/targets/:professionId   remove it
//
// A role assessment is offered only for a selected career (still in the user's matches). Learning paths created
// before selection existed count as selected: they are added once per user (ensureTargets, targetRolesBackfilled).
// Selecting only stores the career (no AI call, so no AI consent is needed); role questions are generated when the
// user starts the assessment. There is no limit on the number of selected careers.

const PROFESSION_ID = /^(onet|esco|curated|manual):[A-Za-z0-9._-]{1,100}$/;

const guarded = (message, handler) => async (req, res) => {
  try {
    return await handler(req, res);
  } catch (error) {
    return handleServerError(res, req, error, { module: 'target-roles', message });
  }
};

const view = (targets) => (targets || []).map(({ professionId, title, selectedAt }) => ({ professionId, title, selectedAt }));

export const listTargets = guarded('Could not load your selected careers', async (req, res) =>
  res.json({ success: true, data: view(await ensureTargets(req.user.userId)) }));

export const selectTarget = guarded('Could not select this career', async (req, res) => {
  const { professionId } = req.body || {};
  if (typeof professionId !== 'string' || !PROFESSION_ID.test(professionId)) {
    return res.status(400).json({ success: false, code: 'VALIDATION_ERROR', message: 'Choose a career from your matches.' });
  }
  const userId = req.user.userId;
  const targets = await ensureTargets(userId);
  if (targets.some((t) => t.professionId === professionId)) {
    return res.json({ success: true, alreadySelected: true, data: view(targets) });
  }
  let match;
  try {
    match = await fetchMatch(req, professionId);
  } catch {
    return matchFailure(res, null);
  }
  if (match.status !== 200 || !match.data?.success) return matchFailure(res, match);
  const detail = match.data.data;
  const member = (detail.members || []).find((m) => m.profession_id === professionId) || (detail.members || [])[0];
  const title = member?.title || detail.title || professionId;
  await Profile.updateOne({ userId, 'targetRoles.professionId': { $ne: professionId } },
    { $push: { targetRoles: { professionId, title, selectedAt: new Date() } } }, { upsert: false });
  return res.status(201).json({ success: true, data: view(await ensureTargets(userId)) });
});

export const removeTarget = guarded('Could not remove this career', async (req, res) => {
  const userId = req.user.userId;
  await ensureTargets(userId);
  await Profile.updateOne({ userId }, { $pull: { targetRoles: { professionId: String(req.params.professionId) } } });
  return res.json({ success: true, data: view(await ensureTargets(userId)) });
});
