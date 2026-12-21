import LearningPath from '../models/LearningPath.js';
import Profile from '../models/Profile.js';

// Module 7: the user's selected careers (Profile.targetRoles). Learning paths created before selection existed count
// as selected: they are added once per user (targetRolesBackfilled), conditionally, so concurrent requests add them once.

/** The user's selected careers, after the one-time backfill from existing learning paths. */
export const ensureTargets = async (userId) => {
  const profile = await Profile.findOne({ userId }).select('targetRoles targetRolesBackfilled').lean();
  if (!profile) return [];
  if (profile.targetRolesBackfilled) return profile.targetRoles || [];
  const have = new Set((profile.targetRoles || []).map((t) => t.professionId));
  const paths = await LearningPath.find({ userId }).sort({ createdAt: 1 }).select('professionId title createdAt').lean();
  const add = paths.filter((p) => !have.has(p.professionId))
    .map((p) => ({ professionId: p.professionId, title: p.title, selectedAt: p.createdAt || new Date() }));
  // Conditional: two requests at once backfill only once.
  await Profile.updateOne({ userId, targetRolesBackfilled: { $ne: true } },
    { $push: { targetRoles: { $each: add } }, $set: { targetRolesBackfilled: true } });
  return (await Profile.findOne({ userId }).select('targetRoles').lean())?.targetRoles || [];
};

