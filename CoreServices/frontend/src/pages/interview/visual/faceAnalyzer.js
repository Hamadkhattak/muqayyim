// Module 8 Phase 5: MediaPipe Face Landmarker on the candidate's own device (pre-trained, no training). The wasm files
// and the model are served locally from /mediapipe (no CDN at runtime). Only per-answer numbers leave the browser; no
// image or video is ever uploaded or stored.
import { VISUAL_DEFAULTS, baselineFrom, frameFromResult, summarise } from './metrics.js';

export const CALIBRATION_MS = 3000;

export const VISUAL_PREF_KEY = 'interview.visualAnalysis';
export const WASM_PATH = '/mediapipe/wasm';
export const MODEL_PATH = '/mediapipe/face_landmarker.task';
export const SAMPLE_FPS = 5;
const TOO_SLOW_MS = 150; // average detection time above this (after 10 frames) → the device is too slow
const SLOW_CHECK_FRAMES = 10;

export const visualEnabled = () => {
  try { return localStorage.getItem(VISUAL_PREF_KEY) !== 'false'; } catch { return true; }
};
export const setVisualEnabled = (on) => {
  try { localStorage.setItem(VISUAL_PREF_KEY, on ? 'true' : 'false'); } catch { /* private mode */ }
};

let loading = null;

/** The Face Landmarker (VIDEO mode, 1 face, blendshapes + transformation matrices): GPU first, then CPU. */
export const loadFaceLandmarker = () => {
  if (!loading) {
    loading = (async () => {
      const { FaceLandmarker, FilesetResolver } = await import('@mediapipe/tasks-vision');
      const fileset = await FilesetResolver.forVisionTasks(WASM_PATH);
      const options = (delegate) => ({
        baseOptions: { modelAssetPath: MODEL_PATH, delegate },
        runningMode: 'VIDEO',
        numFaces: 1,
        outputFaceBlendshapes: true,
        outputFacialTransformationMatrixes: true,
      });
      try {
        return await FaceLandmarker.createFromOptions(fileset, options('GPU'));
      } catch {
        return FaceLandmarker.createFromOptions(fileset, options('CPU'));
      }
    })();
    loading.catch(() => { loading = null; }); // a later interview may try again
  }
  return loading;
};

/**
 * Samples the self-view video at ~SAMPLE_FPS while running (only while REC is on); skips frames while the tab is
 * hidden. stop() returns the answer's summary. onTooSlow() is called (and sampling stops) when detection is too slow.
 */
export function createSampler({ landmarker, video, fps = SAMPLE_FPS, opts = VISUAL_DEFAULTS, onTooSlow = () => {},
  now = () => performance.now(), baseline = null, onFrame = null }) {
  let frames = [];
  let timer = null;
  let spent = 0;
  let detections = 0;
  const tick = () => {
    if (typeof document !== 'undefined' && document.hidden) return; // paused while the tab is hidden
    if (!video || video.readyState < 2) return;
    const t = now();
    let result;
    try { result = landmarker.detectForVideo(video, t); } catch { return; }
    spent += now() - t;
    detections += 1;
    const frame = frameFromResult(result, t, opts);
    frames.push(frame);
    onFrame?.(frame); // the ?visualDebug=1 overlay
    if (detections >= SLOW_CHECK_FRAMES && spent / detections > TOO_SLOW_MS) {
      clearInterval(timer);
      timer = null;
      onTooSlow();
    }
  };
  return {
    start() {
      frames = [];
      if (!timer) timer = setInterval(tick, Math.round(1000 / fps));
    },
    stop() {
      clearInterval(timer);
      timer = null;
      const summary = summarise(frames, opts, baseline);
      frames = [];
      return summary;
    },
    running: () => timer !== null,
    frames: () => [...frames],
  };
}

/**
 * Calibration before question 1: samples CALIBRATION_MS while the candidate sits as they will for the interview and
 * looks at the screen → the baseline head pose and gaze, or null when no face was seen (absolute limits are used).
 */
export const calibrate = (landmarker, video, ms = CALIBRATION_MS) => new Promise((resolve) => {
  const run = createSampler({ landmarker, video });
  run.start();
  setTimeout(() => {
    const frames = run.frames();
    run.stop();
    resolve(baselineFrom(frames)); // null with fewer than 8 frames with a face → absolute limits
  }, ms);
});
