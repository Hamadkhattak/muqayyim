import mongoose from 'mongoose';
import { fetchMatch, fetchMatches } from './careerMatchController.js';
import { MAX_ROLE_SKILLS, selectRoleSkills } from './skillVerificationController.js';
import { ensureTargets } from '../services/targetRoles.js';
import { handleServerError } from '../utils/serverError.js';

// @route   GET /internal/users/:userId/interview-roles[?roleId=<professionId>]
// @desc    Module 8: the careers a user may practise mock interviews for — the selected careers (Profile.targetRoles)
//          that are still in the user's career matches, the same rule as Role Assessment (ROLE_NOT_SELECTED). Each:
//          { roleId, title, requirements: up to 10 skill names } (required first, then optional, as Role Assessment
//          picks them). ?roleId= limits the answer to that one career (empty list when it is not allowed).
// @access  Internal (X-Internal-Key), called by InterviewService. Logs nothing about the skills.
const failure = (res, result) => res.status(503).json({ success: false,
  code: result?.status === 503 && result.data?.code ? result.data.code : 'MATCHING_UNAVAILABLE',
  message: 'Career matching is temporarily unavailable. Please try again shortly.' });

export const getInterviewRoles = async (req, res) => {
  try {
    const { userId } = req.params;
    if (!mongoose.Types.ObjectId.isValid(userId)) return res.status(404).json({ success: false, code: 'USER_NOT_FOUND' });
    const only = typeof req.query.roleId === 'string' ? req.query.roleId : null;
    const selected = new Set((await ensureTargets(userId)).map((t) => t.professionId));
    if (!selected.size || (only && !selected.has(only))) return res.json({ success: true, data: [] });

    const asUser = { user: { userId }, requestId: req.requestId }; // AIServices gets the id as X-User-Id
    let matches;
    try {
      matches = await fetchMatches(asUser);
    } catch {
      return failure(res, null);
    }
    if (matches.status !== 200 || !matches.data?.success) return failure(res, matches);
    const allowed = (matches.data.data?.results || [])
      .filter((r) => selected.has(r.profession_id) && (!only || r.profession_id === only));

    const roles = [];
    for (const r of allowed) {
      let detail;
      try {
        detail = await fetchMatch(asUser, r.profession_id);
      } catch {
        return failure(res, null);
      }
      if (detail.status === 404) continue; // no longer in the matches
      if (detail.status !== 200 || !detail.data?.success) return failure(res, detail);
      const d = detail.data.data;
      const member = (d.members || []).find((m) => m.profession_id === r.profession_id) || (d.members || [])[0];
      roles.push({ roleId: r.profession_id, title: member?.title || r.title || d.title,
        requirements: selectRoleSkills(member).map((s) => s.skill).slice(0, MAX_ROLE_SKILLS) });
    }
    return res.json({ success: true, data: roles });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'internal', message: 'Failed to read interview roles' });
  }
};
