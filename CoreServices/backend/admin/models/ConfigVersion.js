import mongoose from 'mongoose';

// Module 10 batch 2: one document per change on the Configuration page (save, revert, reset): who, when, and every
// changed key with its old and new value. The settings themselves live in systemconfigs.
const changeSchema = new mongoose.Schema({
  key: { type: String, required: true },
  old: { type: mongoose.Schema.Types.Mixed },
  new: { type: mongoose.Schema.Types.Mixed },
}, { _id: false });

const configVersionSchema = new mongoose.Schema({
  version: { type: Number, required: true, unique: true },
  action: { type: String, enum: ['save', 'revert', 'reset'], required: true },
  revertOf: { type: Number, default: undefined },
  adminId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true },
  changes: { type: [changeSchema], default: [] },
}, { timestamps: true, collection: 'configversions' });

const ConfigVersion = mongoose.model('ConfigVersion', configVersionSchema);
export default ConfigVersion;
