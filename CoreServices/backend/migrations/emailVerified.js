import User from '../models/User.js';

// Email verification migration: every account that has no `emailVerified` field yet (created before
// verification existed) becomes verified with verifiedVia 'legacy'. Idempotent (a second run changes
// nothing), never deletes, and reports counts only, never addresses.
export const migrateEmailVerified = async ({ dryRun = false } = {}) => {
  const missing = { emailVerified: { $exists: false } };
  const [total, toMigrate, verified, unverified] = await Promise.all([
    User.countDocuments({}),
    User.countDocuments(missing),
    User.countDocuments({ emailVerified: true }),
    User.countDocuments({ emailVerified: false }),
  ]);

  let migrated = 0;
  if (!dryRun && toMigrate > 0) {
    const result = await User.updateMany(missing, { $set: { emailVerified: true, verifiedVia: 'legacy' } });
    migrated = result.modifiedCount;
  }

  return { dryRun, total, alreadyVerified: verified, unverified, toMigrate, migrated, deleted: 0 };
};
