import SystemConfig from '../admin/models/SystemConfig.js';
import ConfigVersion from '../admin/models/ConfigVersion.js';

// Module 10 batch 2: the admin-editable settings (Configuration page). Source of truth: Core systemconfigs, one
// document per key. ONLY the keys below can be edited there; each has a type, a range and a default — the value in
// the code before this page existed (never change a default).
//
// Every reader goes through effectiveSettings(): a stored value that is missing or invalid (wrong type, out of range,
// readiness weights not adding up to 100) is replaced by its default, so a bad value can never break scoring.
// AIServices and InterviewService read the same values from GET /internal/settings (X-Internal-Key), cache them for
// about 60 s and use the defaults when Core is unreachable. Changes apply to new calculations and new interviews only.

export const SETTINGS = Object.freeze([
  { key: 'readiness.weights.proof', group: 'readiness', label: 'Readiness weight: proof', type: 'integer', min: 0, max: 60,
    default: 40, unit: '%', category: 'scoring' },
  { key: 'readiness.weights.match', group: 'readiness', label: 'Readiness weight: career match', type: 'integer', min: 0,
    max: 60, default: 20, unit: '%', category: 'scoring' },
  { key: 'readiness.weights.interview', group: 'readiness', label: 'Readiness weight: mock interviews', type: 'integer',
    min: 0, max: 60, default: 25, unit: '%', category: 'scoring' },
  { key: 'readiness.weights.learning', group: 'readiness', label: 'Readiness weight: learning path', type: 'integer',
    min: 0, max: 60, default: 15, unit: '%', category: 'scoring' },
  { key: 'quiz.passMark', group: 'quiz', label: 'Quiz pass mark (verifies a skill)', type: 'integer', min: 50, max: 90,
    default: 70, unit: '%', category: 'scoring' },
  { key: 'matching.relatedThreshold', group: 'matching', label: 'Career match related-skill threshold', type: 'number',
    min: 0.6, max: 0.85, step: 0.01, default: 0.73, category: 'matching' },
  { key: 'interview.topicMinutes.standard', group: 'interview', label: 'Minutes per topic: standard (behavioural)',
    type: 'integer', min: 2, max: 10, default: 4, unit: 'min', category: 'features' },
  { key: 'interview.topicMinutes.deep', group: 'interview', label: 'Minutes per topic: deep (technical, problem solving)',
    type: 'integer', min: 2, max: 10, default: 6, unit: 'min', category: 'features' },
  { key: 'interview.maxPerDay', group: 'interview', label: 'Mock interviews per user per day', type: 'integer', min: 1,
    max: 10, default: 3, category: 'features' },
  { key: 'interview.voiceMode', group: 'interview', label: 'Voice mode', type: 'boolean', default: true, category: 'features' },
  { key: 'interview.cameraPresence', group: 'interview', label: 'Camera presence (part of Confidence in voice mode)',
    type: 'boolean', default: true, category: 'features' },
]);

export const WEIGHT_KEYS = Object.freeze(['proof', 'match', 'interview', 'learning'].map((k) => `readiness.weights.${k}`));
export const WEIGHT_SUM = 100;
const DEF = new Map(SETTINGS.map((s) => [s.key, s]));
export const SETTING_KEYS = Object.freeze(SETTINGS.map((s) => s.key));
export const isManagedKey = (key) => DEF.has(key);
export const DEFAULTS = Object.freeze(Object.fromEntries(SETTINGS.map((s) => [s.key, s.default])));

const CACHE_MS = 60 * 1000;
let cache = null; // { at, values, version }
export const clearSettingsCache = () => { cache = null; };

/** Error message for one value, or null when it is valid (type and range). */
export const valueError = (key, value) => {
  const d = DEF.get(key);
  if (!d) return 'is not an editable setting';
  if (d.type === 'boolean') return typeof value === 'boolean' ? null : 'must be true or false';
  if (typeof value !== 'number' || !Number.isFinite(value)) return 'must be a number';
  if (d.type === 'integer' && !Number.isInteger(value)) return 'must be a whole number';
  if (value < d.min || value > d.max) return `must be between ${d.min} and ${d.max}`;
  return null;
};

const weightsSum = (values) => WEIGHT_KEYS.reduce((n, k) => n + values[k], 0);

/** Per-key fallback: a missing or invalid stored value → its default; weights that do not add up to 100 → all four
 *  weight defaults together. Returns { values, fallbacks: [keys that use the default because the stored one is bad] }. */
export const resolve = (stored) => {
  const values = {};
  const fallbacks = [];
  for (const d of SETTINGS) {
    const has = Object.prototype.hasOwnProperty.call(stored, d.key);
    if (has && valueError(d.key, stored[d.key]) === null) values[d.key] = stored[d.key];
    else {
      values[d.key] = d.default;
      if (has) fallbacks.push(d.key);
    }
  }
  if (weightsSum(values) !== WEIGHT_SUM) {
    for (const k of WEIGHT_KEYS) {
      if (values[k] !== DEFAULTS[k] && !fallbacks.includes(k)) fallbacks.push(k);
      values[k] = DEFAULTS[k];
    }
  }
  return { values, fallbacks };
};

const readStored = async () => {
  const docs = await SystemConfig.find({ key: { $in: SETTING_KEYS } }, { key: 1, value: 1 }).lean();
  return Object.fromEntries(docs.map((d) => [d.key, d.value]));
};

const latestVersion = async () => (await ConfigVersion.findOne({}, { version: 1 }).sort({ version: -1 }).lean())?.version || 0;

/** The values every reader uses (cached ~60 s; a save clears the cache). Never throws: on a database error, the
 *  defaults. */
export const effectiveSettings = async () => {
  if (cache && Date.now() - cache.at < CACHE_MS) return cache;
  try {
    const stored = await readStored();
    const { values, fallbacks } = resolve(stored);
    if (fallbacks.length) console.warn(`[Settings] invalid stored value(s) replaced by the default: ${fallbacks.join(', ')}`);
    cache = { at: Date.now(), values, fallbacks, version: await latestVersion() };
  } catch (err) {
    console.warn(`[Settings] could not read settings, using the defaults: ${err.message}`);
    return { at: Date.now(), values: { ...DEFAULTS }, fallbacks: [], version: null };
  }
  return cache;
};

// ── readers (Core) ──────────────────────────────────────────────────────────
/** Readiness weights as fractions { proof, match, interview, learning } (sum 1). */
export const readinessWeights = async () => {
  const { values } = await effectiveSettings();
  return Object.fromEntries(WEIGHT_KEYS.map((k) => [k.split('.').pop(), values[k] / 100]));
};
export const quizPassMark = async () => (await effectiveSettings()).values['quiz.passMark'];

// ── editing (admin) ─────────────────────────────────────────────────────────
export class SettingsError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

/** Validates a set of changes against the current values: unknown keys, type, range, weights sum (after the change).
 *  Returns the list of real changes [{ key, old, new }] (unchanged values dropped). */
export const validateChanges = (current, changes) => {
  if (!changes || typeof changes !== 'object' || Array.isArray(changes)) {
    throw new SettingsError(400, 'VALIDATION_ERROR', 'changes must be an object of { key: value }');
  }
  const errors = [];
  for (const [key, value] of Object.entries(changes)) {
    const msg = valueError(key, value);
    if (msg) errors.push({ key, message: `${key} ${msg}` });
  }
  if (errors.some((e) => !isManagedKey(e.key))) {
    throw new SettingsError(400, 'UNKNOWN_SETTING', 'Only the listed settings can be edited.', errors);
  }
  if (errors.length) throw new SettingsError(400, 'VALIDATION_ERROR', errors.map((e) => e.message).join('; '), errors);
  const next = { ...current, ...changes };
  const sum = weightsSum(next);
  if (sum !== WEIGHT_SUM) {
    throw new SettingsError(400, 'WEIGHTS_SUM', `The readiness weights must add up to ${WEIGHT_SUM} (now ${sum}).`,
      [{ key: 'readiness.weights', message: `sum is ${sum}` }]);
  }
  return Object.entries(changes).filter(([k, v]) => current[k] !== v).map(([key, v]) => ({ key, old: current[key], new: v }));
};

const writeValues = async (changes, adminId) => {
  for (const c of changes) {
    const d = DEF.get(c.key);
    await SystemConfig.updateOne({ key: c.key }, {
      $set: { value: c.new, updatedBy: adminId, dataType: d.type === 'boolean' ? 'boolean' : 'number', category: d.category,
        description: `${d.label} (Configuration page; default ${d.default})` },
    }, { upsert: true });
  }
};

/** Applies validated changes and stores a version. expectedVersion (optional): refuses when someone saved meanwhile. */
const commit = async ({ adminId, action, changes, expectedVersion, revertOf }) => {
  const latest = await latestVersion();
  if (expectedVersion !== undefined && expectedVersion !== null && expectedVersion !== latest) {
    throw new SettingsError(409, 'SETTINGS_CHANGED', 'The settings were changed by someone else. Reload and try again.');
  }
  let version;
  try { // the version first: its unique number stops two saves at the same moment from both writing
    version = await ConfigVersion.create({ version: latest + 1, action, adminId, changes, ...(revertOf ? { revertOf } : {}) });
  } catch (err) {
    if (err?.code === 11000) throw new SettingsError(409, 'SETTINGS_CHANGED', 'The settings were changed by someone else. Reload and try again.');
    throw err;
  }
  await writeValues(changes, adminId);
  clearSettingsCache();
  return version;
};

const currentValues = async () => {
  clearSettingsCache();
  return (await effectiveSettings()).values;
};

export const saveSettings = async ({ adminId, changes, expectedVersion }) => {
  const current = await currentValues();
  const real = validateChanges(current, changes);
  if (!real.length) throw new SettingsError(400, 'NO_CHANGES', 'Nothing changed.');
  return commit({ adminId, action: 'save', changes: real, expectedVersion });
};

/** Undo the latest version: every key it changed goes back to its old value (validated like a save). */
export const revertLatest = async ({ adminId, expectedVersion }) => {
  const last = await ConfigVersion.findOne({}).sort({ version: -1 }).lean();
  if (!last) throw new SettingsError(400, 'NOTHING_TO_REVERT', 'There is no earlier version to revert to.');
  const current = await currentValues();
  const real = validateChanges(current, Object.fromEntries(last.changes.map((c) => [c.key, c.old])));
  if (!real.length) throw new SettingsError(400, 'NO_CHANGES', 'The previous values are already in use.');
  return commit({ adminId, action: 'revert', changes: real, expectedVersion, revertOf: last.version });
};

export const resetDefaults = async ({ adminId, expectedVersion }) => {
  const current = await currentValues();
  const real = validateChanges(current, { ...DEFAULTS });
  if (!real.length) throw new SettingsError(400, 'NO_CHANGES', 'All settings already use their defaults.');
  return commit({ adminId, action: 'reset', changes: real, expectedVersion });
};

/** For the page: definitions with range and default, the values in use, and the recent versions. */
export const settingsView = async ({ versions = 10 } = {}) => {
  clearSettingsCache();
  const eff = await effectiveSettings();
  const history = await ConfigVersion.find({}).sort({ version: -1 }).limit(versions)
    .populate('adminId', 'name email').lean();
  return {
    settings: SETTINGS.map(({ category, ...d }) => ({ ...d, value: eff.values[d.key], usingDefaultBecauseInvalid: eff.fallbacks.includes(d.key) })),
    weightSum: WEIGHT_SUM,
    version: eff.version,
    versions: history.map((v) => ({ version: v.version, action: v.action, revertOf: v.revertOf ?? null, at: v.createdAt,
      by: v.adminId ? { name: v.adminId.name, email: v.adminId.email } : null, changes: v.changes })),
  };
};
