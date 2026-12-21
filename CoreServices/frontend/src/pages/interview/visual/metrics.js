// Module 8: pure functions that turn per-frame face data into per-answer behavioural indicators (unit-tested with
// `node --test`). Frames come from MediaPipe Face Landmarker running on the candidate's device; nothing here sees or
// keeps any image. These are indicators of on-camera presence, never judgements of emotion or personality.
//
// Calibration: before question 1 the candidate sits as they will for the interview and looks at the screen for 3 s;
// the MEDIAN head pose (degrees) and the median of each gaze blendshape (0-1 scores) over the frames WITH a face is the
// BASELINE (at least minCalibrationFrames such frames, else no baseline). A frame is "on screen" when the head pose
// (yaw and pitch, degrees) is within ±attentionHeadDeg of the baseline AND every gaze blendshape (eyeLookIn / Out /
// Up / Down, left and right — scores, not degrees) differs from its baseline value by at most attentionGazeDelta. So
// lying down or sitting sideways while looking at the screen still counts. Without a baseline the absolute limits
// are used (±maxYawDeg / ±maxPitchDeg, every gaze score below maxGaze) and calibrated = false.

export const VISUAL_DEFAULTS = {
  attentionHeadDeg: 12, // ATTENTION_HEAD_DEG: yaw / pitch within ± this (degrees) of the baseline → on screen
  attentionGazeDelta: 0.35, // ATTENTION_GAZE_DELTA: each gaze blendshape (0-1) within ± this of its baseline value
  minCalibrationFrames: 8, // calibration frames with a face needed for a baseline
  maxYawDeg: 15, // without a baseline: absolute limits
  maxPitchDeg: 15,
  maxGaze: 0.5,
  rollTolDeg: 12, // upright: |roll − baseline roll| ≤ this
  centreBand: [0.2, 0.8], // the face centre inside the middle 60 % of the frame (both axes)
  faceHeight: [0.2, 0.7], // the face height between 20 % and 70 % of the frame height
  stabilityScale: 10, // headStability = 100 − scale × average frame-to-frame change of yaw + pitch (degrees)
  blinkClosed: 0.5, // eyeBlink* above this → eyes closed
};

const RAD = 180 / Math.PI;
export const GAZE_KEYS = ['eyeLookInLeft', 'eyeLookOutLeft', 'eyeLookUpLeft', 'eyeLookDownLeft',
  'eyeLookInRight', 'eyeLookOutRight', 'eyeLookUpRight', 'eyeLookDownRight'];

/**
 * The layout of a 4×4 rigid transform's flattened data: the translation (the face is tens of centimetres in front of
 * the camera) sits in the last column — indices 12-14 when column-major, 3 / 7 / 11 when row-major.
 */
export const matrixLayout = (m) => (Math.abs(m[3]) + Math.abs(m[7]) + Math.abs(m[11])
  > Math.abs(m[12]) + Math.abs(m[13]) + Math.abs(m[14]) ? 'row' : 'column');

/**
 * Yaw (left/right), pitch (up/down) and roll (tilt), always in DEGREES (Y-X-Z order: R = Ry·Rx·Rz), from a 4×4
 * facial transformation matrix
 * (MediaPipe packs it column-major; a row-major matrix is detected from where its translation is).
 */
export const headAngles = (matrix) => {
  const m = matrix?.data || matrix;
  if (!m || m.length < 16) return null;
  const columnMajor = matrixLayout(m) === 'column';
  const r = (row, col) => (columnMajor ? m[col * 4 + row] : m[row * 4 + col]);
  return {
    yaw: Math.atan2(r(0, 2), r(2, 2)) * RAD,
    pitch: Math.asin(Math.max(-1, Math.min(1, -r(1, 2)))) * RAD,
    roll: Math.atan2(r(1, 0), r(1, 1)) * RAD,
  };
};

const scores = (blendshapes) => {
  const list = blendshapes?.categories || blendshapes || [];
  return Object.fromEntries(list.map((c) => [c.categoryName, c.score]));
};

/** The face box (normalised 0-1) from the landmarks: centre x / y and height. */
export const faceBox = (landmarks) => {
  if (!landmarks?.length) return null;
  const xs = landmarks.map((p) => p.x);
  const ys = landmarks.map((p) => p.y);
  const [minX, maxX, minY, maxY] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
  return { cx: (minX + maxX) / 2, cy: (minY + maxY) / 2, height: maxY - minY };
};

/** One frame: {t, face, yaw, pitch, roll, gaze (strongest look-away blendshape), closed, box}. */
export const frameFromResult = (result, t, opts = VISUAL_DEFAULTS) => {
  const faces = result?.faceBlendshapes || [];
  const matrices = result?.facialTransformationMatrixes || [];
  if (!faces.length || !matrices.length) return { t, face: false };
  const angles = headAngles(matrices[0]);
  if (!angles) return { t, face: false };
  const s = scores(faces[0]);
  const gazeScores = Object.fromEntries(GAZE_KEYS.map((k) => [k, s[k] || 0]));
  const gaze = Math.max(0, ...Object.values(gazeScores));
  const closed = (s.eyeBlinkLeft || 0) > opts.blinkClosed && (s.eyeBlinkRight || 0) > opts.blinkClosed;
  return { t, face: true, ...angles, gaze, gazeScores, closed, box: faceBox(result?.faceLandmarks?.[0]) };
};

export const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

/**
 * The calibration baseline: the median yaw / pitch / roll (degrees) and the median of each gaze blendshape over the
 * frames WITH a face — or null with fewer than minCalibrationFrames such frames (then the absolute limits are used).
 */
export const baselineFrom = (frames, opts = VISUAL_DEFAULTS) => {
  const faces = (frames || []).filter((f) => f.face);
  if (faces.length < opts.minCalibrationFrames) return null;
  return {
    yaw: median(faces.map((f) => f.yaw)), pitch: median(faces.map((f) => f.pitch)), roll: median(faces.map((f) => f.roll || 0)),
    gaze: Object.fromEntries(GAZE_KEYS.map((k) => [k, median(faces.map((f) => f.gazeScores?.[k] || 0))])),
    frames: faces.length,
  };
};

/** Per-frame attention: {headOk, gazeOk, onScreen, gazeDeltas} — head pose in degrees, gaze as score differences. */
export const attention = (f, baseline, opts = VISUAL_DEFAULTS) => {
  if (!f?.face) return { headOk: false, gazeOk: false, onScreen: false, gazeDeltas: null };
  if (!baseline) {
    const headOk = Math.abs(f.yaw) <= opts.maxYawDeg && Math.abs(f.pitch) <= opts.maxPitchDeg;
    const gazeOk = GAZE_KEYS.every((k) => (f.gazeScores?.[k] ?? 0) < opts.maxGaze);
    return { headOk, gazeOk, onScreen: headOk && gazeOk, gazeDeltas: null };
  }
  const headOk = Math.abs(f.yaw - baseline.yaw) <= opts.attentionHeadDeg && Math.abs(f.pitch - baseline.pitch) <= opts.attentionHeadDeg;
  const gazeDeltas = Object.fromEntries(GAZE_KEYS.map((k) => [k, (f.gazeScores?.[k] ?? 0) - (baseline.gaze?.[k] ?? 0)]));
  const gazeOk = Object.values(gazeDeltas).every((d) => Math.abs(d) <= opts.attentionGazeDelta);
  return { headOk, gazeOk, onScreen: headOk && gazeOk, gazeDeltas };
};

export const attentive = (f, baseline, opts = VISUAL_DEFAULTS) => attention(f, baseline, opts).onScreen;

export const uprightCentred = (f, baseline, opts = VISUAL_DEFAULTS) => {
  if (!f.box) return false;
  const [lo, hi] = opts.centreBand;
  const [minH, maxH] = opts.faceHeight;
  return Math.abs((f.roll || 0) - (baseline?.roll || 0)) <= opts.rollTolDeg
    && f.box.cx >= lo && f.box.cx <= hi && f.box.cy >= lo && f.box.cy <= hi
    && f.box.height >= minH && f.box.height <= maxH;
};

const pct = (part, whole) => (whole ? Math.round((100 * part) / whole) : 0);

/**
 * The per-answer indicators: facePresentPct (frames with a face ÷ frames sampled), attentionOnScreenPct (attentive
 * frames ÷ frames with a face), uprightCenteredPct (upright & centred & well framed ÷ frames with a face),
 * headStability (0-100 from the average frame-to-frame change of yaw + pitch), blinkRatePerMin (information only),
 * framesAnalysed, calibrated (a baseline was used).
 */
export const summarise = (frames, opts = VISUAL_DEFAULTS, baseline = null) => {
  const all = frames || [];
  const faces = all.filter((f) => f.face);
  let change = 0;
  for (let i = 1; i < faces.length; i += 1) {
    change += Math.abs(faces[i].yaw - faces[i - 1].yaw) + Math.abs(faces[i].pitch - faces[i - 1].pitch);
  }
  const avgChange = faces.length > 1 ? change / (faces.length - 1) : 0;
  let blinks = 0;
  for (let i = 1; i < faces.length; i += 1) if (faces[i].closed && !faces[i - 1].closed) blinks += 1;
  const minutes = all.length > 1 ? (all[all.length - 1].t - all[0].t) / 60000 : 0;
  return {
    facePresentPct: pct(faces.length, all.length),
    attentionOnScreenPct: pct(faces.filter((f) => attentive(f, baseline, opts)).length, faces.length),
    uprightCenteredPct: pct(faces.filter((f) => uprightCentred(f, baseline, opts)).length, faces.length),
    headStability: faces.length ? Math.max(0, Math.min(100, Math.round(100 - opts.stabilityScale * avgChange))) : 0,
    blinkRatePerMin: minutes >= 1 / 60 ? Math.min(120, Math.round(blinks / minutes)) : 0,
    framesAnalysed: all.length,
    calibrated: !!baseline,
  };
};

/** Up to 3 rule-based tips for the report (behavioural indicators only). */
export const visualTips = (v) => {
  if (!v) return [];
  const tips = [];
  if (v.attentionOnScreenPct < 70) tips.push('Try to keep your attention on the interview screen.');
  if (v.uprightCenteredPct < 70) tips.push('Sit upright and centred, as you would in a real interview.');
  if (v.facePresentPct < 80) tips.push('Stay centred in the frame.');
  if (v.headStability < 60) tips.push('Try to keep your head steady.');
  return tips.slice(0, 3);
};
