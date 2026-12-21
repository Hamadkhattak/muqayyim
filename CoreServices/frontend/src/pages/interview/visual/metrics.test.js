import test from 'node:test';
import assert from 'node:assert/strict';
import {
  VISUAL_DEFAULTS, attention, baselineFrom, faceBox, frameFromResult, headAngles, matrixLayout, median, summarise, visualTips,
} from './metrics.js';

// A 4×4 rigid transform like MediaPipe's (rotation R = Ry(yaw) · Rx(pitch) · Rz(roll) — the Y-X-Z order headAngles
// decomposes — plus the face ~40 cm in front
// of the camera), flattened column-major (MediaPipe's layout) or row-major. Angles in RADIANS for rotationRad.
const rotationRad = (y, p, r = 0, layout = 'column') => {
  const Ry = [[Math.cos(y), 0, Math.sin(y)], [0, 1, 0], [-Math.sin(y), 0, Math.cos(y)]];
  const Rx = [[1, 0, 0], [0, Math.cos(p), -Math.sin(p)], [0, Math.sin(p), Math.cos(p)]];
  const Rz = [[Math.cos(r), -Math.sin(r), 0], [Math.sin(r), Math.cos(r), 0], [0, 0, 1]];
  const mul = (A, B) => A.map((row, i) => B[0].map((_, j) => row.reduce((s, _v, k) => s + A[i][k] * B[k][j], 0)));
  const R = mul(Ry, mul(Rx, Rz));
  const M = [[...R[0], 1.5], [...R[1], -2.0], [...R[2], -40.0], [0, 0, 0, 1]]; // translation in cm
  const data = new Array(16).fill(0);
  for (let row = 0; row < 4; row += 1) {
    for (let col = 0; col < 4; col += 1) data[layout === 'column' ? col * 4 + row : row * 4 + col] = M[row][col];
  }
  return { rows: 4, columns: 4, data };
};
const rotation = (yawDeg, pitchDeg, rollDeg = 0, layout = 'column') => rotationRad(
  ...[yawDeg, pitchDeg, rollDeg].map((d) => (d * Math.PI) / 180), layout);
// landmarks of a face box centred at (cx, cy) with the given height
const landmarks = (cx = 0.5, cy = 0.5, h = 0.4) => [{ x: cx - 0.15, y: cy - h / 2 }, { x: cx + 0.15, y: cy + h / 2 }];
const result = (yaw, pitch, shapes = {}, roll = 0, lm = landmarks()) => ({
  facialTransformationMatrixes: [rotation(yaw, pitch, roll)],
  faceBlendshapes: [{ categories: Object.entries(shapes).map(([categoryName, score]) => ({ categoryName, score })) }],
  faceLandmarks: [lm],
});
const noFace = { facialTransformationMatrixes: [], faceBlendshapes: [], faceLandmarks: [] };
const frames = (n, make) => Array.from({ length: n }, (_, i) => frameFromResult(make(i), i * 200));

test('matrix → angles: always degrees, from radian rotations, in column-major (MediaPipe) or row-major layout', () => {
  const a = headAngles(rotationRad(0.349066, -0.174533, 0.1)); // 20°, −10°, 5.73° given in radians
  assert.ok(Math.abs(a.yaw - 20) < 0.01 && Math.abs(a.pitch + 10) < 0.01 && Math.abs(a.roll - 5.7296) < 0.01);
  assert.equal(matrixLayout(rotation(20, -10, 5).data), 'column');
  assert.equal(matrixLayout(rotation(20, -10, 5, 'row').data), 'row');
  const row = headAngles(rotation(20, -10, 5, 'row'));
  assert.ok(Math.abs(row.yaw - 20) < 0.01 && Math.abs(row.pitch + 10) < 0.01 && Math.abs(row.roll - 5) < 0.01);
  assert.equal(median([3, 1, 100, 2, 4]), 3);
});

test('head angles (yaw, pitch, roll) and the face box', () => {
  const a = headAngles(rotation(20, -10));
  assert.ok(Math.abs(a.yaw - 20) < 0.01 && Math.abs(a.pitch + 10) < 0.01 && Math.abs(a.roll) < 0.01);
  assert.ok(Math.abs(headAngles(rotation(0, 0, 30)).roll - 30) < 0.01);
  assert.equal(headAngles({ data: [1, 2] }), null);
  const box = faceBox([{ x: 0.3, y: 0.2 }, { x: 0.7, y: 0.6 }]);
  assert.ok(Math.abs(box.cx - 0.5) < 1e-9 && Math.abs(box.cy - 0.4) < 1e-9 && Math.abs(box.height - 0.4) < 1e-9);
  assert.deepEqual(frameFromResult(noFace, 200), { t: 200, face: false });
});

// realistic gaze: the camera sits above the screen, so looking at the screen shows a steady, moderate eyeLookDown
const atScreen = (i) => result(2 + (i % 3) - 1, -8 + (i % 2), { eyeLookDownLeft: 0.55 + (i % 3) * 0.03,
  eyeLookDownRight: 0.52 + (i % 2) * 0.04, eyeLookInLeft: 0.1, eyeLookOutRight: 0.12 }, 1);
const calibration = () => baselineFrom(frames(15, atScreen));

test('calibration: the median pose (degrees) and gaze scores of ≥ 8 frames with a face', () => {
  const b = calibration();
  assert.ok(Math.abs(b.yaw - 2) <= 1 && Math.abs(b.pitch + 8) <= 1 && b.frames === 15);
  assert.ok(Math.abs(b.gaze.eyeLookDownLeft - 0.58) <= 0.03 && b.gaze.eyeLookUpLeft === 0);
  const withOutliers = baselineFrom([...frames(10, atScreen), ...frames(2, () => result(60, 30))]);
  assert.ok(Math.abs(withOutliers.yaw - 2) <= 1); // the median ignores a glance away during calibration
  assert.equal(baselineFrom(frames(15, () => noFace)), null); // no face → no baseline
  assert.equal(baselineFrom([...frames(7, atScreen), ...frames(8, () => noFace)]), null); // fewer than 8 face frames
});

test('looking at the screen the whole time → high attention (the old max-gaze rule rejected these frames)', () => {
  const v = summarise(frames(50, atScreen), VISUAL_DEFAULTS, calibration());
  assert.ok(v.attentionOnScreenPct >= 95, `attention ${v.attentionOnScreenPct}`);
  assert.equal(v.calibrated, true);
});

test('turning the head 30° → looking away (head pose rejects it)', () => {
  const turned = frames(20, (i) => result(32, -8, { eyeLookDownLeft: 0.56, eyeLookDownRight: 0.54 }, 1 + (i % 2)));
  const b = calibration();
  assert.equal(summarise(turned, VISUAL_DEFAULTS, b).attentionOnScreenPct, 0);
  const status = attention(turned[0], b);
  assert.deepEqual([status.headOk, status.gazeOk, status.onScreen], [false, true, false]);
});

test('looking down at a phone (pitch −25°, gaze down) → looking away', () => {
  const phone = frames(20, () => result(2, -33, { eyeLookDownLeft: 0.98, eyeLookDownRight: 0.97 }, 1));
  const b = calibration();
  assert.equal(summarise(phone, VISUAL_DEFAULTS, b).attentionOnScreenPct, 0);
  const eyesOnly = attention(frameFromResult(result(2, -8, { eyeLookDownLeft: 0.99, eyeLookDownRight: 0.99 }, 1), 0), b);
  assert.deepEqual([eyesOnly.headOk, eyesOnly.gazeOk], [true, false]); // gaze is compared as a score difference
  assert.ok(Math.abs(eyesOnly.gazeDeltas.eyeLookDownLeft - (0.99 - b.gaze.eyeLookDownLeft)) < 1e-9);
});

test('lying down but looking at the screen counts, relative to the calibration', () => {
  const lying = (i) => result(0, 35 + (i % 2), { eyeLookDownLeft: 0.6, eyeLookDownRight: 0.6 }, 60);
  const b = baselineFrom(frames(15, lying));
  assert.equal(summarise(frames(20, lying), VISUAL_DEFAULTS, b).attentionOnScreenPct, 100);
  assert.equal(summarise(frames(20, lying)).attentionOnScreenPct, 0); // without calibration: absolute limits
  assert.equal(summarise(frames(20, lying)).calibrated, false);
});

test('upright & centred: roll near the baseline, face centre in the middle 60 %, face height 20-70 %', () => {
  const upright = frames(10, () => result(0, 0));
  assert.equal(summarise(upright).uprightCenteredPct, 100);
  const tilted = frames(10, () => result(0, 0, {}, 25)); // rolled 25° (no baseline → against 0)
  assert.equal(summarise(tilted).uprightCenteredPct, 0);
  const tiltedBaseline = baselineFrom(frames(10, () => result(0, 0, {}, 25))); // the same tilt at calibration is fine
  assert.equal(summarise(tilted, VISUAL_DEFAULTS, tiltedBaseline).uprightCenteredPct, 100);
  const offCentre = frames(10, () => result(0, 0, {}, 0, landmarks(0.9, 0.5)));
  const tooClose = frames(10, () => result(0, 0, {}, 0, landmarks(0.5, 0.5, 0.8)));
  const tooFar = frames(10, () => result(0, 0, {}, 0, landmarks(0.5, 0.5, 0.1)));
  for (const f of [offCentre, tooClose, tooFar]) assert.equal(summarise(f).uprightCenteredPct, 0);
});

test('face present, head stability, blinks and the rename to attentionOnScreenPct', () => {
  const mixed = [...frames(4, () => noFace), ...frames(16, () => result(0, 0))];
  const v = summarise(mixed);
  assert.equal(v.facePresentPct, 80);
  assert.equal(v.framesAnalysed, 20);
  assert.ok(!('eyeContactPct' in v) && 'attentionOnScreenPct' in v);
  const shaky = frames(11, (i) => result(i % 2 ? 6 : -6, 0));
  assert.equal(summarise(shaky).headStability, 0);
  const blinking = Array.from({ length: 61 }, (_, i) => frameFromResult(result(0, 0, i % 10 === 5
    ? { eyeBlinkLeft: 0.9, eyeBlinkRight: 0.9 } : {}), i * 1000));
  assert.equal(summarise(blinking).blinkRatePerMin, 6);
  assert.deepEqual(summarise([]), { facePresentPct: 0, attentionOnScreenPct: 0, uprightCenteredPct: 0, headStability: 0,
    blinkRatePerMin: 0, framesAnalysed: 0, calibrated: false });
});

test('rule-based tips (at most 3)', () => {
  assert.deepEqual(visualTips({ attentionOnScreenPct: 60, uprightCenteredPct: 65, facePresentPct: 70, headStability: 50 }), [
    'Try to keep your attention on the interview screen.', 'Sit upright and centred, as you would in a real interview.',
    'Stay centred in the frame.']);
  assert.deepEqual(visualTips({ attentionOnScreenPct: 90, uprightCenteredPct: 90, facePresentPct: 95, headStability: 50 }),
    ['Try to keep your head steady.']);
  assert.deepEqual(visualTips(null), []);
});

test('the self-view snaps to the nearest corner of the conversation area', async () => {
  const { snapCorner, clamp } = await import('../selfView.js');
  assert.equal(snapCorner(10, 10, 600, 400), 'tl');
  assert.equal(snapCorner(590, 10, 600, 400), 'tr');
  assert.equal(snapCorner(10, 390, 600, 400), 'bl');
  assert.equal(snapCorner(400, 300, 600, 400), 'br');
  assert.equal(clamp(-5, 0, 100), 0);
});
