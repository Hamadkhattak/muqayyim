import React, { useEffect, useRef, useState } from 'react';
import { skillKeyOf } from '../../components/VerifiedBadge.jsx';
import { useNavigate } from 'react-router-dom';
import { AlertTriangle, BookOpen, CheckCircle2, Loader2, Search } from 'lucide-react';
import Badge, { levelVariant } from '../../components/Badge.jsx';
import { skillVerificationService } from '../../services/skillVerificationService.js';
import { profileService } from '../../services/profileService.js';
import { SEARCH_FROM, SOURCE_LABELS, errorMessage, filterSkills, roleResultText, skillAction } from './quizRules.js';

// Module 7 Part 5a: every profile skill (all sources) with its verified level, today's attempts left and the action.
// Starting a quiz can take 10-20 s (AI writes the questions): one start at a time, double clicks are ignored.

// Module 7/9: each skill shows which SELECTED careers need it ("Required for" / "Optional for"); a career filter puts
// that career's required skills first, then its optional ones, then the rest, and lists the required skills still
// missing with a "Learn" button. When career matching is unavailable the page says so and shows the skills only.
const forCareer = (row, careerId) => (row.neededFor || []).find((n) => n.professionId === careerId)?.kind;
const CAREER_ORDER = { required: 0, optional: 1 };
export const orderForCareer = (rows, careerId) => (!careerId ? rows : rows
  .map((row, i) => ({ row, i, rank: CAREER_ORDER[forCareer(row, careerId)] ?? 2 }))
  .sort((a, b) => a.rank - b.rank || a.i - b.i).map((x) => x.row));

// `highlight` (?skill=<name>): that skill is marked, scrolled to and focused (and kept visible while searching).
export default function MySkillsTab({ onConsentRequired, highlight }) {
  const navigate = useNavigate();
  const [state, setState] = useState({ kind: 'loading' });
  const [query, setQuery] = useState('');
  const [career, setCareer] = useState(''); // '' = all skills
  const [otherOpen, setOtherOpen] = useState(false);
  const [adding, setAdding] = useState(null); // "Add to my skills" in progress (skill name) // career view: "Other skills" collapsed by default
  const [starting, setStarting] = useState(null); // skill being started
  const [error, setError] = useState('');
  const busy = useRef(false);
  const highlighted = useRef(null);
  const highlightKey = highlight ? skillKeyOf(highlight) : null;

  const load = () => skillVerificationService.listSkills()
    .then((res) => setState({ kind: 'ready', rows: res.data, limits: res.limits, careers: res.careers || [],
      matching: res.matching || 'ok' }))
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

  // Module 9: add a skill the user removed but proved in a role assessment — only on click; then reload.
  const addToProfile = async (skill) => {
    setAdding(skill);
    setError('');
    try {
      await profileService.addSkill(skill);
      await load();
    } catch (err) {
      setError(`${skill}: ${errorMessage(err)}`);
    } finally {
      setAdding(null);
    }
  };

  const act = async (row) => {
    const { action } = skillAction(row);
    if (action === 'resume') return navigate(`/skill-verification/quiz/${row.inProgressAttemptId}`);
    if (action === 'grading') return navigate(`/skill-verification/quiz/${row.gradingAttemptId}`);
    if (busy.current) return undefined; // a start is already running
    busy.current = true;
    setStarting(row.skill);
    setError('');
    try {
      const attempt = await skillVerificationService.start({ skill: row.skill, mode: 'full' });
      return navigate(`/skill-verification/quiz/${attempt.id}`);
    } catch (err) {
      if (err.code === 'AI_CONSENT_REQUIRED') return onConsentRequired?.();
      setError(`${row.skill}: ${errorMessage(err)}`);
      if (err.code === 'QUIZ_DAILY_LIMIT') load();
      return undefined;
    } finally {
      busy.current = false;
      setStarting(null);
    }
  };

  if (state.kind === 'loading') return <p className="text-sm text-slate-500 py-4" role="status">Loading your skills…</p>;
  if (state.kind === 'error') return <div className="card p-6 mt-4" role="alert">{state.message}</div>;
  if (!state.rows.length) {
    return (
      <div className="card p-8 mt-4 text-center" data-testid="no-skills">
        <p className="text-slate-700">Your profile has no skills yet.</p>
        <p className="text-sm text-slate-500">Add skills in the Profile Builder or import your CV, then verify them here.</p>
      </div>
    );
  }

  const pinned = highlightKey && state.rows.find((r) => r.skillKey === highlightKey);
  let rows = orderForCareer(filterSkills(state.rows, query), career);
  if (pinned && !rows.includes(pinned)) rows = [pinned, ...rows];
  const careers = state.careers || [];
  const chosen = careers.find((c) => c.professionId === career);
  const learnPath = chosen?.learningPathId ? `/learning-paths/${chosen.learningPathId}` : '/career-matches';
  // Career view (a career chosen and its requirements known): sections instead of one list. "All skills" and
  // matching unavailable keep the single list.
  const careerView = chosen && Array.isArray(chosen.missingRequired) ? groupForCareer(state.rows, chosen, query) : null;
  const othersOpen = otherOpen || Boolean(careerView && pinned && careerView.other.includes(pinned));

  // extra (career view): { careerNote, noteTone, alternatives, requirement, actionLabel } — the career's own role result
  // replaces the latest-of-all-careers one; other held options of an any-of group are a note, not separate rows.
  const renderRow = (row, extra = null) => {
    const action = skillAction(row);
    const label = extra?.actionLabel && ['verify', 'retry'].includes(action.action) ? extra.actionLabel : action.label;
    const isHighlight = row.skillKey === highlightKey;
    return (
      <li key={row.skillKey} ref={isHighlight ? highlighted : undefined} tabIndex={isHighlight ? -1 : undefined}
        className={`card p-4 flex flex-wrap items-center gap-3 outline-none ${isHighlight ? 'ring-2 ring-indigo-500' : ''}`}
        data-testid="skill-row" data-highlighted={isHighlight ? 'true' : undefined}>
        <div className="flex-1 min-w-[12rem] space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <span className="font-medium text-slate-900">{row.skill}</span>
            <span className="text-xs rounded-full bg-slate-100 text-slate-600 px-2 py-0.5" data-testid="source-chip">
              {SOURCE_LABELS[row.source] || row.source}
            </span>
            {row.verified && (
              <Badge variant={levelVariant(row.verified.level)} data-testid="level-badge">
                {row.verified.level} · {Math.round(row.verified.score)} %
              </Badge>
            )}
          </div>
          {extra?.requirement && <p className="text-xs text-slate-500" data-testid="requirement-note">for {extra.requirement}</p>}
          {extra?.careerNote && (
            <p className={`text-xs ${NOTE_TONES[extra.noteTone] || 'text-slate-500'}`} data-testid="career-role-note">{extra.careerNote}</p>
          )}
          {extra?.alternatives?.length > 0 && (
            <p className="text-xs text-slate-500" data-testid="alternatives-note">
              Also held (alternative): {extra.alternatives.map((r) => r.skill).join(', ')}
            </p>
          )}
          {!extra && row.roleAssessment && <RoleResult result={row.roleAssessment} />}
          <NeededFor needed={row.neededFor} />
          <p className="text-xs text-slate-500" data-testid="attempts-left">
            Today: {row.attemptsLeft.full} full and {row.attemptsLeft.practice} practice quizzes left
          </p>
          {action.disabled && action.reason && (
            <p className="text-xs text-amber-700" id={`reason-${row.skillKey}`}>{action.reason}</p>
          )}
        </div>
        <button type="button" className={action.action === 'resume' ? 'btn-primary text-sm' : 'btn-secondary text-sm'}
          disabled={action.disabled || Boolean(starting)} onClick={() => act(row)}
          aria-describedby={action.disabled ? `reason-${row.skillKey}` : undefined}
          aria-label={`${label}: ${row.skill}`}>
          {starting === row.skill ? 'Preparing…' : label}
        </button>
      </li>
    );
  };

  return (
    <div className="space-y-4 pt-4">
      <p className="text-xs text-slate-500">
        Per skill and day: {state.limits?.full ?? 3} full quizzes and {state.limits?.practice ?? 5} practice quizzes
        ({state.limits?.minutes ?? 30} minutes each).
      </p>
      {state.matching === 'unavailable' && (
        <p className="text-xs text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 flex items-center gap-2"
          role="status" data-testid="matching-unavailable">
          <AlertTriangle className="w-4 h-4" aria-hidden="true" />
          Career matching is unavailable right now, so we can&apos;t show which of your careers need each skill.
        </p>
      )}
      {careers.length > 0 && (
        <label className="flex items-center gap-2 text-sm text-slate-700">
          Show skills for
          <select value={career} onChange={(e) => setCareer(e.target.value)} className="input-field py-1 text-sm w-auto"
            data-testid="career-filter">
            <option value="">All skills</option>
            {careers.map((c) => <option key={c.professionId} value={c.professionId}>{c.title}</option>)}
          </select>
        </label>
      )}
      {state.rows.length > SEARCH_FROM && (
        <label className="flex items-center gap-2 card px-3 py-2">
          <Search className="w-4 h-4 text-slate-400" aria-hidden="true" />
          <span className="sr-only">Search skills</span>
          <input type="search" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search skills"
            className="flex-1 outline-none text-sm" data-testid="skill-search" />
        </label>
      )}
      {starting && (
        <div className="card p-4 flex items-center gap-2 text-sm text-indigo-800 bg-indigo-50" role="status" data-testid="preparing">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
          Preparing your quiz for {starting}… This can take 10–20 seconds.
        </div>
      )}
      {error && <p className="text-sm text-red-700" role="alert" data-testid="start-error">{error}</p>}
      {careerView ? (
        <CareerSections view={careerView} title={chosen.title} renderRow={renderRow} othersOpen={othersOpen}
          onToggleOthers={() => setOtherOpen((o) => !o)}
          onLearn={() => navigate(learnPath)} onAdd={addToProfile} adding={adding} />
      ) : (
        <ul className="space-y-2">{rows.map((r) => renderRow(r))}</ul>
      )}
      {rows.length === 0 && <p className="text-sm text-slate-500">No skill matches “{query}”.</p>}
    </div>
  );
}

const keyOf = (name) => skillKeyOf(name || '');
const roleNote = (r, career) => {
  const date = career.roleAssessment?.gradedAt
    ? new Date(career.roleAssessment.gradedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
  return `${roleResultText(r).replace('Role assessment: ', '')} in ${career.title} assessment${date ? `, ${date}` : ''}`;
};

/**
 * Career view: each REQUIRED requirement once (an any-of group such as "React / Angular" is one requirement):
 *   verified    an option is quiz-verified (the only source of the Verified badge)
 *   proven      no option verified, but an option is "strong" in THIS career's latest role assessment
 *   unverified  an option is held (partial / gap role results become a note)
 *   missing     no option held
 * Other held options of the group are an "alternative" note on the requirement's row, never separate to-dos.
 * Then optional skills of the career and the other skills (not needed). `query` filters what is shown only.
 */
export const groupForCareer = (rows, career, query = '') => {
  const byKey = new Map(rows.map((r) => [r.skillKey, r]));
  const role = new Map((career.roleAssessment?.bySkill || []).map((b) => [keyOf(b.skill), b]));
  const requirements = Array.isArray(career.requirements) ? [...career.requirements] : [
    // Older responses without requirements: one per required skill row, plus the missing names.
    ...rows.filter((r) => (r.neededFor || []).some((n) => n.professionId === career.professionId && n.kind === 'required'))
      .map((r) => ({ name: r.skill, options: [r.skill], status: 'matched', via: r.skill })),
    ...(career.missingRequired || []).map((name) => ({ name, options: [name], status: 'missing', via: null })),
  ];
  const used = new Set();
  const out = { missing: [], practice: [], proven: [], unverified: [], verified: [] };
  // The server evaluates each requirement with the SAME rule as Career Readiness (CoreServices requirementStatus.js):
  // status verified / proven / held / missing, the satisfying option (primary) and other held options (alternatives).
  const STATUSES = ['verified', 'proven', 'practice', 'held', 'missing'];
  if (requirements.length && requirements.every((r) => STATUSES.includes(r.status) && 'primary' in r)) {
    for (const req of requirements) {
      const row = req.primary ? byKey.get(keyOf(req.primary)) || null : null;
      const alternatives = (req.alternatives || []).map((n) => byKey.get(keyOf(n))).filter(Boolean);
      [row, ...alternatives].filter(Boolean).forEach((r) => used.add(r.skillKey));
      const group = req.options?.length > 1 ? req.name : null;
      const roleEntry = req.role && req.primary ? { ...req.role, skill: req.primary } : null;
      if (req.status === 'verified') out.verified.push({ req, row, group, alternatives, note: req.note });
      else if (req.status === 'proven') out.proven.push({ req, row, group, alternatives, note: roleEntry ? roleNote(roleEntry, career) : req.note });
      else if (req.status === 'practice') out.practice.push({ req, row, group, alternatives, note: req.note, noteTone: req.role?.label });
      else if (req.status === 'held') out.unverified.push({ req, row, group, alternatives, note: req.note, noteTone: req.role?.label });
      else out.missing.push({ name: req.name, ...(req.note ? { note: req.note } : {}), ...(req.action?.skill ? { addSkill: req.action.skill } : {}),
        ...(req.relatedOnly ? { related: req.relatedVia || true } : {}) });
    }
    requirements.length = 0; // handled
  }
  for (const req of requirements) {
    const names = [...req.options, req.via].filter(Boolean);
    const held = [...new Set(names.map(keyOf))].map((k) => byKey.get(k)).filter(Boolean);
    held.forEach((r) => used.add(r.skillKey));
    const group = req.options.length > 1 ? req.name : null;
    const verified = held.find((r) => r.verified);
    // "Held" = in the CURRENT profile skills: a strong role result proves only a skill the user still has.
    const strongKey = held.map((r) => r.skillKey).find((k) => role.get(k)?.label === 'strong');
    const strongNotHeld = names.map(keyOf).filter((k) => !byKey.has(k)).map((k) => role.get(k)).find((b) => b?.label === 'strong');
    if (verified) {
      out.verified.push({ req, row: verified, group, alternatives: held.filter((r) => r !== verified) });
    } else if (strongKey) {
      const row = byKey.get(strongKey);
      out.proven.push({ req, row, group, alternatives: held.filter((r) => r !== row), note: roleNote(role.get(strongKey), career) });
    } else if (held.length || req.status === 'matched') {
      const row = held[0] || null;
      const result = row && role.get(row.skillKey);
      out.unverified.push({ req, row, group, alternatives: held.slice(1),
        note: result ? roleNote(result, career) : null, noteTone: result?.label });
    } else {
      out.missing.push({ name: req.name, ...(strongNotHeld ? {
        note: `not in your profile, but you scored ${roleResultText(strongNotHeld).replace('Role assessment: ', '')} in the ${career.title} assessment`,
        addSkill: strongNotHeld.skill } : {}) });
    }
  }
  const kind = (r) => (r.neededFor || []).find((n) => n.professionId === career.professionId)?.kind;
  const rest = rows.filter((r) => !used.has(r.skillKey));
  const q = query.trim().toLowerCase();
  const show = (text) => !q || String(text || '').toLowerCase().includes(q);
  const showItem = (i) => show(i.req.name) || show(i.row?.skill) || i.alternatives.some((r) => show(r.skill));
  return {
    missing: out.missing.filter((m) => show(m.name)),
    practice: out.practice.filter(showItem),
    proven: out.proven.filter(showItem),
    unverified: out.unverified.filter(showItem),
    verified: out.verified.filter(showItem),
    optional: rest.filter((r) => kind(r) === 'optional' && show(r.skill)),
    other: rest.filter((r) => kind(r) !== 'optional' && show(r.skill)),
    counts: { verified: out.verified.length, proven: out.proven.length, practice: out.practice.length, unverified: out.unverified.length,
      missing: out.missing.length },
  };
};

const NOTE_TONES = { strong: 'text-teal-700', partial: 'text-amber-700', gap: 'text-rose-700' };

const TONES = {
  red: 'border-rose-200 bg-rose-50/40', teal: 'border-teal-200 bg-teal-50/60', amber: 'border-amber-200 bg-amber-50/50', green: 'border-emerald-200 bg-emerald-50/60',
  neutral: 'border-slate-200 bg-white',
};
function Section({ tone, title, testId, children }) {
  return (
    <section className={`card p-4 space-y-3 ${TONES[tone]}`} data-testid={testId} data-tone={tone} aria-label={title}>
      <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
      {children}
    </section>
  );
}
const AllGood = ({ testId, children }) => (
  <p className="text-sm font-medium text-emerald-800 flex items-center gap-2" data-testid={testId}>
    <CheckCircle2 className="w-4 h-4" aria-hidden="true" /> {children}
  </p>
);

function CareerSections({ view, title, renderRow, othersOpen, onToggleOthers, onLearn, onAdd, adding }) {
  const { verified: v, proven: p, practice: n = 0, unverified: u, missing: m } = view.counts;
  const item = (i, extra = {}) => (i.row
    ? renderRow(i.row, { requirement: i.group, careerNote: i.note, noteTone: i.noteTone, alternatives: i.alternatives, ...extra })
    : (
      <li key={i.req.name} className="card p-4 text-sm text-slate-800" data-testid="requirement-item">
        {i.req.name}{i.note && <span className="block text-xs text-teal-700" data-testid="career-role-note">{i.note}</span>}
      </li>
    ));
  return (
    <div className="space-y-4" data-testid="career-sections">
      <p className="text-sm text-slate-700" data-testid="career-status">
        <strong>{title}</strong>: {v + p + n + u + m} required — ✅ {v} verified · 🔷 {p} proven in role assessment · 🟡 {u} not yet verified
        {n > 0 ? ` · 🟠 ${n} need${n === 1 ? 's' : ''} practice` : ''}{' '}· 🔴 {m} missing
      </p>

      <section className={`card p-4 space-y-2 ${view.missing.length ? TONES.red : TONES.green}`} data-testid="missing-box"
        data-state={view.missing.length ? 'missing' : 'none'} aria-label="Missing for this career">
        {!view.missing.length ? <AllGood testId="no-missing">✓ No missing skills for this career</AllGood> : (
          <>
            <h3 className="text-sm font-semibold text-rose-800 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4" aria-hidden="true" /> Missing for this career
            </h3>
            <ul className="space-y-1.5">
              {view.missing.map((m) => (
                <li key={m.name} className="flex items-center justify-between gap-2 text-sm text-slate-800" data-testid="missing-skill">
                  <span>
                    {m.name}
                    {m.note && <span className="block text-xs text-teal-700" data-testid="missing-note">{m.note}</span>}
                  </span>
                  <span className="flex gap-2 shrink-0">
                    {m.addSkill && (
                      <button type="button" className="btn-primary text-xs py-1 px-2" disabled={Boolean(adding)}
                        onClick={() => onAdd(m.addSkill)} aria-label={`Add ${m.addSkill} to my skills`}>
                        {adding === m.addSkill ? 'Adding…' : 'Add to my skills'}
                      </button>
                    )}
                    <button type="button" className="btn-secondary text-xs py-1 px-2 inline-flex items-center gap-1"
                      onClick={onLearn} aria-label={`Learn ${m.name}`}>
                      <BookOpen className="w-3 h-3" aria-hidden="true" /> Learn
                    </button>
                  </span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      {view.practice.length > 0 && (
        <Section tone="amber" title="Needs practice (weak in the role assessment)" testId="practice-section">
          <ul className="space-y-2">{view.practice.map((i) => item(i))}</ul>
        </Section>
      )}

      <Section tone={view.unverified.length ? 'amber' : 'green'} title="Not yet verified" testId="unverified-section">
        {!view.unverified.length ? <AllGood testId="all-verified">✓ All required skills verified</AllGood>
          : <ul className="space-y-2">{view.unverified.map((i) => item(i))}</ul>}
      </Section>

      {view.proven.length > 0 && (
        <Section tone="teal" title="Proven in role assessment" testId="proven-section">
          <ul className="space-y-2">{view.proven.map((i) => item(i, { noteTone: 'strong', actionLabel: 'Verify for a full badge' }))}</ul>
        </Section>
      )}

      {view.verified.length > 0 && (
        <Section tone="green" title="Verified" testId="verified-section">
          <ul className="space-y-2">{view.verified.map((i) => item(i))}</ul>
        </Section>
      )}

      {view.optional.length > 0 && (
        <Section tone="neutral" title="Optional for this career" testId="optional-section">
          <ul className="space-y-2">{view.optional.map((r) => renderRow(r))}</ul>
        </Section>
      )}

      {view.other.length > 0 && (
        <div className="space-y-2">
          <button type="button" className="text-sm text-slate-600 hover:text-slate-900 inline-flex items-center gap-1"
            aria-expanded={othersOpen} aria-controls="other-skills" onClick={onToggleOthers} data-testid="other-toggle">
            {othersOpen ? '▾' : '▸'} Other skills (not needed for this career) ({view.other.length})
          </button>
          {othersOpen && <ul className="space-y-2" id="other-skills" data-testid="other-section">{view.other.map((r) => renderRow(r))}</ul>}
        </div>
      )}
    </div>
  );
}

function NeededFor({ needed }) {
  const required = (needed || []).filter((n) => n.kind === 'required').map((n) => n.title);
  const optional = (needed || []).filter((n) => n.kind === 'optional').map((n) => n.title);
  if (!required.length && !optional.length) return null;
  return (
    <div className="flex items-center gap-2 flex-wrap">
      {required.length > 0 && <Badge variant="intermediate" data-testid="required-for">Required for: {required.join(', ')}</Badge>}
      {optional.length > 0 && <Badge variant="neutral" data-testid="optional-for">Optional for: {optional.join(', ')}</Badge>}
    </div>
  );
}

const ROLE_OUTLINE = { strong: 'border-emerald-400 text-emerald-700', partial: 'border-amber-400 text-amber-700', gap: 'border-rose-400 text-rose-700' };

// A role-assessment result for one skill: an OUTLINED badge (the Verified badge is filled) on its own secondary line,
// after the Verified badge. It never means the skill is verified.
function RoleResult({ result }) {
  const date = result.gradedAt ? new Date(result.gradedAt).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
  return (
    <div className="flex items-center gap-2 flex-wrap" data-testid="role-result">
      <span className={`inline-flex items-center rounded-full border bg-white px-2 py-0.5 text-xs font-medium ${ROLE_OUTLINE[result.label] || 'border-slate-300 text-slate-600'}`}
        data-testid="role-badge" data-label={result.label}>
        {roleResultText(result)}
      </span>
      <span className="text-xs text-slate-500" data-testid="role-note">
        from {result.roleTitle} assessment{date ? `, ${date}` : ''}
      </span>
    </div>
  );
}
