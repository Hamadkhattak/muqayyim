import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { ArrowLeft, ArrowRight, Clock, Loader2 } from 'lucide-react';
import Navbar from '../../components/Navbar.jsx';
import Badge, { levelVariant } from '../../components/Badge.jsx';
import { skillVerificationService } from '../../services/skillVerificationService.js';
import AnswerReview from './AnswerReview.jsx';
import RoleResults from './RoleResults.jsx';
import {
  ANSWER_MAX, AUTOSAVE_MS, POLL_LIMIT, POLL_MS, VERIFIED_PERCENT, answersFromApi, answersToApi, clockSkew, errorMessage,
  formatClock, isAnswered, remainingMs, unansweredNumbers, verifiedText,
} from './quizRules.js';

// Module 7 Part 5a: one quiz attempt — the timed quiz (one question at a time, navigator, autosave, resume after a
// reload, beforeunload warning, confirm before submit, auto-submit at 0), then "grading" (polling) and the results.
// The timer follows the server's expiresAt corrected for the browser's clock skew (serverTime of each response).

export default function QuizPage() {
  const { id } = useParams();
  const [state, setState] = useState({ kind: 'loading' });

  const show = useCallback((attempt) => setState({ kind: 'ready', attempt, skew: clockSkew(attempt.serverTime) }), []);

  useEffect(() => {
    setState({ kind: 'loading' });
    skillVerificationService.get(id).then(show).catch((err) => setState({ kind: 'error', message: errorMessage(err) }));
  }, [id, show]);

  const a = state.attempt;
  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main className="max-w-3xl mx-auto px-4 py-8 space-y-5">
        <Link to="/skill-verification" className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-700">
          <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to Skill Verification
        </Link>
        {state.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading the quiz…</p>}
        {state.kind === 'error' && <div className="card p-6" role="alert">{state.message}</div>}
        {a && (
          <h1 className="text-2xl font-bold text-slate-900">
            {a.mode === 'role' ? `${a.roleTitle || a.skill} role assessment`
              : `${a.skill} ${a.mode === 'practice' ? 'practice quiz' : 'quiz'}`}
          </h1>
        )}
        {a?.status === 'in_progress' && (
          <QuizRunner attempt={a} skew={state.skew} onDone={show}
            onExpired={() => setState((s) => ({ ...s, attempt: { ...s.attempt, status: 'expired' } }))} />
        )}
        {a && ['submitted', 'grading'].includes(a.status) && <GradingView attempt={a} onGraded={show} />}
        {a?.status === 'expired' && (
          <div className="card p-6 space-y-2" role="alert" data-testid="expired">
            <p className="font-medium text-slate-900">Time is up for this quiz.</p>
            <p className="text-sm text-slate-600">It was not submitted in time, so it was not scored. It still counts as one of today's attempts.</p>
          </div>
        )}
        {a?.status === 'graded' && (a.mode === 'role' ? <RoleResults attempt={a} /> : <QuizResults attempt={a} />)}
      </main>
    </div>
  );
}

// ── the timed quiz ────────────────────────────────────────────────────────────
function QuizRunner({ attempt, skew, onDone, onExpired }) {
  const questions = attempt.questions;
  const [index, setIndex] = useState(0);
  const [answers, setAnswers] = useState(() => answersFromApi(attempt.answers));
  const [remaining, setRemaining] = useState(() => remainingMs(attempt.expiresAt, skew));
  const [saveState, setSaveState] = useState('saved');
  const [confirming, setConfirming] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const answersRef = useRef(answers);
  const dirty = useRef(new Set());
  const timer = useRef(null);
  const submitted = useRef(false);
  const heading = useRef(null);
  const first = useRef(true);

  answersRef.current = answers;

  const flush = useCallback(async () => {
    clearTimeout(timer.current);
    if (!dirty.current.size || submitted.current) return;
    const ids = new Set(dirty.current);
    dirty.current.clear();
    setSaveState('saving');
    try {
      await skillVerificationService.saveAnswers(attempt.id, answersToApi(questions, answersRef.current, ids));
      setSaveState(dirty.current.size ? 'unsaved' : 'saved');
    } catch (err) {
      ids.forEach((x) => dirty.current.add(x));
      if (err.code === 'QUIZ_EXPIRED') onExpired();
      else setSaveState('error');
    }
  }, [attempt.id, questions, onExpired]);

  const change = (questionId, value) => {
    setAnswers((prev) => ({ ...prev, [questionId]: { ...prev[questionId], ...value } }));
    dirty.current.add(questionId);
    setSaveState('unsaved');
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, AUTOSAVE_MS);
  };

  const goTo = (i) => {
    flush();
    setIndex(Math.max(0, Math.min(questions.length - 1, i)));
  };

  const submit = useCallback(async () => {
    if (submitted.current) return;
    submitted.current = true;
    clearTimeout(timer.current);
    setConfirming(false);
    setSubmitting(true);
    setError('');
    try {
      const answered = questions.filter((q) => isAnswered(q, answersRef.current[q.id]));
      const result = await skillVerificationService.submit(attempt.id, answersToApi(questions, answersRef.current,
        new Set(answered.map((q) => q.id))));
      onDone(result);
    } catch (err) {
      if (err.code === 'QUIZ_EXPIRED') return onExpired();
      if (err.code === 'QUIZ_ALREADY_SUBMITTED' && err.data) return onDone(err.data);
      submitted.current = false;
      setSubmitting(false);
      setError(errorMessage(err));
    }
    return undefined;
  }, [attempt.id, questions, onDone, onExpired]);

  // Timer: the server's expiresAt on the server's clock; auto-submit at 0.
  useEffect(() => {
    const tick = () => {
      const left = remainingMs(attempt.expiresAt, skew);
      setRemaining(left);
      if (left <= 0) submit();
    };
    const handle = setInterval(tick, 1000);
    return () => clearInterval(handle);
  }, [attempt.expiresAt, skew, submit]);

  // Leaving the page while the quiz runs: the browser asks first (answers are autosaved anyway).
  useEffect(() => {
    const warn = (event) => {
      if (submitted.current) return undefined;
      event.preventDefault();
      event.returnValue = '';
      return '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  // Focus the question when it changes (not on first render), for keyboard and screen-reader users.
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    heading.current?.focus();
  }, [index]);

  const q = questions[index];
  const answer = answers[q.id] || {};
  const missing = unansweredNumbers(questions, answers);
  const low = remaining <= 60 * 1000;

  return (
    <div className="space-y-4" data-testid="quiz-runner">
      <div className="card p-3 flex flex-wrap items-center gap-3 justify-between">
        <span className={`inline-flex items-center gap-1 font-mono text-lg ${low ? 'text-red-700' : 'text-slate-800'}`}
          role="timer" aria-live={low ? 'assertive' : 'off'} aria-label={`Time left ${formatClock(remaining)}`} data-testid="timer">
          <Clock className="w-4 h-4" aria-hidden="true" /> {formatClock(remaining)}
        </span>
        <span className="text-xs text-slate-500" aria-live="polite" data-testid="save-state">
          {{ saved: 'All answers saved', saving: 'Saving…', unsaved: 'Saving soon…', error: 'Not saved yet, retrying when you continue' }[saveState]}
        </span>
      </div>

      <nav aria-label="Questions" className="flex flex-wrap gap-1" data-testid="navigator">
        {questions.map((x, i) => {
          const done = isAnswered(x, answers[x.id]);
          return (
            <button key={x.id} type="button" onClick={() => goTo(i)} aria-current={i === index ? 'step' : undefined}
              aria-label={`Question ${i + 1}, ${done ? 'answered' : 'not answered'}`}
              className={`w-9 h-9 rounded-lg text-sm border ${i === index ? 'ring-2 ring-indigo-500' : ''} ${done
                ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-300'}`}>
              {i + 1}
            </button>
          );
        })}
      </nav>

      <section className="card p-5 space-y-4" aria-labelledby="question-heading">
        <div className="flex items-center gap-2 text-xs text-slate-500">
          <span>Question {index + 1} of {questions.length}</span>
          {q.skill && <Badge variant="intermediate" data-testid="question-skill">{q.skill}</Badge>}
          <Badge variant="neutral">{q.difficulty}</Badge>
          {q.subtopic && q.subtopic !== 'general' && <span>{q.subtopic}</span>}
        </div>
        <h2 id="question-heading" ref={heading} tabIndex={-1} className="text-lg font-medium text-slate-900 outline-none"
          data-testid="question-stem">
          {q.stem}
        </h2>
        {q.type === 'mcq' ? (
          <fieldset className="space-y-2">
            <legend className="sr-only">Choose one answer</legend>
            {q.options.map((option, k) => (
              <label key={k} className={`flex items-start gap-3 rounded-xl border p-3 cursor-pointer ${answer.choice === k
                ? 'border-indigo-500 bg-indigo-50' : 'border-slate-200 hover:border-slate-300'}`}>
                <input type="radio" name={`q-${q.id}`} value={k} checked={answer.choice === k}
                  onChange={() => change(q.id, { choice: k })} className="mt-1" />
                <span className="text-sm text-slate-800">{option}</span>
              </label>
            ))}
          </fieldset>
        ) : (
          <div className="space-y-1">
            <label htmlFor={`answer-${q.id}`} className="text-sm font-medium text-slate-700">Your answer</label>
            <textarea id={`answer-${q.id}`} rows={6} maxLength={ANSWER_MAX} value={answer.text || ''}
              onChange={(e) => change(q.id, { text: e.target.value.slice(0, ANSWER_MAX) })}
              aria-describedby={`count-${q.id}`} className="w-full rounded-xl border border-slate-300 p-3 text-sm" />
            <p id={`count-${q.id}`} className="text-xs text-slate-500 text-right" data-testid="char-count">
              {(answer.text || '').length} / {ANSWER_MAX}
            </p>
          </div>
        )}
      </section>

      {error && <p className="text-sm text-red-700" role="alert">{error}</p>}
      <div className="flex items-center justify-between gap-2">
        <button type="button" className="btn-secondary text-sm" onClick={() => goTo(index - 1)} disabled={index === 0}>
          <ArrowLeft className="w-4 h-4 inline" aria-hidden="true" /> Previous
        </button>
        {index < questions.length - 1 ? (
          <button type="button" className="btn-secondary text-sm" onClick={() => goTo(index + 1)}>
            Next <ArrowRight className="w-4 h-4 inline" aria-hidden="true" />
          </button>
        ) : <span />}
        <button type="button" className="btn-primary text-sm" disabled={submitting}
          onClick={() => { flush(); setConfirming(true); }}>
          {submitting ? 'Submitting…' : 'Submit quiz'}
        </button>
      </div>

      {confirming && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true"
          aria-labelledby="confirm-title" data-testid="submit-confirm">
          <div className="bg-white rounded-2xl shadow-xl w-full max-w-md p-6 space-y-4">
            <h2 id="confirm-title" className="text-lg font-semibold text-slate-900">Submit your quiz?</h2>
            {missing.length ? (
              <p className="text-sm text-slate-700" data-testid="unanswered-list">
                {missing.length} question{missing.length === 1 ? ' is' : 's are'} not answered: {missing.join(', ')}.
                Unanswered questions score 0.
              </p>
            ) : <p className="text-sm text-slate-700">All questions are answered.</p>}
            <div className="flex justify-end gap-2">
              <button type="button" className="btn-secondary text-sm" onClick={() => setConfirming(false)} autoFocus>Go back</button>
              <button type="button" className="btn-primary text-sm" onClick={submit}>Submit now</button>
            </div>
          </div>
        </div>
      )}
      {submitting && (
        <p className="text-sm text-slate-600 flex items-center gap-2" role="status">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Submitting and scoring your answers…
        </p>
      )}
    </div>
  );
}

// ── grading (written answers graded by AI in the background) ─────────────────
function GradingView({ attempt, onGraded }) {
  const [polls, setPolls] = useState(0);
  const [message, setMessage] = useState(attempt.message || '');

  useEffect(() => {
    if (polls >= POLL_LIMIT) return undefined;
    const handle = setTimeout(async () => {
      try {
        const next = await skillVerificationService.get(attempt.id);
        if (next.status === 'graded') return onGraded(next);
        if (next.message) setMessage(next.message);
      } catch { /* keep polling */ }
      setPolls((n) => n + 1);
      return undefined;
    }, POLL_MS);
    return () => clearTimeout(handle);
  }, [polls, attempt.id, onGraded]);

  const stopped = polls >= POLL_LIMIT;
  return (
    <div className="card p-6 space-y-3" data-testid="grading">
      <p className="font-medium text-slate-900 flex items-center gap-2" role="status">
        {!stopped && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />} Grading your answers…
      </p>
      <p className="text-sm text-slate-600">Your multiple-choice answers are saved. Your written answers are being graded.</p>
      {message && <p className="text-sm text-slate-600" data-testid="grading-message">{message}</p>}
      {stopped && (
        <div className="space-y-2" data-testid="grading-stalled">
          <p className="text-sm text-amber-800">This is taking longer than usual. Your answers are safe; please check back later.</p>
          <button type="button" className="btn-secondary text-sm" onClick={() => setPolls(0)}>Check again</button>
        </div>
      )}
    </div>
  );
}

// ── results ───────────────────────────────────────────────────────────────────
function QuizResults({ attempt }) {
  const navigate = useNavigate();
  const [practice, setPractice] = useState({ busy: false, error: '' });
  const r = attempt.result;
  const full = attempt.mode === 'full';

  const startPractice = async () => {
    if (practice.busy) return;
    setPractice({ busy: true, error: '' });
    try {
      const next = await skillVerificationService.start({ skill: attempt.skill, mode: 'practice', fromAttemptId: attempt.id });
      navigate(`/skill-verification/quiz/${next.id}`);
    } catch (err) {
      setPractice({ busy: false, error: errorMessage(err) });
    }
  };

  return (
    <div className="space-y-5" data-testid="results">
      <section className="card p-6 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-4xl font-bold text-slate-900" data-testid="result-percent">{Math.round(r.percent)} %</span>
          {full && r.level && <Badge variant={levelVariant(r.level)} data-testid="result-level">{r.level}</Badge>}
          {full && (
            <span className={`text-sm ${(r.verified ?? r.percent >= VERIFIED_PERCENT) ? 'text-emerald-700' : 'text-slate-600'}`} data-testid="verified-text">
              {verifiedText(r.percent, r.verified ?? r.percent >= VERIFIED_PERCENT, r.passMark ?? VERIFIED_PERCENT)}
            </span>
          )}
        </div>
        <p className="text-sm text-slate-600">{r.earned} of {r.total} points.</p>
        {!full && (
          <p className="text-sm text-slate-600" data-testid="practice-note">
            Practice results don't change your level or your verified skills.
          </p>
        )}
      </section>

      {r.bySubtopic?.length > 0 && (
        <section className="card p-6 space-y-3" aria-labelledby="subtopics-title">
          <h2 id="subtopics-title" className="font-semibold text-slate-900">By sub-topic</h2>
          {r.bySubtopic.map((s) => (
            <div key={s.subtopic} className="space-y-1" data-testid="subtopic-row">
              <div className="flex justify-between text-sm">
                <span className="text-slate-700">{s.subtopic}{s.weak ? ' (weak)' : ''}</span>
                <span className="text-slate-500">{Math.round(s.percent)} %</span>
              </div>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-label={s.subtopic}
                aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(s.percent)}>
                <div className={`h-full ${s.weak ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${s.percent}%` }} />
              </div>
            </div>
          ))}
          {full && r.weakSubtopics?.length > 0 && (
            <div className="pt-2 space-y-2" data-testid="weak-areas">
              <p className="text-sm text-slate-700">Weak areas: {r.weakSubtopics.join(', ')}</p>
              <button type="button" className="btn-primary text-sm" onClick={startPractice} disabled={practice.busy}>
                {practice.busy ? 'Preparing practice…' : 'Practice weak areas'}
              </button>
              {practice.error && <p className="text-sm text-red-700" role="alert">{practice.error}</p>}
            </div>
          )}
        </section>
      )}

      <AnswerReview attempt={attempt} />
    </div>
  );
}
