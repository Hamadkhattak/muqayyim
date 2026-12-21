import mongoose from 'mongoose';

// Account deletion (audit 2026-12-05 batch 1): the user is already deleted in Core, but their data in another service
// could not be deleted yet (that service was down). `parts` lists what is still to delete ("ai", "interview"). An admin
// retries from the Users page (POST /api/admin/users/deletions/retry); success removes the part, then the entry.
// Holds the user id and attempt counts only — no personal data.
const pendingUserDeletionSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true, maxlength: 64 },
    parts: { type: [String], default: [] },
    attempts: { type: Number, default: 0 },
    lastError: { type: String, maxlength: 100, default: '' },
    createdAt: { type: Date, default: Date.now },
    lastTriedAt: { type: Date, default: Date.now },
  },
  { collection: 'pending_user_deletions', versionKey: false }
);

const PendingUserDeletion = mongoose.model('PendingUserDeletion', pendingUserDeletionSchema);
export default PendingUserDeletion;
