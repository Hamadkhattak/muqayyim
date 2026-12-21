import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import {
  AlertTriangle, ArrowLeft, ArrowRight, CheckCircle2, Compass, Gauge, GraduationCap, Lightbulb, Mic, RefreshCw, Target,
} from 'lucide-react';
import {
  PolarAngleAxis, RadialBar, RadialBarChart,
} from 'recharts';
import Navbar from '../../components/Navbar.jsx';
import InterviewHistoryChart, { pointsFromHistory } from '../../components/interview/InterviewHistoryChart.jsx';
import Badge, { levelVariant as skillLevelVariant } from '../../components/Badge.jsx';
import { readinessService } from '../../services/readinessService.js';
import { profileService } from '../../services/profileService.js';
import {
  COMPONENTS, INTERVIEW_CATEGORIES, formulaText, weightsOf, detailText, levelVariant, nullReason, percentText, startAction,
  statusText,
} from './readinessRules.js';

// Module 9 — Career Readiness Dashboard (Mockup M10, FR11.1–FR11.9): one page per selected career with the readiness
// score and its four parts, next steps, strengths and gaps, top matches, learning progress and interview performance.
// The data comes from GET /api/readiness (an aggregator in CoreServices). It is fetched again on window focus and
// when the tab becomes visible, so finished quizzes, modules and interviews show up (FR11.7). A widget whose source
// is unavailable shows its own message; the rest of the page still works (FR11.9).

function StateBox({ icon: Icon = AlertTriangle, title, children, testId }) {
  return (
    <div className="card p-8 text-center space-y-3" role="status" data-testid={testId}>
      <Icon className="w-8 h-8 mx-auto text-indigo-500" aria-hidden="true" />
      <h2 className="text-lg font-semibold text-slate-900">{title}</h2>
      <div className="text-sm text-slate-600 space-y-3">{children}</div>
    </div>
  );
}

function Widget({ title, icon: Icon, children, testId, className = '' }) {
  return (
    <section className={`card p-5 space-y-4 ${className}`} data-testid={testId} aria-label={title}>
      <h2 className="text-lg font-bold text-slate-900 flex items-center gap-2">
        {Icon && <Icon className="w-5 h-5 text-indigo-600" aria-hidden="true" />} {title}
      </h2>
      {children}
    </section>
  );
}

const WidgetError = ({ children, testId }) => (
  <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-start gap-2" role="alert" data-testid={testId}>
    <AlertTriangle className="w-4 h-4 mt-0.5 shrink-0" aria-hidden="true" /> {children}
  </p>
);

const Bar = ({ value, label }) => (
  <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-label={label}
    aria-valuemin={0} aria-valuemax={100} aria-valuenow={typeof value === 'number' ? Math.round(value) : undefined}>
    <div className="h-full bg-indigo-500 rounded-full" style={{ width: `${Math.max(0, Math.min(100, value || 0))}%` }} />
  </div>
);

function ScoreGauge({ readiness, level }) {
  const value = typeof readiness === 'number' ? readiness : 0;
  return (
    <div className="relative w-[220px] h-[220px] mx-auto" data-testid="readiness-gauge">
      <RadialBarChart width={220} height={220} innerRadius={78} outerRadius={100} startAngle={90} endAngle={-270}
        data={[{ name: 'Readiness', value }]}>
        <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
        <RadialBar dataKey="value" cornerRadius={8} fill="#4f46e5" background={{ fill: '#e2e8f0' }} isAnimationActive={false} />
      </RadialBarChart>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className="text-4xl font-bold text-slate-900" data-testid="readiness-percent">{percentText(readiness)}</span>
        {level && <Badge variant={levelVariant(level)} className="mt-1" data-testid="readiness-level">{level}</Badge>}
      </div>
    </div>
  );
}

function ComponentRow({ name, label, weight, component, professionId }) {
  const status = statusText(component);
  const detail = detailText(name, component);
  const action = component?.status === 'not_started' ? startAction(name, professionId) : null;
  return (
    <li className="space-y-1" data-testid={`component-${name}`}>
      <div className="flex items-center justify-between gap-2 text-sm">
        <span className="font-medium text-slate-800">{label} <span className="text-slate-400 font-normal">({weight}%)</span></span>
        <span className="font-semibold text-slate-900">{component?.score === null ? '—' : percentText(component?.score)}</span>
      </div>
      <Bar value={component?.score} label={`${label} score`} />
      <div className="flex items-center justify-between gap-2 text-xs text-slate-500 min-h-[1.5rem]">
        <span>
          {status && <span className="font-medium text-slate-700" data-testid={`component-${name}-status`}>{status}</span>}
          {status && detail ? ' · ' : ''}{detail}
        </span>
        {action && (
          <Link to={action.path} className="btn-secondary text-xs py-1 px-2" data-testid={`component-${name}-action`}>{action.label}</Link>
        )}
      </div>
    </li>
  );
}

function ScoreWidget({ data }) {
  const sel = data.selected;
  return (
    <Widget title={`Readiness for ${sel.title}`} icon={Gauge} testId="score-widget">
      <div className="grid md:grid-cols-[240px_1fr] gap-6 items-center">
        <div className="space-y-2 text-center">
          <ScoreGauge readiness={sel.readiness} level={sel.level} />
          {sel.readiness === null && (
            <div data-testid="readiness-null">
              <p className="font-semibold text-slate-800">Can&apos;t calculate right now</p>
              <p className="text-xs text-slate-500">{nullReason(data.components)}</p>
            </div>
          )}
        </div>
        <div className="space-y-3">
          <ul className="space-y-3">
            {COMPONENTS.map((c) => ({ ...c, weight: weightsOf(data.weights)[c.key] })).map((c) => (
              <ComponentRow key={c.key} name={c.key} label={c.label} weight={c.weight} component={data.components?.[c.key]}
                professionId={sel.professionId} />
            ))}
          </ul>
          <p className="text-xs text-slate-500" data-testid="formula">{formulaText(data.weights)}</p>
        </div>
      </div>
    </Widget>
  );
}

function NextSteps({ recommendations }) {
  const navigate = useNavigate();
  return (
    <Widget title="Next steps" icon={Lightbulb} testId="next-steps">
      {!recommendations?.length ? <p className="text-sm text-slate-500">Nothing to do right now — well done.</p> : (
        <ul className="grid gap-3 md:grid-cols-2">
          {recommendations.map((r, i) => (
            <li key={`${r.type}-${i}`} className="border border-slate-200 rounded-lg p-4 flex flex-col gap-2" data-testid="recommendation">
              <p className="font-semibold text-slate-900">{r.title}</p>
              <p className="text-sm text-slate-600 flex-1">{r.reason}</p>
              {r.action?.path && (
                <button type="button" className="btn-primary text-sm self-start inline-flex items-center gap-2"
                  onClick={() => navigate(r.action.path)}>
                  {r.action.label} <ArrowRight className="w-4 h-4" aria-hidden="true" />
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

function StrengthsGaps({ strengths, gaps, matchesOk, onAdded }) {
  const [adding, setAdding] = useState(null);
  const [addError, setAddError] = useState('');
  const add = async (skill) => {
    setAdding(skill);
    setAddError('');
    try {
      await profileService.addSkill(skill); // only on click; never verifies the skill
      await onAdded?.();
    } catch (err) {
      setAddError(err?.message || 'Could not add the skill.');
    } finally {
      setAdding(null);
    }
  };
  return (
    <Widget title="Strengths and gaps" icon={Target} testId="strengths-gaps">
      {!matchesOk && <WidgetError testId="strengths-error">Career skills are unavailable right now; this list may be incomplete.</WidgetError>}
      <div className="grid md:grid-cols-2 gap-6">
        <div>
          <h3 className="text-sm font-semibold text-emerald-700 mb-2">Strengths</h3>
          {!strengths.length ? <p className="text-sm text-slate-500">No strengths for this career yet.</p> : (
            <ul className="space-y-1.5" data-testid="strengths">
              {strengths.map((s) => (
                <li key={s.skill} className="flex items-center gap-2 text-sm text-slate-800">
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" aria-hidden="true" /> {s.skill}
                  {s.level && <Badge variant={skillLevelVariant(s.level)}>Verified · {s.level}</Badge>}
                  {s.source === 'role_assessment' && <Badge>Role assessment</Badge>}
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <h3 className="text-sm font-semibold text-rose-700 mb-2">Gaps</h3>
          {addError && <p className="text-xs text-red-700" role="alert">{addError}</p>}
          {!gaps.length ? <p className="text-sm text-slate-500">No gaps found.</p> : (
            <ul className="space-y-1.5" data-testid="gaps">
              {gaps.map((g) => (
                <li key={g.skill} className="text-sm text-slate-800" data-testid="gap">
                  <span className="flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 text-rose-500" aria-hidden="true" /> {g.skill}
                    {g.source === 'practice' ? <Badge variant="developing">Needs practice</Badge>
                      : g.source === 'related' ? <Badge variant="not_yet">Missing (related only)</Badge>
                        : <Badge variant="not_yet">Missing</Badge>}
                  </span>
                  {g.source === 'practice' && g.label && <span className="block text-xs text-amber-800 ml-6" data-testid="gap-label">{g.label}</span>}
                  {g.source === 'practice' && g.action?.path && (
                    <Link to={g.action.path} className="btn-secondary text-xs py-1 px-2 ml-6 mt-1 inline-block" data-testid="gap-verify">
                      {g.action.label} {g.skill}
                    </Link>
                  )}
                  {g.note && <span className="block text-xs text-teal-700 ml-6" data-testid="gap-note">{g.note}</span>}
                  {g.action?.label === 'Add to my skills' && (
                    <button type="button" className="btn-secondary text-xs py-1 px-2 ml-6 mt-1" disabled={Boolean(adding)}
                      onClick={() => add(g.action.skill)} aria-label={`Add ${g.action.skill} to my skills`}>
                      {adding === g.action.skill ? 'Adding…' : 'Add to my skills'}
                    </button>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </Widget>
  );
}

function TopMatches({ matches, ok }) {
  return (
    <Widget title="Top career matches" icon={Compass} testId="top-matches">
      {!ok ? <WidgetError testId="matches-error">Career matches are unavailable right now. Please try again shortly.</WidgetError>
        : !matches.length ? <p className="text-sm text-slate-500">No career matches yet.</p> : (
          <ul className="space-y-3">
            {matches.map((m) => (
              <li key={m.professionId} className="space-y-1" data-testid="top-match">
                <div className="flex items-center justify-between gap-2 text-sm">
                  <span className="text-slate-800 flex items-center gap-2">{m.title} {m.selected && <Badge variant="intermediate">Selected</Badge>}</span>
                  <span className="font-semibold">{percentText(m.score)}</span>
                </div>
                <Bar value={m.score} label={`${m.title} match`} />
              </li>
            ))}
          </ul>
        )}
      <Link to="/career-matches" className="text-sm text-indigo-600 hover:underline">All career matches</Link>
    </Widget>
  );
}

function LearningProgress({ paths }) {
  return (
    <Widget title="Learning progress" icon={GraduationCap} testId="learning-progress">
      {!paths.length ? (
        <div className="text-sm text-slate-500 space-y-2">
          <p>No learning paths yet.</p>
          <Link to="/career-matches" className="btn-secondary text-sm">Create a learning path</Link>
        </div>
      ) : (
        <ul className="space-y-4">
          {paths.map((p) => (
            <li key={p.id} className="space-y-1" data-testid="learning-path">
              <div className="flex items-center justify-between gap-2 text-sm">
                <Link to={`/learning-paths/${p.id}`} className="font-medium text-slate-800 hover:text-indigo-600">{p.title}</Link>
                <span className="text-slate-600">{p.progress.completed} of {p.progress.total} done</span>
              </div>
              <Bar value={p.progress.percent} label={`${p.title} progress`} />
              {p.pending?.length > 0 && <p className="text-xs text-slate-500">Next: {p.pending.join(', ')}</p>}
            </li>
          ))}
        </ul>
      )}
    </Widget>
  );
}

function InterviewPerformance({ interviews, ok, roleTitle, roleId }) {
  let body;
  if (!ok) {
    body = <WidgetError testId="interviews-error">Mock interview results are unavailable right now. Please try again shortly.</WidgetError>;
  } else if (!interviews?.completed) {
    body = (
      <div className="text-sm text-slate-500 space-y-2" data-testid="interviews-empty">
        <p>No completed mock interviews yet.</p>
        <Link to="/interview" className="btn-primary text-sm">Practise an interview</Link>
      </div>
    );
  } else {
    const latest = interviews.latest || {};
    body = (
      <div className="space-y-4">
        <div className="flex flex-wrap gap-4 text-sm" data-testid="interview-latest">
          <span>Latest total: <strong>{percentText(latest.total)}</strong></span>
          {INTERVIEW_CATEGORIES.map((c) => (
            <span key={c.key} className="text-slate-600">{c.label}: <strong>{percentText(latest[c.key])}</strong></span>
          ))}
        </div>
        <p className="text-sm text-slate-600" data-testid="interview-role-average">
          {interviews.role?.avgLast3Total != null
            ? <>Average for {roleTitle} (last {Math.min(3, interviews.role.completed)}): <strong>{percentText(interviews.role.avgLast3Total)}</strong></>
            : <>No mock interview for {roleTitle} yet.</>}
        </p>
        <div data-testid="interview-chart">
          <InterviewHistoryChart points={pointsFromHistory(interviews.history)} careerFilter="toggle" roleId={roleId}
            roleTitle={roleTitle} categoryToggles />
        </div>
      </div>
    );
  }
  return <Widget title="Interview performance" icon={Mic} testId="interview-performance">{body}</Widget>;
}

export default function CareerReadinessPage() {
  const [state, setState] = useState({ kind: 'loading' });
  const [data, setData] = useState(null);
  const roleRef = useRef(null); // the career being shown; kept for the refreshes
  const requestRef = useRef(0);

  const load = useCallback(async (roleId = roleRef.current, { quiet = false } = {}) => {
    const id = ++requestRef.current;
    if (!quiet) setState({ kind: 'loading' });
    try {
      const result = await readinessService.getReadiness(roleId || undefined);
      if (id !== requestRef.current) return; // a newer request is on its way
      roleRef.current = result.selectedRoleId;
      setData(result);
      setState({ kind: 'ready' });
    } catch (error) {
      if (id !== requestRef.current) return;
      if (quiet && data) return; // keep showing the last good data on a failed background refresh
      setState({ kind: 'error', message: error?.message || 'Could not load your career readiness.' });
    }
  }, [data]);

  useEffect(() => {
    load(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // FR11.7: fresh data when the user comes back to the page (another tab, a finished quiz or interview).
  useEffect(() => {
    const refresh = () => { if (!document.hidden) load(undefined, { quiet: true }); };
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [load]);

  const choose = (professionId) => {
    if (professionId === roleRef.current) return;
    roleRef.current = professionId;
    load(professionId, { quiet: true });
  };

  return (
    <div className="min-h-screen bg-slate-50">
      <Navbar />
      <main>
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8 space-y-6">
          <div className="flex items-center justify-between gap-3 flex-wrap">
            <div>
              <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
                <Gauge className="w-6 h-6 text-indigo-600" aria-hidden="true" /> Career readiness
              </h1>
              <p className="text-sm text-slate-500">How ready you are for the careers you chose, and what to do next.</p>
            </div>
            <Link to="/dashboard" className="btn-secondary text-sm inline-flex items-center gap-2" data-testid="dashboard-link">
              <ArrowLeft className="w-4 h-4" aria-hidden="true" /> Back to dashboard
            </Link>
          </div>

          {state.kind === 'loading' && <StateBox icon={RefreshCw} title="Loading your career readiness…" testId="state-loading" />}

          {state.kind === 'error' && (
            <StateBox title="Your career readiness could not be loaded" testId="state-error">
              <p>{state.message}</p>
              <button type="button" className="btn-secondary text-sm inline-flex items-center gap-2" onClick={() => load()}>
                <RefreshCw className="w-4 h-4" aria-hidden="true" /> Try again
              </button>
            </StateBox>
          )}

          {state.kind === 'ready' && data && !data.roles.length && (
            <StateBox icon={Compass} title="Select a career in Career Matches to see how ready you are" testId="state-no-careers">
              <p>Readiness is measured for the careers you choose to work towards.</p>
              <Link to="/career-matches" className="btn-primary text-sm inline-flex items-center gap-2">
                <Compass className="w-4 h-4" aria-hidden="true" /> Open career matches
              </Link>
            </StateBox>
          )}

          {state.kind === 'ready' && data && data.roles.length > 0 && (
            <>
              <div className="flex flex-wrap gap-2" role="group" aria-label="Your selected careers" data-testid="career-selector">
                {data.roles.map((r) => {
                  const active = r.professionId === data.selectedRoleId;
                  return (
                    <button key={r.professionId} type="button" aria-pressed={active} onClick={() => choose(r.professionId)}
                      data-testid="career-chip"
                      className={`rounded-full border px-4 py-1.5 text-sm inline-flex items-center gap-2 ${active
                        ? 'bg-indigo-600 text-white border-indigo-600' : 'bg-white text-slate-700 border-slate-300 hover:border-indigo-400'}`}>
                      {r.title} <span className="font-semibold">{percentText(r.readiness)}</span>
                      {r.level && <span className={active ? 'text-indigo-100' : 'text-slate-500'}>· {r.level}</span>}
                    </button>
                  );
                })}
              </div>
              {data.selected && <ScoreWidget data={data} />}
              <NextSteps recommendations={data.recommendations} />
              <div className="grid lg:grid-cols-2 gap-6">
                <StrengthsGaps strengths={data.strengths || []} gaps={data.gaps || []} matchesOk={data.sections?.matches === 'ok'}
                  onAdded={() => load(undefined, { quiet: true })} />
                <TopMatches matches={data.topMatches || []} ok={data.sections?.matches === 'ok'} />
                <LearningProgress paths={data.learningPaths || []} />
                <InterviewPerformance interviews={data.interviews} ok={data.sections?.interviews === 'ok'}
                  roleTitle={data.selected?.title} roleId={data.selectedRoleId} />
              </div>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
