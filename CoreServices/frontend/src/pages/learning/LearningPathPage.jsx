import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowLeft, CheckCircle2, ExternalLink, Plus, RefreshCw, Sparkles, ThumbsDown, ThumbsUp, Zap } from 'lucide-react';
import Navbar from '../../components/Navbar.jsx';
import AiConsentDialog from '../../components/ai/AiConsentDialog.jsx';
import { aiService } from '../../services/aiService.js';
import { learningPathService } from '../../services/learningPathService.js';
import { STATUS_VIEW, aiStatusView, errorView, freshnessText, moduleHoursText, moreText, progressText, timeline, weeksText } from './pathRules.js';

// Module 6 (FR8.2–FR8.8): one saved learning path — progress, the week-by-week timeline, the modules in order with
// their status, and a details panel (why, sub-topics, practice project, estimated hours, AI recommendations with a
// search link per platform). Completing a module adds the skill to the profile as "completed in your learning path
// (not verified)", which refreshes the career matches. Each resource takes a thumbs up / down; "Suggest another resource"
// asks the AI for one not shown yet; when the profile or the career data changed, a banner offers "Regenerate".
// AI actions need the current consent — the notice appears and the action is repeated after "Agree". AI details are
// per module: while the automatic retry runs the page polls; modules that still lack them get "Retry AI details".

function Recommendation({ rec, vote, busy, onVote }) {
  return (
    <li className="rounded-lg border border-slate-200 p-3 text-sm" data-testid="recommendation">
      <div className="flex items-center justify-between gap-2">
        <span className="font-medium text-slate-800">{rec.title}</span>
        <span className="text-xs text-slate-500">{rec.platform}{rec.instructor ? ` · ${rec.instructor}` : ''}</span>
      </div>
      {rec.description && <p className="text-xs text-slate-600 mt-1">{rec.description}</p>}
      <div className="mt-2 flex items-center justify-between gap-2 flex-wrap">
        <span className={`text-[11px] rounded px-1.5 py-0.5 ${rec.free ? 'bg-violet-50 text-violet-800' : 'bg-amber-50 text-amber-800'}`}
          data-testid="rec-label">
          <Sparkles className="inline w-3 h-3 mr-1" aria-hidden="true" />{rec.label} · {rec.free ? 'free' : 'paid'}
        </span>
        <span className="inline-flex items-center gap-2">
          <button type="button" aria-label={`Helpful: ${rec.title}`} aria-pressed={vote === 'up'} disabled={busy}
            onClick={() => onVote(vote === 'up' ? null : 'up')} className={vote === 'up' ? 'text-emerald-600' : 'text-slate-400 hover:text-slate-600'}>
            <ThumbsUp className="w-4 h-4" aria-hidden="true" />
          </button>
          <button type="button" aria-label={`Not helpful: ${rec.title}`} aria-pressed={vote === 'down'} disabled={busy}
            onClick={() => onVote(vote === 'down' ? null : 'down')} className={vote === 'down' ? 'text-red-600' : 'text-slate-400 hover:text-slate-600'}>
            <ThumbsDown className="w-4 h-4" aria-hidden="true" />
          </button>
          <a href={rec.searchUrl} target="_blank" rel="noopener noreferrer" className="text-xs text-indigo-700 inline-flex items-center gap-1">
            {rec.searchLabel} <ExternalLink className="w-3 h-3" aria-hidden="true" />
          </a>
        </span>
      </div>
    </li>
  );
}

const MAX_RECOMMENDATIONS = 10;

function ModuleDetails({ module, votes, busy, onStatus, onVote, onMore, onRetry }) {
  return (
    <section className="card p-5 space-y-3" aria-label={`${module.skill} details`} data-testid="module-details">
      <h3 className="font-semibold text-slate-900">{module.order}. {module.skill}</h3>
      {module.coveredBy && module.status !== 'completed' && (
        <p className="text-sm text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg px-3 py-2" data-testid="module-covered">
          Already covered by {module.coveredBy}: this requirement accepts any one of its options
          {module.requirement ? ` (${module.requirement})` : ''}, so you can skip this module.
        </p>
      )}
      {module.quickWin && module.hint?.skill && (
        <p className="text-xs text-sky-700 flex items-center gap-1"><Zap className="w-3 h-3" aria-hidden="true" />
          Quick win: close to your {module.hint.skill}</p>
      )}
      {module.why && <p className="text-sm text-slate-700">{module.why}</p>}
      {module.subtopics?.length > 0 && (
        <div><h4 className="text-xs font-semibold uppercase text-slate-500">Sub-topics</h4>
          <ol className="list-decimal list-inside text-sm text-slate-700">{module.subtopics.map((s) => <li key={s}>{s}</li>)}</ol></div>
      )}
      {module.project && <p className="text-sm text-slate-700"><strong>Practice project:</strong> {module.project}</p>}
      {module.aiStatus === 'pending' && <p className="text-xs text-slate-500" role="status">Getting AI details for this module…</p>}
      {module.aiStatus === 'failed' && (
        <p className="text-xs text-amber-800 flex items-center gap-2" data-testid="module-ai-failed">
          AI details for this module failed.
          <button type="button" className="text-indigo-700 underline" disabled={busy} onClick={onRetry}>Retry AI details</button>
        </p>
      )}
      <p className="text-xs text-slate-500" data-testid="module-hours">{moduleHoursText(module)}</p>
      {module.recommendations?.length > 0 && (
        <div><h4 className="text-xs font-semibold uppercase text-slate-500">Resources</h4>
          <ul className="space-y-2 mt-1">{module.recommendations.map((r) => (
            <Recommendation key={r.title} rec={r} vote={votes.get(r.title)} busy={busy} onVote={(vote) => onVote(r.title, vote)} />
          ))}</ul></div>
      )}
      {(module.recommendations?.length || 0) < MAX_RECOMMENDATIONS && (
        <button type="button" className="text-xs text-indigo-700 inline-flex items-center gap-1" disabled={busy} onClick={onMore}>
          <Plus className="w-3 h-3" aria-hidden="true" /> Suggest another resource
        </button>
      )}
      <div className="flex gap-2 flex-wrap">
        {module.status !== 'in_progress' && module.status !== 'completed' && (
          <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => onStatus('in_progress')}>Start</button>
        )}
        {module.status !== 'completed' ? (
          <button type="button" className="btn-primary text-sm inline-flex items-center gap-1" disabled={busy} onClick={() => onStatus('completed')}>
            <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> Mark completed
          </button>
        ) : (
          <button type="button" className="btn-secondary text-sm" disabled={busy} onClick={() => onStatus('in_progress')}>Not completed yet</button>
        )}
      </div>
      {module.status === 'completed' && (
        <p className="text-xs text-emerald-700">
          {module.skill} is now in your profile as “completed in your learning path (not verified)”.{' '}
          <Link to={`/skill-verification?skill=${encodeURIComponent(module.skill)}`} className="text-indigo-700 underline"
            data-testid="verify-skill-link">
            Verify this skill
          </Link>
        </p>
      )}
    </section>
  );
}

export default function LearningPathPage() {
  const { id } = useParams();
  const [state, setState] = useState({ kind: 'loading' });
  const [selected, setSelected] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [freshness, setFreshness] = useState(null);
  const [consent, setConsent] = useState(null); // { data, retry } while the AI notice is open
  const [polls, setPolls] = useState(0);

  useEffect(() => {
    learningPathService.get(id)
      .then((path) => { setState({ kind: 'ready', path }); setSelected(path.modules[0]?.key || null); })
      .catch((err) => setState({ kind: 'error', view: errorView(err) }));
    learningPathService.freshness(id).then(setFreshness).catch(() => setFreshness(null));
  }, [id]);

  // While the automatic retry is running (modules "pending"), reload every 4 s, at most 15 times.
  const pending = Boolean(state.path?.modules.some((m) => m.aiStatus === 'pending'));
  useEffect(() => {
    if (!pending || polls >= 15) return undefined;
    const timer = setTimeout(() => {
      learningPathService.get(id).then((path) => setState({ kind: 'ready', path })).catch(() => {}).finally(() => setPolls((n) => n + 1));
    }, 4000);
    return () => clearTimeout(timer);
  }, [pending, polls, id]);

  // Runs one change; the answer is the updated path. AI_CONSENT_REQUIRED opens the notice and repeats it after "Agree".
  const run = async (action, after) => {
    setBusy(true);
    setError(null);
    try {
      setState({ kind: 'ready', path: await action() });
      after?.();
    } catch (err) {
      if (err.code === 'AI_CONSENT_REQUIRED') setConsent({ data: err.data, retry: () => run(action, after) });
      else setError(errorView(err));
    } finally {
      setBusy(false);
    }
  };
  const setStatus = (key, status) => run(() => learningPathService.setStatus(id, key, status));
  const vote = (key, title, value) => run(() => learningPathService.vote(id, key, title, value));
  const more = (key) => run(() => learningPathService.more(id, key));
  const regenerate = () => run(() => learningPathService.regenerate(id), () => { setFreshness(null); setPolls(0); });
  const retryDetails = (keys) => run(() => learningPathService.enrich(id, keys));
  const agree = async () => {
    setBusy(true);
    try {
      await aiService.giveConsent(consent.data.currentVersion);
      const { retry } = consent;
      setConsent(null);
      await retry();
    } catch (err) {
      setConsent(null);
      setError(errorView(err));
      setBusy(false);
    }
  };

  const path = state.path;
  const module = path?.modules.find((m) => m.key === selected);
  const weeks = path ? timeline(path.modules, path.preferences?.hoursPerWeek) : [];
  const votes = new Map((path?.feedback || []).filter((f) => f.moduleKey === selected).map((f) => [f.title, f.vote]));
  const stale = freshnessText(freshness);
  const ai = aiStatusView(path);
  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      {consent && <AiConsentDialog consent={consent.data} busy={busy} onAgree={agree} onNotNow={() => setConsent(null)} />}
      <main className="max-w-6xl mx-auto px-4 py-8 space-y-5">
        <div className="flex gap-4 text-sm">
          <Link to="/dashboard" className="inline-flex items-center gap-1 text-slate-500 hover:text-slate-700">
            <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to dashboard</Link>
          <Link to="/learning-paths" className="text-slate-500 hover:text-slate-700">All learning paths</Link>
        </div>
        {state.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
        {state.kind === 'error' && <div className="card p-6" role="alert"><strong>{state.view.title}.</strong> {state.view.message}</div>}
        {path && (
          <>
            <header className="space-y-2">
              <h1 className="text-2xl font-bold text-slate-900">Learning path: {path.title}</h1>
              <Link to={`/skill-verification?tab=roles&role=${encodeURIComponent(path.professionId)}`}
                className="inline-block text-sm text-indigo-700 underline" data-testid="role-assessment-link">
                Take role assessment
              </Link>
              <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-valuemin={0} aria-valuemax={100}
                aria-valuenow={path.progress.percent} aria-label="Path progress">
                <div className="h-full bg-emerald-500" style={{ width: `${path.progress.percent}%` }} />
              </div>
              <p className="text-sm text-slate-600" data-testid="path-progress">
                {progressText(path.progress)}{weeksText(path.modules, path.preferences?.hoursPerWeek) && ` · ${weeksText(path.modules, path.preferences.hoursPerWeek)}`}
              </p>
              {ai.text && (
                <p className={`text-xs rounded p-2 flex items-center gap-2 ${ai.kind === 'pending' ? 'text-slate-600 bg-slate-100' : 'text-amber-800 bg-amber-50'}`}
                  role="status" data-testid="ai-status">
                  <span>{ai.text}</span>
                  {ai.retry && <button type="button" className="text-indigo-700 underline" disabled={busy} onClick={() => retryDetails()}>Retry</button>}
                </p>
              )}
              {stale && (
                <div className="flex items-center justify-between gap-3 text-sm text-sky-900 bg-sky-50 rounded p-3" role="status" data-testid="regenerate-banner">
                  <span>{stale} Regenerate the path? Your progress on modules that stay is kept.</span>
                  <button type="button" className="btn-secondary text-sm inline-flex items-center gap-1" disabled={busy} onClick={regenerate}>
                    <RefreshCw className="w-4 h-4" aria-hidden="true" /> Regenerate
                  </button>
                </div>
              )}
              {moreText(path.more) && <p className="text-xs text-slate-500" data-testid="more-skills">{moreText(path.more)}</p>}
            </header>
            {error && <p className="text-sm text-red-700" role="alert"><strong>{error.title}.</strong> {error.message}</p>}
            <div className="grid lg:grid-cols-2 gap-5">
              <div className="space-y-4">
                <ol className="card divide-y divide-slate-100" aria-label="Modules">
                  {path.modules.map((m) => (
                    <li key={m.key}>
                      <button type="button" onClick={() => setSelected(m.key)} data-testid="module-row" aria-current={m.key === selected ? 'true' : undefined}
                        className={`w-full text-left px-4 py-3 flex items-center justify-between gap-2 ${m.key === selected ? 'bg-indigo-50' : 'hover:bg-slate-50'}`}>
                        <span className="text-sm text-slate-800">{m.order}. {m.skill}
                          {m.quickWin && <span className="ml-2 text-[11px] text-sky-700 bg-sky-50 rounded px-1">quick win</span>}
                          <span className="ml-2 text-[11px] text-slate-500">{m.tier}</span>
                        </span>
                        {m.coveredBy && m.status !== 'completed'
                          ? <span className="text-[11px] rounded px-1.5 py-0.5 bg-emerald-50 text-emerald-800" data-testid="module-status">Already covered by {m.coveredBy}</span>
                          : <span className={`text-[11px] rounded px-1.5 py-0.5 ${STATUS_VIEW[m.status].tone}`} data-testid="module-status">{STATUS_VIEW[m.status].label}</span>}
                      </button>
                    </li>
                  ))}
                </ol>
                {weeks.length > 0 && (
                  <section className="card p-4" aria-label="Timeline" data-testid="timeline">
                    <h2 className="text-sm font-semibold text-slate-700 mb-2">Week by week ({path.preferences.hoursPerWeek} h per week)</h2>
                    <ol className="space-y-1 text-sm">{weeks.map((w) => (
                      <li key={w.week}><strong>Week {w.week}:</strong> {w.items.map((i) => `${i.skill} (${i.hours} h)`).join(', ')}</li>
                    ))}</ol>
                  </section>
                )}
              </div>
              {module && <ModuleDetails module={module} votes={votes} busy={busy} onStatus={(status) => setStatus(module.key, status)}
                onVote={(title, value) => vote(module.key, title, value)} onMore={() => more(module.key)}
                onRetry={() => retryDetails([module.key])} />}
            </div>
          </>
        )}
      </main>
    </div>
  );
}
