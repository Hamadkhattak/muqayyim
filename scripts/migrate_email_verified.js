// Email verification migration (CoreServices / core_db).
// Marks every account without an `emailVerified` field as verified, verifiedVia 'legacy'.
// Idempotent, deletes nothing, prints counts only (no email addresses, no connection string).
//
//   node scripts/migrate_email_verified.js --dry-run   # counts only, changes nothing
//   node scripts/migrate_email_verified.js             # apply
//
// Reads CoreServices/.env (MONGODB_URL, CORE_DB_NAME) like the Core server.
const path = require('path');
const { pathToFileURL } = require('url');
const { createRequire } = require('module');

const CORE = path.resolve(__dirname, '..', 'CoreServices');
const coreRequire = createRequire(path.join(CORE, 'package.json'));
const coreImport = (rel) => import(pathToFileURL(path.join(CORE, rel)).href);

const main = async () => {
  const dryRun = process.argv.includes('--dry-run');
  coreRequire('dotenv').config({ path: path.join(CORE, '.env'), quiet: true });

  const { default: connectDB } = await coreImport('backend/config/db.js');
  const { migrateEmailVerified } = await coreImport('backend/migrations/emailVerified.js');
  const mongoose = coreRequire('mongoose');

  await connectDB();
  try {
    const r = await migrateEmailVerified({ dryRun });
    console.log(`Email verification migration${dryRun ? ' (dry run: nothing changed)' : ''}`);
    console.log(`  users in total:                 ${r.total}`);
    console.log(`  already verified:               ${r.alreadyVerified}`);
    console.log(`  waiting for verification:       ${r.unverified}`);
    console.log(`  without the field (→ 'legacy'): ${r.toMigrate}`);
    console.log(`  updated now:                    ${r.migrated}`);
    console.log(`  deleted:                        ${r.deleted}`);
  } finally {
    await mongoose.disconnect();
  }
};

main().catch((err) => {
  console.error('Migration failed:', err.message);
  process.exit(1);
});
