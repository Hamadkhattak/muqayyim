import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Compass, Loader2, Play, Trash2 } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import { interviewService } from '../../services/interviewService.js';
import InterviewShell, { ConfirmDialog, isConsentError, useAiConsent } from './InterviewShell.jsx';
import { STATUS_LABELS, errorMessage, formatDate } from './interviewRules.js';
import InterviewHistoryChart, { pointsFromSessions } from '../../components/interview/InterviewHistoryChart.jsx';
import {
  SAMPLE_SENTENCE, englishVoices, loadVoices, openCamera, pickVoice, speak, stopStream, storeVoiceName, storedVoiceName,
  voiceSupported,
} from './voice.js';
import { setVisualEnabled, visualEnabled } from './visual/faceAnalyzer.js';

export const VOICE_UNAVAILABLE = 'Voice interviews need Chrome or Edge and microphone access.';
export const VIDEO_NOTICE = "Your camera is shown only to you and is never recorded. Your spoken answers are converted to text by "
  + "your browser's speech service; only the text is sent for evaluation.";

// Module 8 Phase 3: /interview — set up a mock interview for one of the user's selected careers (Career Matches →
// "Select this career", still in the matches; the Role Assessment rule) and mode (text, or video with a spoken interviewer) — or
// resume the one in progress — and the history of past interviews (open report, delete) with a trend of the completed totals.

const STATUS_VARIANT = { completed: 'advanced', in_progress: 'intermediate', abandoned: 'neutral', expired: 'developing' };
const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : s);

export default function InterviewPage() {
  const { consent, consentChanged, needConsent } = useAiConsent();
  return (
    <InterviewShell title="Mock Interview" consent={consent} consentChanged={consentChanged}
      intro="Practise a short job interview: answer five questions, then get scores and feedback for each answer.">
      <InterviewHome onConsentRequired={needConsent} />
    </InterviewShell>
  );
}

function InterviewHome({ onConsentRequired }) {
  const navigate = useNavigate();
  const [options, setOptions] = useState(null);
  const [history, setHistory] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [choice, setChoice] = useState({ roleId: '', mode: 'text' });
  const [start, setStart] = useState({ busy: false, error: '', resumeId: null });
  // Video mode: the browser must support speech recognition + synthesis and allow camera and microphone. The preview
  // stream is only shown here (never recorded) and is released when leaving video mode, starting or leaving the page.
  const [video, setVideo] = useState({ status: 'idle', error: '' }); // idle | checking | ready | unavailable
  const [voices, setVoices] = useState([]); // English voices, best first
  const [voiceName, setVoiceName] = useState('');
  const [visualOn, setVisualOn] = useState(visualEnabled);
  const preview = useRef(null);
  const previewEl = useRef(null);
  const releasePreview = useCallback(() => { stopStream(preview.current); preview.current = null; }, []);
  useEffect(() => releasePreview, [releasePreview]);

  const chooseMode = async (mode) => {
    setChoice((c) => ({ ...c, mode }));
    if (mode === 'text') {
      releasePreview();
      setVideo({ status: 'idle', error: '' });
      return;
    }
    if (!voiceSupported()) {
      setVideo({ status: 'unavailable', error: VOICE_UNAVAILABLE });
      return;
    }
    setVideo({ status: 'checking', error: '' });
    loadVoices().then((list) => {  // voices may load asynchronously ("voiceschanged")
      setVoices(englishVoices(list));
      setVoiceName(pickVoice(list, storedVoiceName())?.name || '');
    });
    try {
      preview.current = await openCamera(true); // asks for the camera AND the microphone once
      setVideo({ status: 'ready', error: '' });
    } catch {
      releasePreview();
      setVideo({ status: 'unavailable', error: VOICE_UNAVAILABLE });
    }
  };

  useEffect(() => {
    if (video.status === 'ready' && previewEl.current && preview.current) previewEl.current.srcObject = preview.current;
  }, [video.status]);

  const failed = useCallback((err, set) => {
    if (isConsentError(err)) onConsentRequired();
    else set(errorMessage(err));
  }, [onConsentRequired]);

  const loadHistory = useCallback(() => interviewService.list()
    .then((items) => setHistory(items || []))
    .catch((err) => failed(err, setLoadError)), [failed]);

  const loadRoles = useCallback(() => interviewService.roles().then((o) => {
    setOptions(o);
    setChoice((c) => ({ ...c, roleId: (o.roles || []).some((r) => r.roleId === c.roleId) ? c.roleId : o.roles?.[0]?.roleId || '' }));
  }).catch((err) => failed(err, setLoadError)), [failed]);

  useEffect(() => {
    loadRoles();
    loadHistory();
  }, [loadRoles, loadHistory]);

  const running = history?.find((s) => s.status === 'in_progress');

  const begin = async () => {
    if (start.busy || !choice.roleId || (choice.mode === 'video' && video.status !== 'ready')) return;
    releasePreview(); // the room opens its own camera
    setStart({ busy: true, error: '', resumeId: null });
    try {
      const session = await interviewService.create(choice);
      navigate(`/interview/session/${session.id}`);
    } catch (err) {
      if (isConsentError(err)) return onConsentRequired();
      setStart({ busy: false, error: errorMessage(err), resumeId: err.code === 'INTERVIEW_IN_PROGRESS' ? err.data?.id : null });
      if (err.code === 'ROLE_NOT_SELECTED') loadRoles(); // the career was unselected or left the matches meanwhile
    }
    return undefined;
  };

  if (loadError) return <div className="card p-6" role="alert">{loadError}</div>;
  if (!options || !history) return <p className="text-sm text-slate-500" role="status">Loading…</p>;

  const minutes = Math.round((options.timeLimitSec || 120) / 60);
  return (
    <div className="space-y-6">
      {running ? (
        <section className="card p-6 space-y-3" data-testid="resume-card">
          <h2 className="font-semibold text-slate-900">You have an interview in progress</h2>
          <p className="text-sm text-slate-600">
            {running.roleTitle} · started {formatDate(running.createdAt)}. It expires 2 hours after it started.
          </p>
          <Link to={`/interview/session/${running.id}`} className="btn-primary text-sm inline-flex items-center gap-1">
            <Play className="w-4 h-4" aria-hidden="true" /> Resume interview
          </Link>
        </section>
      ) : options.roles.length === 0 ? (
        <section className="card p-6 space-y-3" data-testid="no-roles">
          <h2 className="font-semibold text-slate-900">Start a new interview</h2>
          <p className="text-sm text-slate-600">Select a career in Career Matches to practise interviews for it.</p>
          <Link to="/career-matches" className="btn-primary text-sm inline-flex items-center gap-1">
            <Compass className="w-4 h-4" aria-hidden="true" /> Go to Career Matches
          </Link>
        </section>
      ) : (
        <section className="card p-6 space-y-5" aria-labelledby="setup-title" data-testid="setup">
          <h2 id="setup-title" className="font-semibold text-slate-900">Start a new interview</h2>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700">Career (your selected careers)</legend>
            <div className="grid sm:grid-cols-2 gap-2">
              {options.roles.map((r) => (
                <button key={r.roleId} type="button" aria-pressed={choice.roleId === r.roleId} data-testid="role-card"
                  onClick={() => setChoice((c) => ({ ...c, roleId: r.roleId }))}
                  className={`rounded-xl border p-3 text-left space-y-1 ${choice.roleId === r.roleId
                    ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 bg-white hover:border-slate-300'}`}>
                  <span className={`block text-sm font-medium ${choice.roleId === r.roleId ? 'text-indigo-800' : 'text-slate-900'}`}>{r.title}</span>
                  {r.requirements?.length > 0 && (
                    <span className="block text-xs text-slate-500">
                      {r.requirements.slice(0, 4).join(' · ')}{r.requirements.length > 4 ? ` · +${r.requirements.length - 4} more` : ''}
                    </span>
                  )}
                </button>
              ))}
            </div>
          </fieldset>

          <fieldset className="space-y-2">
            <legend className="text-sm font-medium text-slate-700">Mode</legend>
            <div className="flex flex-wrap gap-2">
              <label className={`rounded-lg border px-3 py-1.5 text-sm cursor-pointer ${choice.mode === 'text'
                ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-700'}`}>
                <input type="radio" name="mode" value="text" checked={choice.mode === 'text'} className="sr-only"
                  onChange={() => setChoice((c) => ({ ...c, mode: 'text' }))} />
                Text
              </label>
              {/* Module 10 batch 2: voice mode can be switched off on the admin Configuration page */}
              {(options.modes || ['text', 'video']).includes('video') && (
                <label className={`rounded-lg border px-3 py-1.5 text-sm cursor-pointer ${choice.mode === 'video'
                  ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-slate-200 text-slate-700'}`}>
                  <input type="radio" name="mode" value="video" checked={choice.mode === 'video'} className="sr-only"
                    onChange={() => chooseMode('video')} />
                  Video (spoken interview)
                </label>
              )}
            </div>
            {choice.mode === 'video' && (
              <div className="space-y-2" data-testid="video-setup">
                {video.status === 'checking' && <p className="text-sm text-slate-600" role="status">Checking your camera and microphone…</p>}
                {video.status === 'unavailable' && (
                  <div className="text-sm text-amber-800 space-y-1" role="alert" data-testid="video-unavailable">
                    <p>{video.error}</p>
                    <button type="button" className="underline" onClick={() => chooseMode('text')}>Use Text mode instead</button>
                  </div>
                )}
                {video.status === 'ready' && (
                  <video ref={previewEl} autoPlay muted playsInline className="w-40 rounded-lg border border-slate-200 bg-slate-900"
                    data-testid="video-preview" aria-label="Your camera preview" />
                )}
                {video.status === 'ready' && (
                  <div className="space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <label htmlFor="interviewer-voice" className="text-sm text-slate-700">Interviewer voice</label>
                      <select id="interviewer-voice" className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={voiceName}
                        onChange={(e) => { setVoiceName(e.target.value); storeVoiceName(e.target.value); }} data-testid="voice-picker">
                        {voices.length === 0 && <option value="">Browser default</option>}
                        {voices.map((v) => <option key={v.name} value={v.name}>{v.name} ({v.lang})</option>)}
                      </select>
                      <button type="button" className="btn-secondary text-sm" data-testid="test-voice"
                        onClick={() => { storeVoiceName(voiceName); speak(SAMPLE_SENTENCE); }}>
                        Test voice
                      </button>
                    </div>
                    <p className="text-xs text-slate-500">For the most natural voice, use Microsoft Edge.</p>
                    {options.config?.cameraPresence !== false && ( // off on the Configuration page → no visual analysis
                      <label className="flex items-center gap-2 text-sm text-slate-700">
                        <input type="checkbox" checked={visualOn} data-testid="visual-toggle"
                          onChange={(e) => { setVisualOn(e.target.checked); setVisualEnabled(e.target.checked); }} />
                        Visual analysis
                        <span className="text-xs text-slate-500">— analysed on your device; video is never uploaded.</span>
                      </label>
                    )}
                  </div>
                )}
                <p className="text-xs text-slate-500" data-testid="video-notice">{VIDEO_NOTICE}</p>
              </div>
            )}
          </fieldset>

          <p className="text-sm text-slate-600" data-testid="setup-notice">
            {options.questionCount || 7} questions · about {minutes} minutes each · answers are evaluated by AI
          </p>
          <p className="text-xs text-slate-500">
            Like a real interviewer, the AI may ask a short follow-up when an answer needs more depth.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className="btn-primary text-sm" onClick={begin} disabled={start.busy || !choice.roleId || (choice.mode === 'video' && video.status !== 'ready')}>
              {start.busy ? 'Preparing…' : 'Start interview'}
            </button>
            {start.busy && (
              <span className="text-sm text-slate-600 flex items-center gap-2" role="status">
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Preparing your questions… this can take up to a minute
              </span>
            )}
          </div>
          {start.error && (
            <div className="text-sm text-red-700 space-y-1" role="alert" data-testid="start-error">
              <p>{start.error}</p>
              {start.resumeId && <Link to={`/interview/session/${start.resumeId}`} className="underline">Resume interview</Link>}
            </div>
          )}
        </section>
      )}

      <History history={history} onChanged={loadHistory} onConsentRequired={onConsentRequired} />
    </div>
  );
}

function History({ history, onChanged, onConsentRequired }) {
  const [deleting, setDeleting] = useState(null);
  const [state, setState] = useState({ busy: false, error: '' });
  const points = pointsFromSessions(history);

  const confirmDelete = async () => {
    setState({ busy: true, error: '' });
    try {
      await interviewService.remove(deleting.id);
      setDeleting(null);
      setState({ busy: false, error: '' });
      onChanged();
    } catch (err) {
      setDeleting(null);
      if (isConsentError(err)) return onConsentRequired();
      setState({ busy: false, error: errorMessage(err) });
    }
    return undefined;
  };

  return (
    <section className="card p-6 space-y-4" aria-labelledby="history-title" data-testid="history">
      <h2 id="history-title" className="font-semibold text-slate-900">Your interviews</h2>
      {points.length >= 2 && (
        <div data-testid="trend-chart" aria-label="Scores of your completed interviews">
          <InterviewHistoryChart points={points} careerFilter="select" height={224} />
        </div>
      )}
      {state.error && <p className="text-sm text-red-700" role="alert">{state.error}</p>}
      {history.length === 0 ? (
        <p className="text-sm text-slate-500">No interviews yet.</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left text-slate-500 border-b border-slate-200">
                <th className="py-2 pr-3 font-medium">Date</th>
                <th className="py-2 pr-3 font-medium">Career</th>
                <th className="py-2 pr-3 font-medium">Mode</th>
                <th className="py-2 pr-3 font-medium">Status</th>
                <th className="py-2 pr-3 font-medium">Total</th>
                <th className="py-2 font-medium"><span className="sr-only">Actions</span></th>
              </tr>
            </thead>
            <tbody>
              {history.map((s) => (
                <tr key={s.id} className="border-b border-slate-100" data-testid="history-row">
                  <td className="py-2 pr-3 text-slate-700">{formatDate(s.createdAt)}</td>
                  <td className="py-2 pr-3 text-slate-900">{s.roleTitle}</td>
                  <td className="py-2 pr-3 text-slate-700">{cap(s.mode)}</td>
                  <td className="py-2 pr-3"><Badge variant={STATUS_VARIANT[s.status]}>{STATUS_LABELS[s.status] || s.status}</Badge></td>
                  <td className="py-2 pr-3 font-medium text-slate-900">{Number.isInteger(s.overall?.total) ? s.overall.total : '—'}</td>
                  <td className="py-2 text-right whitespace-nowrap space-x-2">
                    {s.status === 'completed' && <Link to={`/interview/report/${s.id}`} className="text-indigo-700 hover:underline">Open report</Link>}
                    {s.status === 'in_progress' && <Link to={`/interview/session/${s.id}`} className="text-indigo-700 hover:underline">Resume</Link>}
                    <button type="button" className="text-slate-500 hover:text-red-700 align-middle" onClick={() => setDeleting(s)}
                      aria-label={`Delete the ${s.roleTitle} interview of ${formatDate(s.createdAt)}`}>
                      <Trash2 className="w-4 h-4" aria-hidden="true" />
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {deleting && (
        <ConfirmDialog title="Delete this interview?" confirmLabel={state.busy ? 'Deleting…' : 'Delete'} busy={state.busy}
          onConfirm={confirmDelete} onCancel={() => setDeleting(null)} testId="delete-confirm">
          The {deleting.roleTitle} interview of {formatDate(deleting.createdAt)}, its answers and its report will be deleted. This cannot be undone.
        </ConfirmDialog>
      )}
    </section>
  );
}
