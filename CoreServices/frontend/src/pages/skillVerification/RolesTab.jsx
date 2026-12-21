import React, { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { Info, Loader2, Search } from 'lucide-react';
import Badge from '../../components/Badge.jsx';
import { skillVerificationService } from '../../services/skillVerificationService.js';
import { ROLE_LIST_PAGE, ROLE_NOTE, errorMessage, filterRoles, formatDate, roleAction } from './quizRules.js';

// Module 7 Part 5b: role assessment — each career match with its match %, the latest readiness and today's attempts
// left. Starting builds 3 questions per role skill (up to 10 skills), which can take up to a minute (the gateway allows
// 120 s, Core 100 s, the browser has no timeout); one start at a time.
// `highlight` (?role=<professionId>) marks and scrolls to one role.

export default function RolesTab({ onConsentRequired, highlight }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [showAll, setShowAll] = useState(false);
  const [starting, setStarting] = useState(null);
  const [error, setError] = useState('');
  const busy = useRef(false);
  const highlighted = useRef(null);

  const load = () => skillVerificationService.listRoles()
    .then((res) => setState({ kind: 'ready', rows: res.data, limits: res.limits }))
    .catch((err) => {
      if (err.code === 'AI_CONSENT_REQUIRED') return onConsentRequired?.();
      return setState({ kind: 'error', message: errorMessage(err) });
    });

  useEffect(() => { load(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (state.kind === 'ready' && highlighted.current) {
      highlighted.current.scrollIntoView?.({ block: 'center' });
      highlighted.current.focus?.();
    }
  }, [state.kind]);

  const act = async (row) => {
    const { action } = roleAction(row, state.limits?.role);
    if (action === 'resume') return navigate(`/skill-verification/quiz/${row.inProgressAttemptId}`);
    if (busy.current) return undefined;
    busy.current = true;
    setStarting(row.title);
    setError('');
    try {
      const attempt = await skillVerificationService.start({ mode: 'role', professionId: row.professionId });
      return navigate(`/skill-verification/quiz/${attempt.id}`);
    } catch (err) {
      if (err.code === 'AI_CONSENT_REQUIRED') return onConsentRequired?.();
      setError(`${row.title}: ${errorMessage(err)}`);
      if (['QUIZ_DAILY_LIMIT', 'ROLE_NOT_MATCHED'].includes(err.code)) load();
      return undefined;
    } finally {
      busy.current = false;
      setStarting(null);
    }
  };

  if (state.kind === 'loading') return <p className="text-sm text-slate-500 py-4" role="status">Loading your career matches…</p>;
  if (state.kind === 'error') return <div className="card p-6 mt-4" role="alert">{state.message}</div>;
  if (!state.rows.length) {
    return (
      <div className="card p-8 mt-4 text-center space-y-2" data-testid="no-roles">
        <p className="text-slate-700">Select a career on Career Matches to unlock its assessment.</p>
        <Link to="/career-matches" className="text-sm text-indigo-700 underline">Go to Career Matches</Link>
      </div>
    );
  }

  const filtered = filterRoles(state.rows, query);
  const pinned = highlight && filtered.find((r) => r.professionId === highlight);
  let rows = showAll || query ? filtered : filtered.slice(0, ROLE_LIST_PAGE);
  if (pinned && !rows.includes(pinned)) rows = [pinned, ...rows];
  return (
    <div className="space-y-4 pt-4">
      <p className="text-sm text-slate-600 flex items-start gap-2" data-testid="role-note">
        <Info className="w-4 h-4 mt-0.5 flex-shrink-0 text-indigo-500" aria-hidden="true" /> {ROLE_NOTE}
      </p>
      <p className="text-xs text-slate-500">
        Per role and day: {state.limits?.role ?? 2} assessments ({state.limits?.minutes ?? 40} minutes, up to
        {' '}{state.limits?.maxSkills ?? 10} skills, 3 questions each).
      </p>
      {state.rows.length > ROLE_LIST_PAGE && (
        <label className="flex items-center gap-2 card px-3 py-2">
          <Search className="w-4 h-4 text-slate-400" aria-hidden="true" />
          <span className="sr-only">Search careers</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search careers"
            className="flex-1 outline-none text-sm" data-testid="role-search" />
        </label>
      )}
      {starting && (
        <div className="card p-4 flex items-center gap-2 text-sm text-indigo-800 bg-indigo-50" role="status" data-testid="preparing-role">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Preparing your assessment for {starting}… this can take up to a minute.
        </div>
      )}
      {error && <p className="text-sm text-red-700" role="alert" data-testid="role-error">{error}</p>}
      <ul className="space-y-2">
        {rows.map((row) => {
          const action = roleAction(row, state.limits?.role);
          const isHighlight = row.professionId === highlight;
          return (
            <li key={row.professionId} ref={isHighlight ? highlighted : undefined} tabIndex={isHighlight ? -1 : undefined}
              className={`card p-4 flex flex-wrap items-center gap-3 outline-none ${isHighlight ? 'ring-2 ring-indigo-500' : ''}`}
              data-testid="role-row" data-highlighted={isHighlight ? 'true' : undefined}>
              <div className="flex-1 min-w-[12rem] space-y-1">
                <div className="flex items-center gap-2 flex-wrap">
                  <span className="font-medium text-slate-900">{row.title}</span>
                  <Badge variant="neutral" data-testid="match-score">Match {Math.round(row.matchScore)} %</Badge>
                  {row.latest && (
                    <Badge variant="intermediate" data-testid="readiness">
                      Readiness {Math.round(row.latest.readiness)} % · {formatDate(row.latest.gradedAt)}
                    </Badge>
                  )}
                </div>
                <p className="text-xs text-slate-500" data-testid="role-attempts-left">
                  Today: {row.attemptsLeft} assessment{row.attemptsLeft === 1 ? '' : 's'} left
                </p>
                {action.disabled && action.reason && (
                  <p className="text-xs text-amber-700" id={`role-reason-${row.professionId}`}>{action.reason}</p>
                )}
              </div>
              <button type="button" className={action.action === 'resume' ? 'btn-primary text-sm' : 'btn-secondary text-sm'}
                disabled={action.disabled || Boolean(starting)} onClick={() => act(row)}
                aria-describedby={action.disabled ? `role-reason-${row.professionId}` : undefined}
                aria-label={`${action.label}: ${row.title}`}>
                {starting === row.title ? 'Preparing…' : action.label}
              </button>
            </li>
          );
        })}
      </ul>
      {!query && !showAll && filtered.length > ROLE_LIST_PAGE && (
        <button type="button" className="btn-secondary text-sm" onClick={() => setShowAll(true)}>
          Show all {filtered.length} careers
        </button>
      )}
      {rows.length === 0 && <p className="text-sm text-slate-500">No career matches “{query}”.</p>}
    </div>
  );
}
