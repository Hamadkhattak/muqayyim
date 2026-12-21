import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowRight, Gauge, RefreshCw } from 'lucide-react';
import Badge from '../Badge.jsx';
import { readinessService } from '../../services/readinessService.js';
import { levelVariant, percentText } from '../../pages/readiness/readinessRules.js';

// Module 9: the Dashboard's compact "Career readiness" card — the closest career, its readiness and level, the top
// next step and a link to the full page. Loads on its own: loading or an error here never affects the other cards.
export default function ReadinessCard() {
  const navigate = useNavigate();
  const [state, setState] = useState({ kind: 'loading' });

  const load = useCallback(async () => {
    setState({ kind: 'loading' });
    try {
      setState({ kind: 'ready', data: await readinessService.getReadiness() });
    } catch {
      setState({ kind: 'error' });
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  let body;
  if (state.kind === 'loading') {
    body = <p className="text-sm text-slate-500" role="status" data-testid="readiness-card-loading">Loading your readiness…</p>;
  } else if (state.kind === 'error') {
    body = (
      <div className="space-y-2" data-testid="readiness-card-error">
        <p className="text-sm text-slate-600" role="alert">Your career readiness could not be loaded.</p>
        <button type="button" className="btn-secondary text-sm inline-flex items-center gap-2" onClick={load}>
          <RefreshCw className="w-4 h-4" aria-hidden="true" /> Try again
        </button>
      </div>
    );
  } else if (!state.data.roles.length) {
    body = (
      <div className="space-y-2" data-testid="readiness-card-empty">
        <p className="text-sm text-slate-600">Select a career in Career Matches to see how ready you are.</p>
        <Link to="/career-matches" className="btn-primary text-sm">Open career matches</Link>
      </div>
    );
  } else {
    const d = state.data;
    const role = d.roles.find((r) => r.professionId === (d.closest || d.selectedRoleId)) || d.roles[0];
    const top = d.recommendations?.[0];
    body = (
      <div className="space-y-3" data-testid="readiness-card-ready">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-xs text-slate-500">{d.closest ? 'Closest career' : 'Your career'}</p>
            <p className="font-semibold text-slate-900">{role.title}</p>
          </div>
          <div className="text-right">
            <p className="text-2xl font-bold text-slate-900">{role.readiness === null ? '—' : percentText(role.readiness)}</p>
            {role.level ? <Badge variant={levelVariant(role.level)}>{role.level}</Badge>
              : <span className="text-xs text-slate-500">Can&apos;t calculate right now</span>}
          </div>
        </div>
        {top && (
          <div className="border border-slate-200 rounded-lg p-3 space-y-2">
            <p className="text-sm font-medium text-slate-800">Next step: {top.title}</p>
            {top.action?.path && (
              <button type="button" className="btn-secondary text-xs py-1 px-2 inline-flex items-center gap-1" onClick={() => navigate(top.action.path)}>
                {top.action.label} <ArrowRight className="w-3 h-3" aria-hidden="true" />
              </button>
            )}
          </div>
        )}
      </div>
    );
  }

  return (
    <section className="card p-6 space-y-4" data-testid="readiness-card" aria-label="Career readiness">
      <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
        <Gauge className="w-5 h-5 text-indigo-600" aria-hidden="true" /> Career readiness
      </h2>
      {body}
      <Link to="/career-readiness" className="text-sm text-indigo-600 hover:underline inline-flex items-center gap-1">
        View readiness dashboard <ArrowRight className="w-4 h-4" aria-hidden="true" />
      </Link>
    </section>
  );
}
