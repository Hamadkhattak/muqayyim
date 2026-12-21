// Module 8 Phase 4: the browser voice layer of the video interview — browser APIs only, no dependencies:
// speechSynthesis (the interviewer's voice), SpeechRecognition (the candidate's answer → text, in the browser's own
// speech service) and getUserMedia (the self-view camera). Video is never recorded, uploaded or stored; only the
// recognised text is sent. Nothing here logs answer text.

export const MUTE_KEY = 'interview.voiceMuted';

const win = () => (typeof window === 'undefined' ? {} : window);
const Recognition = () => win().SpeechRecognition || win().webkitSpeechRecognition;

/** What the browser supports: speech recognition, speech synthesis and the camera API. */
export const voiceSupport = () => ({
  recognition: typeof Recognition() === 'function',
  synthesis: !!win().speechSynthesis && typeof win().SpeechSynthesisUtterance === 'function',
  camera: !!win().navigator?.mediaDevices?.getUserMedia,
});

export const voiceSupported = () => {
  const s = voiceSupport();
  return s.recognition && s.synthesis && s.camera;
};

export const isMuted = () => {
  try { return win().localStorage?.getItem(MUTE_KEY) === 'true'; } catch { return false; }
};
export const setMutedPref = (muted) => {
  try { win().localStorage?.setItem(MUTE_KEY, muted ? 'true' : 'false'); } catch { /* private mode */ }
};

export const VOICE_KEY = 'interview.voiceName';
export const SAMPLE_SENTENCE = "Hi, I'll be your interviewer today. Let's start whenever you're ready.";

const isEnglish = (v) => /^en([-_]|$)/i.test(v?.lang || '');

/** The English voices, best first (the setup page lists them). */
export const englishVoices = (voices) => [...(voices || [])].filter(isEnglish).sort((a, b) => rank(a) - rank(b));

/** Lower is better: Edge neural voices ("Natural" / "Online"), then Google voices, then en-US / en-GB, then any English. */
function rank(v) {
  if (/natural|online/i.test(v.name)) return 0;
  if (/google/i.test(v.name)) return 1;
  if (/^en[-_](us|gb)$/i.test(v.lang)) return 2;
  return 3;
}

/** The voice to use: the remembered one when available, else the best English voice, else the default (null). */
export const pickVoice = (voices, preferredName) => {
  const list = voices || [];
  const chosen = preferredName && list.find((v) => v.name === preferredName);
  return chosen || englishVoices(list)[0] || list.find((v) => v.default) || null;
};

export const storedVoiceName = () => {
  try { return win().localStorage?.getItem(VOICE_KEY) || null; } catch { return null; }
};
export const storeVoiceName = (name) => {
  try { win().localStorage?.setItem(VOICE_KEY, name || ''); } catch { /* private mode */ }
};

/** The voices, waiting for "voiceschanged" when the browser loads them asynchronously (at most ~1.5 s). */
export const loadVoices = () => new Promise((resolve) => {
  const synth = win().speechSynthesis;
  const now = synth?.getVoices?.() || [];
  if (!synth || now.length) return resolve(now);
  const done = () => { clearTimeout(guard); synth.removeEventListener?.('voiceschanged', done); resolve(synth.getVoices?.() || []); };
  const guard = setTimeout(done, 1500);
  synth.addEventListener?.('voiceschanged', done);
  return undefined;
});

/**
 * The interviewer says one line (resolves when it has been spoken; at once when muted or unsupported). A safety
 * timeout resolves it too, because some browsers never fire "end" for a cancelled or very long utterance.
 */
export const speak = (text, { muted = false } = {}) => new Promise((resolve) => {
  const synth = win().speechSynthesis;
  if (muted || !text || !synth || typeof win().SpeechSynthesisUtterance !== 'function') return resolve();
  const Utterance = win().SpeechSynthesisUtterance;
  const utterance = new Utterance(text);
  const voice = pickVoice(synth.getVoices?.() || [], storedVoiceName());
  utterance.lang = voice?.lang || 'en-US';
  utterance.rate = 1;
  utterance.pitch = 1;
  if (voice) utterance.voice = voice;
  let done = false;
  const finish = () => { if (!done) { done = true; clearTimeout(guard); resolve(); } };
  const guard = setTimeout(finish, Math.max(5000, text.length * 110));
  utterance.onend = finish;
  utterance.onerror = finish;
  synth.speak(utterance);
  return undefined;
});

export const cancelSpeech = () => { try { win().speechSynthesis?.cancel(); } catch { /* not supported */ } };

/** The self-view camera (video only: the microphone is used by speech recognition, not recorded). */
export const openCamera = (audio = false) => win().navigator.mediaDevices.getUserMedia({ video: true, audio });

export const stopStream = (stream) => { stream?.getTracks?.().forEach((track) => track.stop()); };

/**
 * Speech recognition for one answer: continuous, interim results, restarted automatically when the browser stops
 * it on silence. onUpdate({ final, interim }) after every result; onError(code) for a fatal error (not-allowed …).
 * durationSec(): the measured speaking time (first to last recognised speech; 0 without speech).
 */
export function createRecognizer({ onUpdate = () => {}, onError = () => {}, lang = 'en-US' } = {}) {
  const SR = Recognition();
  const rec = new SR();
  rec.continuous = true;
  rec.interimResults = true;
  rec.lang = lang;
  let finals = '';
  let wanted = false;
  let paused = false;
  let firstAt = null;
  let lastAt = null;
  let restarts = 0;
  let startedAt = null;
  const resultTimes = []; // when recognition reported speech (the pause metrics; speech-to-text hides pauses)

  rec.onresult = (event) => {
    let interim = '';
    for (let i = event.resultIndex; i < event.results.length; i += 1) {
      const result = event.results[i];
      const text = result[0]?.transcript || '';
      if (result.isFinal) finals = `${finals} ${text}`.trim();
      else interim = `${interim} ${text}`.trim();
    }
    const at = Date.now();
    resultTimes.push(at);
    firstAt = firstAt ?? at;
    lastAt = at;
    onUpdate({ final: finals, interim });
  };
  rec.onerror = (event) => {
    if (['not-allowed', 'service-not-allowed', 'audio-capture'].includes(event?.error)) {
      wanted = false;
      onError(event.error);
    }
  };
  rec.onend = () => {  // the browser stops on silence: keep listening for the whole answer
    if (wanted && !paused) {
      restarts += 1;
      try { rec.start(); } catch { /* already started */ }
    }
  };

  return {
    start() {
      wanted = true;
      paused = false;
      startedAt = startedAt ?? Date.now();
      try { rec.start(); } catch { /* already started */ }
    },
    pause() { paused = true; try { rec.stop(); } catch { /* not started */ } },
    resume() { if (wanted) { paused = false; try { rec.start(); } catch { /* already started */ } } },
    stop() { wanted = false; try { rec.abort ? rec.abort() : rec.stop(); } catch { /* not started */ } },
    text: () => finals,
    durationSec: () => (firstAt !== null && lastAt !== null ? Math.max(1, Math.round((lastAt - firstAt) / 100) / 10) : 0),
    restarts: () => restarts,
    timing: () => ({ startedAt, resultTimes: [...resultTimes] }),
  };
}
