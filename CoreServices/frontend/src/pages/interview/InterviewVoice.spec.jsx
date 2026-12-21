import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Module 8 Phase 4: video mode with a spoken interviewer — getUserMedia, SpeechRecognition and speechSynthesis are
// mocked (browser APIs only; nothing is recorded).

vi.mock('../../components/Navbar.jsx', () => ({ default: () => <nav data-testid="navbar" /> }));
vi.mock('../../components/ai/AiConsentCard.jsx', () => ({ default: () => <div data-testid="consent-card" /> }));
vi.mock('../../services/aiService.js', () => ({ aiService: { getConsent: vi.fn() } }));
vi.mock('../../services/interviewService.js', () => ({
  interviewService: {
    roles: vi.fn(), list: vi.fn(), create: vi.fn(), get: vi.fn(), remove: vi.fn(), prepareTurn: vi.fn(),
    startTurn: vi.fn(), answerTurn: vi.fn(), complete: vi.fn(), abandon: vi.fn(),
  },
}));

vi.mock('./visual/faceAnalyzer.js', () => ({
  visualEnabled: () => localStorage.getItem('interview.visualAnalysis') !== 'false',
  setVisualEnabled: (on) => localStorage.setItem('interview.visualAnalysis', on ? 'true' : 'false'),
  loadFaceLandmarker: vi.fn(),
  createSampler: vi.fn(),
  calibrate: vi.fn(),
}));

const { aiService } = await import('../../services/aiService.js');
const faceAnalyzer = await import('./visual/faceAnalyzer.js');
const { interviewService } = await import('../../services/interviewService.js');
const { default: InterviewPage } = await import('./InterviewPage.jsx');
const { default: InterviewRoomPage } = await import('./InterviewRoomPage.jsx');

// ── browser API mocks ────────────────────────────────────────────────────────
let recognizers = [];
class FakeRecognition {
  constructor() { this.starts = 0; this.running = false; recognizers.push(this); }
  start() { this.starts += 1; this.running = true; }
  stop() { this.running = false; }
  abort() { this.running = false; }
}
const say = (rec, final, interim = '') => act(() => rec.onresult({
  resultIndex: 0,
  results: [...(final ? [Object.assign([{ transcript: final }], { isFinal: true })] : []),
    ...(interim ? [Object.assign([{ transcript: interim }], { isFinal: false })] : [])],
}));
const liveRecognizer = () => recognizers.filter((r) => r.running).at(-1);

let spoken = [];
let pendingUtterances = [];
let autoEnd = true;
let voices = [{ lang: 'en-US', default: true, name: 'English' }];
let voicesChanged = null;
const synth = {
  speak: vi.fn((u) => { spoken.push(u.text); if (autoEnd) setTimeout(() => u.onend?.(), 0); else pendingUtterances.push(u); }),
  cancel: vi.fn(() => { const p = pendingUtterances; pendingUtterances = []; p.forEach((u) => u.onend?.()); }),
  getVoices: () => voices,
  addEventListener: (name, fn) => { if (name === 'voiceschanged') voicesChanged = fn; },
  removeEventListener: () => {},
};
const SUMMARY = { facePresentPct: 95, attentionOnScreenPct: 72, uprightCenteredPct: 81, headStability: 88, blinkRatePerMin: 14,
  framesAnalysed: 40, calibrated: true };
const BASELINE = { yaw: 2, pitch: -8, roll: 1, frames: 15, gaze: { eyeLookInLeft: 0.1, eyeLookOutLeft: 0, eyeLookUpLeft: 0,
  eyeLookDownLeft: 0.55, eyeLookInRight: 0, eyeLookOutRight: 0.1, eyeLookUpRight: 0, eyeLookDownRight: 0.55 } };
const frameAt = (yaw, pitch, down = 0.56) => ({ t: 0, face: true, yaw, pitch, roll: 1, gaze: down, closed: false,
  gazeScores: { ...BASELINE.gaze, eyeLookDownLeft: down, eyeLookDownRight: down }, box: { cx: 0.5, cy: 0.5, height: 0.4 } });
const SPEECH_METRICS = { longPauseCount: expect.any(Number), longPausesPerMin: expect.any(Number),
  silenceRatio: expect.any(Number), answerSec: expect.any(Number) };
let sampler;
const finishSpeaking = () => act(async () => { const u = pendingUtterances.shift(); u?.onend?.(); });

let track;
let getUserMedia;
const installBrowser = ({ recognition = true, synthesis = true, camera = 'ok' } = {}) => {
  track = { stop: vi.fn() };
  getUserMedia = vi.fn(async () => {
    if (camera === 'denied') throw Object.assign(new Error('denied'), { name: 'NotAllowedError' });
    return { getTracks: () => [track] };
  });
  Object.defineProperty(window.navigator, 'mediaDevices', { value: { getUserMedia }, configurable: true });
  window.SpeechRecognition = recognition ? FakeRecognition : undefined;
  window.webkitSpeechRecognition = undefined;
  window.speechSynthesis = synthesis ? synth : undefined;
  window.SpeechSynthesisUtterance = synthesis ? class { constructor(text) { this.text = text; } } : undefined;
};

// ── fixtures ─────────────────────────────────────────────────────────────────
const CATS = ['behavioural', 'technical', 'technical', 'technical', 'problem_solving', 'problem_solving', 'behavioural'];
const mainTurn = (idx, extra = {}) => ({ t: 0, kind: 'main', prompt: `Question text ${idx + 1}`, timeLimitSec: 120,
  startedAt: null, remainingSec: null, answer: null, ...extra });
const question = (idx, over = {}) => ({ idx, category: CATS[idx], text: `Question text ${idx + 1}`, timeLimitSec: 120,
  status: 'open', evalStatus: null, transition: null, turns: [mainTurn(idx)], ...over });
const session = (over = {}) => ({
  id: 's1', roleId: 'curated:fe', roleTitle: 'Frontend Developer', difficulty: 'medium', mode: 'video', status: 'in_progress',
  createdAt: '2026-12-04T09:59:00Z', overall: null, report: null, current: { qIdx: 0, turn: 0 },
  questions: CATS.map((_, idx) => question(idx)), config: { blockPaste: false }, ...over,
});
const OPTIONS = { roles: [{ roleId: 'curated:fe', title: 'Frontend Developer', requirements: ['React'] }],
  modes: ['text', 'video'], questionCount: 7, timeLimitSec: 120 };

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/interview" element={<InterviewPage />} />
      <Route path="/interview/session/:id" element={<InterviewRoomPage />} />
      <Route path="/elsewhere" element={<p data-testid="elsewhere">elsewhere</p>} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  recognizers = [];
  spoken = [];
  pendingUtterances = [];
  autoEnd = true;
  localStorage.clear();
  installBrowser();
  voices = [{ lang: 'en-US', default: true, name: 'English' }];
  voicesChanged = null;
  sampler = { start: vi.fn(), stop: vi.fn(() => SUMMARY), running: () => false };
  faceAnalyzer.loadFaceLandmarker.mockRejectedValue(new Error('no model')); // default: visual analysis unavailable
  faceAnalyzer.createSampler.mockImplementation(() => sampler);
  faceAnalyzer.calibrate.mockResolvedValue(BASELINE);
  aiService.getConsent.mockResolvedValue({ granted: true });
  interviewService.roles.mockResolvedValue(OPTIONS);
  interviewService.list.mockResolvedValue([]);
  interviewService.get.mockResolvedValue(session());
  interviewService.prepareTurn.mockImplementation(async (_id, idx, t) => ({ question: question(idx), turn: mainTurn(idx, { t }) }));
  interviewService.startTurn.mockImplementation(async (_id, idx, t) => ({
    question: question(idx), turn: mainTurn(idx, { t, startedAt: new Date().toISOString(), remainingSec: 120 }) }));
  interviewService.answerTurn.mockImplementation(async (_id, idx) => ({ next: 'question', transition: `Okay ${idx}.`, qIdx: idx + 1, turn: 0 }));
});
afterEach(() => cleanup());

const listening = async () => {
  await waitFor(() => expect(screen.getByTestId('rec-indicator')).toBeTruthy());
  return liveRecognizer();
};

// ── setup page ───────────────────────────────────────────────────────────────
describe('setup: video mode', () => {
  test('camera + microphone granted: a self-view preview, the privacy notice, and a video interview is created', async () => {
    interviewService.create.mockResolvedValue(session());
    renderAt('/interview');
    fireEvent.click(await screen.findByLabelText('Video (spoken interview)'));
    expect(await screen.findByTestId('video-preview')).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: true });
    expect(screen.getByTestId('video-notice').textContent).toBe("Your camera is shown only to you and is never recorded. Your spoken "
      + "answers are converted to text by your browser's speech service; only the text is sent for evaluation.");
    fireEvent.click(screen.getByRole('button', { name: 'Start interview' }));
    await waitFor(() => expect(interviewService.create).toHaveBeenCalledWith({ roleId: 'curated:fe', mode: 'video' }));
    expect(track.stop).toHaveBeenCalled(); // the preview is released (the room opens its own camera)
  });

  test('permission denied → the message and a Text mode fallback', async () => {
    installBrowser({ camera: 'denied' });
    renderAt('/interview');
    fireEvent.click(await screen.findByLabelText('Video (spoken interview)'));
    const box = await screen.findByTestId('video-unavailable');
    expect(box.textContent).toMatch('Voice interviews need Chrome or Edge and microphone access');
    expect(screen.getByRole('button', { name: 'Start interview' }).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: 'Use Text mode instead' }));
    expect(screen.getByLabelText('Text').checked).toBe(true);
    expect(screen.getByRole('button', { name: 'Start interview' }).disabled).toBe(false);
  });

  test('a browser without speech recognition gets the message without asking for the camera', async () => {
    installBrowser({ recognition: false });
    renderAt('/interview');
    fireEvent.click(await screen.findByLabelText('Video (spoken interview)'));
    expect((await screen.findByTestId('video-unavailable')).textContent).toMatch('need Chrome or Edge');
    expect(getUserMedia).not.toHaveBeenCalled();
  });
});

// ── the room ─────────────────────────────────────────────────────────────────
describe('room: spoken interviewer and voice answers', () => {
  test('the timer starts only after the interviewer has spoken the opening and the question', async () => {
    autoEnd = false;
    renderAt('/interview/session/s1');
    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(spoken[0]).toMatch("Hi, I'll be interviewing you for the Frontend Developer role today.");
    expect(interviewService.prepareTurn).toHaveBeenCalledWith('s1', 0, 0);
    expect(screen.getByTestId('interviewer-speaking')).toBeTruthy();
    await finishSpeaking();
    await waitFor(() => expect(spoken).toEqual([expect.any(String), 'Question text 1']));
    expect(interviewService.startTurn).not.toHaveBeenCalled(); // still speaking the question
    expect(screen.queryByTestId('timer')).toBeNull();
    await finishSpeaking();
    await waitFor(() => expect(interviewService.startTurn).toHaveBeenCalledWith('s1', 0, 0));
    expect((await screen.findByTestId('timer')).textContent).toMatch('02:00');
    expect(screen.getByTestId('bubble-question').textContent).toBe('Question text 1'); // captions in the chat
    expect(screen.getByTestId('self-view')).toBeTruthy();
    expect(getUserMedia).toHaveBeenCalledWith({ video: true, audio: false });
  });

  test('the final transcript is submitted as speech with the measured speaking time; the transition is spoken next', async () => {
    renderAt('/interview/session/s1');
    const rec = await listening();
    await say(rec, '', 'I would');
    expect(screen.getByTestId('live-transcript').textContent).toMatch('I would');
    await say(rec, 'I would use an index');
    fireEvent.click(screen.getByTestId('done'));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0,
      { text: 'I would use an index', source: 'speech', skipped: false, durationSec: expect.any(Number), speechMetrics: SPEECH_METRICS }));
    expect(interviewService.answerTurn.mock.calls[0][3].durationSec).toBeGreaterThan(0);
    expect(interviewService.answerTurn.mock.calls[0][3].speechMetrics.answerSec).toBeGreaterThanOrEqual(0);
    await waitFor(() => expect(spoken).toContain('Okay 0.'));
    expect(spoken.indexOf('Okay 0.')).toBeLessThan(spoken.indexOf('Question text 2'));
  });

  test('an empty transcript is sent as an empty (skipped) answer', async () => {
    renderAt('/interview/session/s1');
    await listening();
    fireEvent.click(screen.getByTestId('done'));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0, { text: '', source: 'speech', skipped: true }));
  });

  test('recognition restarts automatically when the browser stops it on silence', async () => {
    renderAt('/interview/session/s1');
    const rec = await listening();
    expect(rec.starts).toBe(1);
    await act(async () => { rec.running = false; rec.onend(); });
    expect(rec.starts).toBe(2);
    await say(rec, 'still answering');
    expect(screen.getByTestId('live-transcript').textContent).toMatch('still answering');
  });

  test('"Type instead" lets the candidate type this one answer (source text)', async () => {
    renderAt('/interview/session/s1');
    const rec = await listening();
    fireEvent.click(screen.getByTestId('type-instead'));
    expect(rec.running).toBe(false);
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Typed because the mic failed' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0,
      { text: 'Typed because the mic failed', source: 'text', skipped: false }));
    await waitFor(() => expect(screen.getByTestId('rec-indicator')).toBeTruthy()); // the next answer is spoken again
  });

  test('leaving the room releases the camera, the microphone and the speech', async () => {
    const view = renderAt('/interview/session/s1');
    const rec = await listening();
    view.unmount();
    expect(track.stop).toHaveBeenCalled();
    expect(rec.running).toBe(false);
    expect(synth.cancel).toHaveBeenCalled();
  });

  test('ending the interview releases them too', async () => {
    interviewService.abandon.mockResolvedValue(session({ status: 'abandoned' }));
    renderAt('/interview/session/s1');
    await listening();
    fireEvent.click(screen.getByRole('button', { name: 'End interview' }));
    fireEvent.click(screen.getAllByRole('button', { name: 'End interview' }).at(-1));
    await waitFor(() => expect(interviewService.abandon).toHaveBeenCalled());
    expect(track.stop).toHaveBeenCalled();
  });

  test('the mute toggle silences the interviewer and is remembered', async () => {
    renderAt('/interview/session/s1');
    await listening();
    const before = spoken.length;
    fireEvent.click(screen.getByTestId('mute-toggle'));
    expect(localStorage.getItem('interview.voiceMuted')).toBe('true');
    expect(synth.cancel).toHaveBeenCalled();
    expect(screen.getByTestId('mute-toggle').getAttribute('aria-pressed')).toBe('true');
    await say(liveRecognizer(), 'my answer');
    fireEvent.click(screen.getByTestId('done'));
    await waitFor(() => expect(interviewService.startTurn).toHaveBeenCalledWith('s1', 1, 0)); // not blocked by speech
    expect(spoken).toHaveLength(before); // nothing more was spoken
    cleanup();
    renderAt('/interview/session/s1');
    expect((await screen.findByTestId('mute-toggle')).getAttribute('aria-pressed')).toBe('true');
  });

  test('"Repeat question" pauses listening while the question is spoken again', async () => {
    renderAt('/interview/session/s1');
    const rec = await listening();
    autoEnd = false;
    fireEvent.click(screen.getByTestId('repeat-question'));
    expect(rec.running).toBe(false);
    expect(spoken.at(-1)).toBe('Question text 1');
    await finishSpeaking();
    await waitFor(() => expect(rec.running).toBe(true));
  });

  test('a video interview in a browser without voice falls back to typing', async () => {
    installBrowser({ recognition: false });
    renderAt('/interview/session/s1');
    expect((await screen.findByTestId('voice-missing')).textContent).toMatch('type your answers');
    await waitFor(() => expect(screen.getByLabelText('Your answer')).toBeTruthy());
    expect(interviewService.prepareTurn).not.toHaveBeenCalled();
  });
});


// ── Phase 4 polish + Phase 5 ──────────────────────────────────────────────────
describe('setup: voice choice and visual analysis', () => {
  test('the best English voice is preselected (Edge "Natural" first), voices may load later, and the choice is remembered', async () => {
    voices = [];
    renderAt('/interview');
    fireEvent.click(await screen.findByLabelText('Video (spoken interview)'));
    await screen.findByTestId('video-preview');
    voices = [{ name: 'Microsoft David', lang: 'en-US' }, { name: 'Google UK English Female', lang: 'en-GB' },
      { name: 'Microsoft Aria Online (Natural) - English (United States)', lang: 'en-US' }, { name: 'Anna', lang: 'de-DE' }];
    await act(async () => voicesChanged?.());
    const picker = await screen.findByTestId('voice-picker');
    await waitFor(() => expect(picker.value).toBe('Microsoft Aria Online (Natural) - English (United States)'));
    expect([...picker.options].map((o) => o.value)).toEqual([
      'Microsoft Aria Online (Natural) - English (United States)', 'Google UK English Female', 'Microsoft David']); // no German
    fireEvent.change(picker, { target: { value: 'Google UK English Female' } });
    expect(localStorage.getItem('interview.voiceName')).toBe('Google UK English Female');
    fireEvent.click(screen.getByTestId('test-voice'));
    expect(spoken.at(-1)).toMatch("I'll be your interviewer today");
    expect(synth.speak.mock.calls.at(-1)[0].voice.name).toBe('Google UK English Female');
    expect(synth.speak.mock.calls.at(-1)[0].rate).toBe(1);
    expect(synth.speak.mock.calls.at(-1)[0].pitch).toBe(1);
    expect(screen.getByText('For the most natural voice, use Microsoft Edge.')).toBeTruthy();
  });

  test('Module 10 batch 2: voice mode off → no Video option; camera presence off → no Visual analysis toggle', async () => {
    interviewService.roles.mockResolvedValue({ ...OPTIONS, modes: ['text'] });
    renderAt('/interview');
    await screen.findByLabelText('Text');
    expect(screen.queryByLabelText('Video (spoken interview)')).toBeNull();
    cleanup();
    interviewService.roles.mockResolvedValue({ ...OPTIONS, config: { blockPaste: false, cameraPresence: false } });
    renderAt('/interview');
    fireEvent.click(await screen.findByLabelText('Video (spoken interview)'));
    await screen.findByTestId('voice-picker'); // the camera check is done (the toggle would be next to it)
    expect(screen.queryByTestId('visual-toggle')).toBeNull();
  });

  test('the "Visual analysis" toggle is on by default and remembered', async () => {
    renderAt('/interview');
    fireEvent.click(await screen.findByLabelText('Video (spoken interview)'));
    const toggle = await screen.findByTestId('visual-toggle');
    expect(toggle.checked).toBe(true);
    expect(screen.getByText(/analysed on your device; video is never uploaded/)).toBeTruthy();
    fireEvent.click(toggle);
    expect(localStorage.getItem('interview.visualAnalysis')).toBe('false');
  });
});

describe('room: self-view and on-device visual analysis', () => {
  test('the self-view starts top-right in the conversation area, can be minimised, and both are remembered', async () => {
    renderAt('/interview/session/s1');
    const box = await screen.findByTestId('self-view-box');
    expect(box.dataset.corner).toBe('tr');
    expect(screen.getByTestId('conversation-area').contains(box)).toBe(true); // not near the answer controls
    expect(screen.getByTestId('voice-controls').contains(box)).toBe(false);
    fireEvent.click(screen.getByTestId('self-view-toggle'));
    expect(box.dataset.minimised).toBe('true');
    expect(screen.getByTestId('self-view')).toBeTruthy(); // still playing (tiny) for the analysis
    expect(JSON.parse(localStorage.getItem('interview.selfView'))).toEqual({ corner: 'tr', minimised: true });
  });

  test('dragging snaps the self-view to the nearest corner and remembers it', async () => {
    const rect = vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function rectOf() {
      if (this.dataset?.testid === 'self-view-box') return { left: 464, top: 8, width: 128, height: 96, right: 592, bottom: 104 };
      return { left: 0, top: 0, width: 600, height: 400, right: 600, bottom: 400 };
    });
    renderAt('/interview/session/s1');
    const box = await screen.findByTestId('self-view-box');
    // jsdom has no PointerEvent: pointer events with coordinates, dispatched as mouse-style events
    const pointer = (type, clientX, clientY) => act(() => {
      box.dispatchEvent(new MouseEvent(type, { clientX, clientY, bubbles: true }));
    });
    await pointer('pointerdown', 500, 30);
    await pointer('pointermove', 60, 340);
    await pointer('pointerup', 60, 340);
    expect(box.dataset.corner).toBe('bl');
    expect(JSON.parse(localStorage.getItem('interview.selfView')).corner).toBe('bl');
    rect.mockRestore();
    cleanup();
    renderAt('/interview/session/s1');
    expect((await screen.findByTestId('self-view-box')).dataset.corner).toBe('bl');
  });

  test('detection runs only while REC is on and the answer carries the visual numbers', async () => {
    faceAnalyzer.loadFaceLandmarker.mockResolvedValue({ detectForVideo: vi.fn() });
    autoEnd = false;
    renderAt('/interview/session/s1');
    await waitFor(() => expect(spoken).toHaveLength(1));
    expect(faceAnalyzer.createSampler).not.toHaveBeenCalled(); // the interviewer is speaking: no REC, no detection
    await finishSpeaking();
    await waitFor(() => expect(spoken).toHaveLength(2));
    await finishSpeaking();
    const rec = await listening();
    await waitFor(() => expect(sampler.start).toHaveBeenCalledTimes(1));
    expect(faceAnalyzer.createSampler.mock.calls[0][0].video).toBe(screen.getByTestId('self-view'));
    await say(rec, 'I would use an index');
    fireEvent.click(screen.getByTestId('done'));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0, {
      text: 'I would use an index', source: 'speech', skipped: false, durationSec: expect.any(Number), visualMetrics: SUMMARY,
      speechMetrics: SPEECH_METRICS }));
    expect(faceAnalyzer.createSampler.mock.calls[0][0].baseline).toEqual(BASELINE); // attention relative to the calibration
    expect(sampler.stop).toHaveBeenCalled();
    expect(screen.queryByTestId('visual-unavailable')).toBeNull();
  });

  test('if the model cannot load, the interview continues without visual metrics', async () => {
    renderAt('/interview/session/s1');
    expect((await screen.findByTestId('visual-unavailable')).textContent).toMatch('Visual analysis unavailable');
    const rec = await listening();
    await say(rec, 'An answer');
    fireEvent.click(screen.getByTestId('done'));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenCalled());
    expect(interviewService.answerTurn.mock.calls[0][3].visualMetrics).toBeUndefined();
    expect(faceAnalyzer.createSampler).not.toHaveBeenCalled();
  });

  test('Module 10 batch 2: camera presence off on the Configuration page → nothing is loaded, no visual numbers', async () => {
    faceAnalyzer.loadFaceLandmarker.mockResolvedValue({ detectForVideo: vi.fn() });
    interviewService.get.mockResolvedValue(session({ config: { blockPaste: false, cameraPresence: false } }));
    renderAt('/interview/session/s1');
    await listening();
    expect(faceAnalyzer.loadFaceLandmarker).not.toHaveBeenCalled();
    expect(screen.queryByTestId('visual-unavailable')).toBeNull();
  });

  test('with "Visual analysis" switched off nothing is loaded', async () => {
    localStorage.setItem('interview.visualAnalysis', 'false');
    renderAt('/interview/session/s1');
    await listening();
    expect(faceAnalyzer.loadFaceLandmarker).not.toHaveBeenCalled();
    expect(screen.queryByTestId('visual-unavailable')).toBeNull();
  });
});


describe('room: calibration before question 1', () => {
  test('a 3-second calibration step runs before the interviewer speaks; its baseline is used for every answer', async () => {
    faceAnalyzer.loadFaceLandmarker.mockResolvedValue({ detectForVideo: vi.fn() });
    let finishCalibration;
    faceAnalyzer.calibrate.mockImplementation(() => new Promise((resolve) => { finishCalibration = resolve; }));
    renderAt('/interview/session/s1');
    expect((await screen.findByTestId('calibration')).textContent).toMatch('Sit as you will for the interview and look at the question on the screen');
    expect(spoken).toHaveLength(0); // the opening waits for the calibration
    expect(faceAnalyzer.calibrate.mock.calls[0][1]).toBe(screen.getByTestId('self-view'));
    await act(async () => finishCalibration(BASELINE));
    await listening();
    expect(screen.queryByTestId('calibration')).toBeNull();
    expect(spoken[0]).toMatch("Hi, I'll be interviewing you");
    await waitFor(() => expect(faceAnalyzer.createSampler).toHaveBeenCalled());
    expect(faceAnalyzer.createSampler.mock.calls[0][0].baseline).toEqual(BASELINE);
    expect(faceAnalyzer.calibrate).toHaveBeenCalledTimes(1);
  });

  test('no face during calibration → no baseline (absolute limits)', async () => {
    faceAnalyzer.loadFaceLandmarker.mockResolvedValue({ detectForVideo: vi.fn() });
    faceAnalyzer.calibrate.mockResolvedValue(null);
    renderAt('/interview/session/s1');
    await listening();
    await waitFor(() => expect(faceAnalyzer.createSampler).toHaveBeenCalled());
    expect(faceAnalyzer.createSampler.mock.calls[0][0].baseline).toBeNull();
  });

  test('a resumed interview (not at question 1) skips the calibration', async () => {
    faceAnalyzer.loadFaceLandmarker.mockResolvedValue({ detectForVideo: vi.fn() });
    interviewService.get.mockResolvedValue(session({ current: { qIdx: 2, turn: 0 } }));
    renderAt('/interview/session/s1');
    await listening();
    expect(faceAnalyzer.calibrate).not.toHaveBeenCalled();
  });
});


describe('room: ?visualDebug=1 overlay', () => {
  test('shows live pose, baseline and ON SCREEN / LOOKING AWAY only with ?visualDebug=1', async () => {
    faceAnalyzer.loadFaceLandmarker.mockResolvedValue({ detectForVideo: vi.fn() });
    renderAt('/interview/session/s1?visualDebug=1');
    await listening();
    await waitFor(() => expect(faceAnalyzer.createSampler).toHaveBeenCalled());
    const { onFrame } = faceAnalyzer.createSampler.mock.calls.at(-1)[0];
    expect(typeof onFrame).toBe('function');
    await act(async () => onFrame(frameAt(3, -7)));
    const panel = screen.getByTestId('visual-debug');
    expect(screen.getByTestId('visual-debug-status').textContent).toBe('ON SCREEN');
    expect(panel.textContent).toMatch('yaw 3.0° pitch -7.0° roll 1.0°');
    expect(panel.textContent).toMatch('baseline 2.0° / -8.0° / 1.0°');
    expect(panel.textContent).toMatch('upright & centred');
    await act(async () => onFrame(frameAt(35, -7))); // head turned
    expect(screen.getByTestId('visual-debug-status').textContent).toBe('LOOKING AWAY');
    await act(async () => onFrame(frameAt(3, -7, 0.99))); // eyes down at a phone
    expect(screen.getByTestId('visual-debug-status').textContent).toBe('LOOKING AWAY');
    expect(screen.getByTestId('visual-debug').textContent).toMatch('gaze off');
  });

  test('is never shown without the parameter', async () => {
    faceAnalyzer.loadFaceLandmarker.mockResolvedValue({ detectForVideo: vi.fn() });
    renderAt('/interview/session/s1');
    await listening();
    await waitFor(() => expect(faceAnalyzer.createSampler).toHaveBeenCalled());
    expect(faceAnalyzer.createSampler.mock.calls.at(-1)[0].onFrame).toBeNull();
    expect(screen.queryByTestId('visual-debug')).toBeNull();
  });
});
