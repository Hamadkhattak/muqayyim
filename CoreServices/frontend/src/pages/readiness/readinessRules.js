// Career Readiness Dashboard (Module 9): display rules shared by the page and the dashboard card. Pure functions.

// Weights match CoreServices config/readiness.js (shown to the user; the server does the scoring).
export const COMPONENTS = [
  { key: 'proof', label: 'Skill proof', weight: 40 },
  { key: 'match', label: 'Skill match', weight: 20 },
  { key: 'interview', label: 'Interview', weight: 25 },
  { key: 'learning', label: 'Learning', weight: 15 },
];
export const FORMULA = 'How readiness is calculated: 40% skill proof + 20% skill match + 25% interview + 15% learning';

/** The weights the server used (GET /api/readiness → weights, audit L2), else the defaults above. */
export const weightsOf = (serverWeights) => Object.fromEntries(COMPONENTS.map((c) => [c.key, serverWeights?.[c.key] ?? c.weight]));
export const formulaText = (serverWeights) => {
  const w = weightsOf(serverWeights);
  return `How readiness is calculated: ${w.proof}% skill proof + ${w.match}% skill match + ${w.interview}% interview + ${w.learning}% learning`;
};

export const INTERVIEW_CATEGORIES = [
  { key: 'technical', label: 'Technical', colour: '#0284c7' },
  { key: 'communication', label: 'Communication', colour: '#059669' },
  { key: 'problemSolving', label: 'Problem-solving', colour: '#d97706' },
  { key: 'confidence', label: 'Confidence', colour: '#db2777' },
];

/** Readiness level → Badge variant (the text is always shown too). */
export const levelVariant = (level) => ({
  'Job-ready': 'advanced', 'Almost ready': 'intermediate', Developing: 'developing', 'Getting started': 'not_yet',
}[level] || 'neutral');

export const shortDate = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }) : '';
};

export const percentText = (value) => (typeof value === 'number' ? `${Math.round(value)}%` : '—');

/** Status line of one component. */
export const statusText = (component) => ({
  measured: null,
  not_started: 'Not started',
  not_needed: 'Not needed — no skill gaps',
  unavailable: 'Unavailable',
}[component?.status] ?? null);

/** The detail line under a component bar. */
export const detailText = (key, component) => {
  const d = component?.details || {};
  if (component?.status === 'unavailable') return d.note || '';
  if (key === 'proof') {
    if (d.source === 'role_assessment') {
      // The note (e.g. "assessment taken 3 Dec, before your latest profile change") is shown only; the score is unchanged.
      return d.note ? `from role assessment — ${d.note}` : `from role assessment, ${shortDate(d.assessedAt)}`;
    }
    if (d.source === 'verified_skills') return `${d.verified} of ${d.required} required skills verified by a quiz`;
    return d.required ? `none of the ${d.required} required skills verified yet` : '';
  }
  if (key === 'match') return 'how many of the career\'s key skills you have';
  if (key === 'interview') {
    if (component?.status !== 'measured') return '';
    const used = Math.min(3, d.count || 0);
    return `avg of last ${used} interview${used === 1 ? '' : 's'} (${d.count} completed)`;
  }
  if (key === 'learning') {
    if (component?.status === 'measured') return `${d.completed} of ${d.total} modules`;
    return '';
  }
  return '';
};

/** The button offered for a component that has not been started. */
export const startAction = (key, professionId) => ({
  proof: { label: 'Take the role assessment', path: `/skill-verification?tab=roles&role=${encodeURIComponent(professionId || '')}` },
  interview: { label: 'Practise an interview', path: '/interview' },
  learning: { label: 'Create a learning path', path: '/career-matches' },
}[key] || null);

/** Why readiness could not be calculated (match or proof unavailable). */
export const nullReason = (components) => {
  const c = components || {};
  return c.match?.status === 'unavailable' ? (c.match.details?.note || 'Career matching is unavailable right now.')
    : c.proof?.status === 'unavailable' ? (c.proof.details?.note || 'Your skill proof could not be checked right now.')
      : 'Some of your data could not be loaded right now.';
};
