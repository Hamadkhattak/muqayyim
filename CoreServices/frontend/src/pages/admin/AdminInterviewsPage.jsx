import React, { useCallback, useEffect, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';
import toast from 'react-hot-toast';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { adminService } from '../../services/adminService.js';

// Module 10 batch 3: mock interviews for admins. Overview (today / 7 days, by status, average per career, AI busy
// events), a filtered, paginated sessions list, a read-only session detail (questions, answers, feedback, scores,
// Confidence breakdown — never the private plan, notes or expected points) and two actions with a confirm step:
// end a stuck in-progress interview (abandoned, no score) and reset a user's daily interview limit for today.
// Paste blocking (INTERVIEW_BLOCK_PASTE, copied onto the session when it was created): the blocked paste / drop
// attempts are shown read-only, for the session and per question; they never change a score.
// Interview domains are the users' selected careers and questions are AI-generated: there is no question bank.

const STATUS_LABELS = { in_progress: 'In progress', completed: 'Completed', abandoned: 'Abandoned', expired: 'Expired' };
const SCORE_LABELS = { technical: 'Technical', communication: 'Communication', problemSolving: 'Problem solving',
  confidence: 'Confidence', total: 'Total' };
const BREAKDOWN_LABELS = { confidence: 'Confidence', delivery: 'Delivery', presence: 'Presence', language: 'Language',
  answeredQuestions: 'Spoken answers counted' };
const EMPTY_FILTERS = { user: '', career: '', status: '', from: '', to: '' };
const dateTime = (v) => (v ? new Date(v).toLocaleString('en-GB', { dateStyle: 'medium', timeStyle: 'short' }) : '—');
const num = (v) => (typeof v === 'number' ? String(Math.round(v * 10) / 10) : '—');
const errText = (err, fallback) => err?.response?.data?.message || fallback;

function Tile({ label, value, hint, testId }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-4" data-testid={testId}>
      <p className="text-xs text-slate-500">{label}</p>
      <p className="text-2xl font-semibold text-slate-900">{value}</p>
      {hint && <p className="text-xs text-slate-500 mt-1">{hint}</p>}
    </div>
  );
}

function Confirm({ title, text, label, onConfirm, onCancel, busy }) {
  return (
    <div className="fixed inset-0 z-[60] bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      aria-label={title} data-testid="confirm-dialog">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-md p-6 space-y-4">
        <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
        <p className="text-sm text-slate-600">{text}</p>
        <div className="flex justify-end gap-2">
          <button type="button" className="btn-secondary text-sm" onClick={onCancel} disabled={busy}>Cancel</button>
          <button type="button" className="btn-primary text-sm" onClick={onConfirm} disabled={busy} data-testid="confirm-button">
            {busy ? 'Working…' : label}
          </button>
        </div>
      </div>
    </div>
  );
}

function Scores({ scores, labels, testId }) {
  const entries = Object.entries(labels).filter(([k]) => scores && scores[k] !== undefined);
  if (!entries.length) return null;
  return (
    <dl className="flex flex-wrap gap-x-4 gap-y-1 text-sm" data-testid={testId}>
      {entries.map(([k, label]) => (
        <div key={k}><dt className="inline text-slate-500">{label}: </dt><dd className="inline font-medium text-slate-800">{num(scores[k])}</dd></div>
      ))}
    </dl>
  );
}

export function SessionDetail({ id, onClose, onChanged }) {
  const [state, setState] = useState({ kind: 'loading' });
  const [confirm, setConfirm] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    adminService.getInterviewSession(id)
      .then((data) => alive && setState({ kind: 'ready', data }))
      .catch((err) => alive && setState({ kind: 'error', message: errText(err, 'Could not load this interview.') }));
    return () => { alive = false; };
  }, [id]);

  const s = state.data;
  const run = async () => {
    setBusy(true);
    try {
      if (confirm === 'end') {
        setState({ kind: 'ready', data: await adminService.endInterviewSession(id) });
        toast.success('The interview was ended (abandoned, no score).');
      } else {
        const r = await adminService.resetInterviewLimit(s.userId);
        toast.success(`Daily interview limit reset (${r.interviewsCountedBefore} interview(s) counted before).`);
      }
      setConfirm(null);
      onChanged?.();
    } catch (err) {
      toast.error(errText(err, 'The action failed.'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4" role="dialog" aria-modal="true"
      aria-label="Interview session" data-testid="session-detail">
      <div className="bg-white rounded-xl shadow-xl w-full max-w-3xl max-h-[88vh] overflow-y-auto p-6 space-y-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{s ? `${s.roleTitle || s.roleId} · ${STATUS_LABELS[s.status] || s.status}` : 'Interview'}</h2>
            {s && (
              <p className="text-sm text-slate-500">
                {s.user ? `${s.user.name} (${s.user.email})` : 'Unknown user'} · {s.mode} · started {dateTime(s.createdAt)}
                {s.endedByAdmin && ' · ended by an admin'}
              </p>
            )}
            {s && (
              <p className="text-sm text-slate-500" data-testid="paste-attempts">
                {s.blockPaste ? `Paste blocked · Paste attempts: ${s.pasteAttempts || 0}` : 'Paste allowed'}
              </p>
            )}
            <p className="text-xs text-slate-400 mt-1">Read-only view</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="p-1.5 rounded-lg hover:bg-slate-100"><X className="w-5 h-5 text-slate-500" /></button>
        </div>

        {state.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
        {state.kind === 'error' && <p className="text-sm text-red-700" role="alert">{state.message}</p>}
        {state.kind === 'ready' && (
          <>
            <div className="flex flex-wrap gap-2">
              {s.status === 'in_progress' && (
                <button type="button" className="btn-secondary text-sm" onClick={() => setConfirm('end')} data-testid="end-session">
                  End this interview
                </button>
              )}
              {s.userId && (
                <button type="button" className="btn-secondary text-sm" onClick={() => setConfirm('reset')} data-testid="reset-limit">
                  Reset this user&apos;s daily interview limit
                </button>
              )}
            </div>
            <section className="space-y-2">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Scores</h3>
              {s.overall ? <Scores scores={s.overall} labels={SCORE_LABELS} testId="overall-scores" />
                : <p className="text-sm text-slate-400">No overall score{s.status === 'completed' ? '' : ' (not completed)'}.</p>}
              {s.confidenceBreakdown && (
                <>
                  <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 pt-2">Confidence breakdown</h3>
                  <Scores scores={s.confidenceBreakdown} labels={BREAKDOWN_LABELS} testId="confidence-breakdown" />
                </>
              )}
            </section>
            <section className="space-y-3" data-testid="session-questions">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">Questions and answers</h3>
              {s.questions.filter((q) => q.text).map((q) => (
                <div key={q.idx} className="border border-slate-200 rounded-lg p-3 space-y-2" data-testid="session-question">
                  <p className="text-sm font-medium text-slate-800">{q.idx + 1}. {q.text} <span className="text-xs text-slate-400">({q.category})</span></p>
                  {q.pasteAttempts > 0 && (
                    <p className="text-xs text-amber-800" data-testid="question-paste-attempts">Paste attempts: {q.pasteAttempts}</p>
                  )}
                  {q.turns.filter((t) => t.kind !== 'main' || t.answer).map((t) => (
                    <div key={t.t} className="text-sm space-y-0.5">
                      {t.kind !== 'main' && <p className="text-slate-500">Interviewer ({t.kind}): {t.prompt}</p>}
                      <p className="text-slate-700">
                        <span className="text-slate-500">Answer: </span>
                        {!t.answer ? '—' : t.answer.skipped ? <em>skipped</em> : t.answer.text}
                      </p>
                    </div>
                  ))}
                  {q.evaluation && (
                    <div className="bg-slate-50 rounded p-2 space-y-1">
                      <Scores scores={q.evaluation.scores} labels={SCORE_LABELS} testId="question-scores" />
                      {q.evaluation.feedback && <p className="text-sm text-slate-700" data-testid="question-feedback">{q.evaluation.feedback}</p>}
                    </div>
                  )}
                </div>
              ))}
            </section>
          </>
        )}
      </div>
      {confirm && (
        <Confirm
          title={confirm === 'end' ? 'End this interview?' : 'Reset the daily interview limit?'}
          text={confirm === 'end'
            ? 'It will be marked abandoned. No score is calculated; answers given so far stay as they are.'
            : `${s.user?.name || 'This user'} can start interviews again today, and today's interview AI quota starts again.`}
          label={confirm === 'end' ? 'End interview' : 'Reset limit'}
          busy={busy}
          onConfirm={run}
          onCancel={() => setConfirm(null)}
        />
      )}
    </div>
  );
}

export default function AdminInterviewsPage() {
  const [overview, setOverview] = useState({ kind: 'loading' });
  const [list, setList] = useState({ kind: 'loading' });
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [applied, setApplied] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [open, setOpen] = useState(null);

  const loadOverview = useCallback(async () => {
    try {
      setOverview({ kind: 'ready', data: await adminService.getInterviewOverview() });
    } catch (err) {
      setOverview({ kind: 'error', message: errText(err, 'Could not load the overview.') });
    }
  }, []);
  const loadList = useCallback(async () => {
    try {
      const params = Object.fromEntries(Object.entries({ ...applied, page, limit: 20 }).filter(([, v]) => v !== ''));
      setList({ kind: 'ready', data: await adminService.getInterviewSessions(params) });
    } catch (err) {
      setList({ kind: 'error', message: errText(err, 'Could not load the interviews.') });
    }
  }, [applied, page]);
  useEffect(() => { loadOverview(); }, [loadOverview]);
  useEffect(() => { loadList(); }, [loadList]);

  const o = overview.data;
  const l = list.data;
  const apply = (e) => { e.preventDefault(); setPage(1); setApplied(filters); };

  return (
    <AdminLayout title="Interviews">
      <div className="flex items-center justify-between mb-5 gap-4">
        <p className="text-sm text-slate-500">
          Interviews are for each user&apos;s selected careers and the questions are written by AI, so there is no question
          bank. Interview settings are on the Configuration page.
        </p>
        <button type="button" onClick={() => { loadOverview(); loadList(); }}
          className="flex items-center gap-2 text-sm text-slate-500 border border-slate-200 bg-white px-3 py-2 rounded-lg shrink-0">
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {overview.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
      {overview.kind === 'error' && <p className="text-sm text-red-700" role="alert">{overview.message}</p>}
      {overview.kind === 'ready' && !o.available && (
        <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mb-5" data-testid="interviews-unavailable">
          InterviewService is unavailable right now; interview data cannot be shown.
        </p>
      )}
      {overview.kind === 'ready' && o.available && (
        <div className="space-y-4 mb-6">
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
            <Tile label="Interviews today" value={o.today} testId="tile-today" />
            <Tile label="Last 7 days" value={o.last7Days} testId="tile-week"
              hint={`${o.last7DaysByStatus.completed} completed · ${o.last7DaysByStatus.abandoned} abandoned · ${o.last7DaysByStatus.expired} expired`} />
            <Tile label="AI busy events" value={o.aiBusy.today} hint={`today · ${o.aiBusy.last7Days} in 7 days`} testId="tile-busy" />
            <Tile label="Stuck in progress" value={o.stuckInProgress ?? 0} hint="older than the 2-hour expiry" testId="tile-stuck" />
          </div>
          <section className="bg-white rounded-xl border border-slate-200 p-5" data-testid="average-by-career">
            <h2 className="font-semibold text-slate-800 mb-2">Average score per career (completed interviews)</h2>
            {o.averageByCareer.length === 0 ? <p className="text-sm text-slate-500">No completed interviews yet.</p> : (
              <table className="w-full text-sm">
                <thead><tr className="text-left text-xs text-slate-500 border-b"><th className="py-1.5">Career</th><th>Completed</th><th>Average total</th></tr></thead>
                <tbody>
                  {o.averageByCareer.map((c) => (
                    <tr key={c.roleId} className="border-b border-slate-100"><td className="py-1.5 text-slate-700">{c.roleTitle}</td>
                      <td>{c.completed}</td><td>{num(c.averageTotal)}</td></tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}

      <section className="bg-white rounded-xl border border-slate-200 p-5 space-y-4">
        <h2 className="font-semibold text-slate-800">Sessions</h2>
        <form className="flex flex-wrap items-end gap-3" onSubmit={apply} data-testid="session-filters">
          <label className="text-sm text-slate-600 flex flex-col">User (email or id)
            <input className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={filters.user}
              onChange={(e) => setFilters((f) => ({ ...f, user: e.target.value }))} /></label>
          <label className="text-sm text-slate-600 flex flex-col">Career
            <select className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={filters.career}
              onChange={(e) => setFilters((f) => ({ ...f, career: e.target.value }))}>
              <option value="">All careers</option>
              {(l?.careers || []).map((c) => <option key={c.roleId} value={c.roleId}>{c.roleTitle}</option>)}
            </select></label>
          <label className="text-sm text-slate-600 flex flex-col">Status
            <select className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={filters.status}
              onChange={(e) => setFilters((f) => ({ ...f, status: e.target.value }))}>
              <option value="">All</option>
              {Object.entries(STATUS_LABELS).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
            </select></label>
          <label className="text-sm text-slate-600 flex flex-col">From
            <input type="date" className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={filters.from}
              onChange={(e) => setFilters((f) => ({ ...f, from: e.target.value }))} /></label>
          <label className="text-sm text-slate-600 flex flex-col">To
            <input type="date" className="rounded-lg border border-slate-300 px-2 py-1 text-sm" value={filters.to}
              onChange={(e) => setFilters((f) => ({ ...f, to: e.target.value }))} /></label>
          <button type="submit" className="btn-primary text-sm">Apply</button>
          <button type="button" className="btn-secondary text-sm" onClick={() => { setFilters(EMPTY_FILTERS); setApplied(EMPTY_FILTERS); setPage(1); }}>Clear</button>
        </form>

        {list.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
        {list.kind === 'error' && <p className="text-sm text-red-700" role="alert">{list.message}</p>}
        {list.kind === 'ready' && (
          <>
            {l.userNotFound && <p className="text-sm text-amber-700">No user with that email.</p>}
            {l.items.length === 0 ? <p className="text-sm text-slate-500" data-testid="no-sessions">No interviews match these filters.</p> : (
              <table className="w-full text-sm" data-testid="sessions-table">
                <thead><tr className="text-left text-xs text-slate-500 border-b">
                  <th className="py-1.5">Started</th><th>User</th><th>Career</th><th>Mode</th><th>Status</th><th>Total</th><th />
                </tr></thead>
                <tbody>
                  {l.items.map((s) => (
                    <tr key={s.id} className="border-b border-slate-100" data-testid="session-row">
                      <td className="py-1.5 text-slate-600">{dateTime(s.createdAt)}</td>
                      <td>{s.user ? s.user.name : <span className="text-slate-400">Unknown user</span>}</td>
                      <td>{s.roleTitle || s.roleId}</td>
                      <td>{s.mode}</td>
                      <td>{STATUS_LABELS[s.status] || s.status}{s.stuck && <span className="ml-1 text-xs text-amber-700">(stuck)</span>}</td>
                      <td>{num(s.total)}</td>
                      <td><button type="button" className="text-indigo-600 underline text-sm" onClick={() => setOpen(s.id)}
                        aria-label={`View interview ${s.id}`}>View</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
            <div className="flex items-center gap-3 text-sm" data-testid="pagination">
              <button type="button" className="btn-secondary text-sm" disabled={l.page <= 1} onClick={() => setPage((p) => p - 1)}>Previous</button>
              <span className="text-slate-600">Page {l.page} of {l.pages} · {l.total} interview(s)</span>
              <button type="button" className="btn-secondary text-sm" disabled={l.page >= l.pages} onClick={() => setPage((p) => p + 1)}>Next</button>
            </div>
          </>
        )}
      </section>

      {open && <SessionDetail id={open} onClose={() => setOpen(null)} onChanged={() => { loadOverview(); loadList(); }} />}
    </AdminLayout>
  );
}
