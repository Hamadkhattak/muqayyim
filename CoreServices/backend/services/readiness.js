import { evaluateRequirements, requirementContext } from './requirementStatus.js';
import {
  LEARNING_NO_GAP_MATCH, LEVELS, MAX_PER_SKILL_RULE, MAX_RECOMMENDATIONS, WEAK_INTERVIEW_CATEGORY, WEIGHTS,
} from '../config/readiness.js';

// Module 9 — Career Readiness Dashboard: pure scoring and advice (no I/O; unit-tested in tests/readiness.test.js).
// Each component is { score: 0–100 | null, status, details }:
//   measured     a real number from the user's own results
//   not_started  nothing yet → 0
//   not_needed   learning only: no path, but the match is already ≥ LEARNING_NO_GAP_MATCH → 100
//   unavailable  the source could not be reached; match / proof unavailable → readiness null (never a misleading
//                number); interview unavailable → counted as 0 with a note

export const MEASURED = 'measured';
export const NOT_STARTED = 'not_started';
export const NOT_NEEDED = 'not_needed';
export const UNAVAILABLE = 'unavailable';

export const keyOf = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase(); // = skillKeyOf (Module 7)
const round = (n) => Math.round(n);

export const levelOf = (readiness) =>
  (readiness === null || readiness === undefined ? null : LEVELS.find((l) => readiness >= l.min)?.label ?? null);

/** Weighted sum of the four components, rounded; null when match or proof could not be determined. `weights`: the
 *  Configuration page's readiness weights as fractions (services/adminSettings.js), default config WEIGHTS. */
export const readinessOf = (components, weights = WEIGHTS) => {
  if ([components.match, components.proof].some((c) => !c || c.status === UNAVAILABLE)) return null;
  let total = 0;
  for (const [name, weight] of Object.entries(weights)) total += weight * (components[name]?.score ?? 0);
  return round(total);
};

/** The member (source) of a merged career-match result that is this profession, else the first one. */
export const roleMember = (detail, professionId) =>
  (detail?.members || []).find((m) => m.profession_id === professionId) || (detail?.members || [])[0] || null;

// Every skill name that satisfies a requirement row: the row, the user's skill that matched it, a group's options.
export const rowNames = (row) => [row.name, row.via?.name, ...(row.group?.alternatives || [])].filter(Boolean);

export const matchComponent = ({ listEntry, detail, available, gone = false }) => {
  const score = listEntry?.score ?? detail?.score;
  if (gone || !available || typeof score !== 'number') {
    return { score: null, status: UNAVAILABLE,
      details: { note: gone || available ? 'This career is no longer in your matches.' : 'Career matching is temporarily unavailable.' } };
  }
  return { score: round(score), status: MEASURED, details: { rank: detail?.rank ?? listEntry?.rank ?? null } };
};

/**
 * Proof: the latest graded role assessment (source role_assessment); otherwise the share of the role's required
 * skills verified by a skill quiz (source verified_skills); none → 0 not_started. Without a role assessment the
 * required skills come from the career-match detail; when that is unavailable, proof is unavailable.
 */
export const proofComponent = ({ assessment, member, verifiedKeys, skillsChangedAt = null, heldKeys = null }) => {
  if (assessment) {
    // Shown only (the score is unchanged): the assessment predates the user's latest skill change.
    const stale = skillsChangedAt && assessment.gradedAt && new Date(skillsChangedAt) > new Date(assessment.gradedAt);
    return { score: round(assessment.result?.percent ?? 0), status: MEASURED,
      details: { source: 'role_assessment', assessedAt: assessment.gradedAt, attemptId: String(assessment._id),
        ...(stale ? { note: `assessment taken ${dayMonth(assessment.gradedAt)}, before your latest profile change` } : {}) } };
  }
  if (!member) return { score: null, status: UNAVAILABLE, details: { note: 'Career matching is temporarily unavailable.' } };
  // Per requirement (an any-of group counts once), and only options the user still holds (requirementStatus.js).
  const context = requirementContext({ heldKeys, verifiedSkills: [...verifiedKeys].map((k) => ({ skillKey: k, skill: k })) });
  const required = evaluateRequirements(member, context).required;
  const verified = required.filter((r) => r.status === 'verified').length;
  if (!required.length || !verified) {
    return { score: 0, status: NOT_STARTED, details: { source: null, verified: 0, required: required.length } };
  }
  return { score: round((100 * verified) / required.length), status: MEASURED,
    details: { source: 'verified_skills', verified, required: required.length } };
};

/** Learning: the path's progress; no path → not_needed (100) when the match is already high, else 0 not_started. */
export const learningComponent = ({ path, progress, matchScore }) => {
  if (path) {
    return { score: progress.percent, status: MEASURED,
      details: { pathId: String(path._id), completed: progress.completed, total: progress.total } };
  }
  if (typeof matchScore === 'number' && matchScore >= LEARNING_NO_GAP_MATCH) {
    return { score: 100, status: NOT_NEEDED, details: { pathId: null, note: `Your match is ${LEARNING_NO_GAP_MATCH}% or more.` } };
  }
  return { score: 0, status: NOT_STARTED, details: { pathId: null } };
};

/** Interview: the mean total of the last 3 interviews for this career (InterviewService byRole). */
export const interviewComponent = ({ available, roleEntry }) => {
  if (!available) {
    return { score: 0, status: UNAVAILABLE,
      details: { count: null, note: 'Mock interview results are temporarily unavailable; counted as 0 for now.' } };
  }
  if (!roleEntry || typeof roleEntry.avgLast3Total !== 'number') {
    return { score: 0, status: NOT_STARTED, details: { count: roleEntry?.completed || 0 } };
  }
  return { score: round(roleEntry.avgLast3Total), status: MEASURED,
    details: { count: roleEntry.completed, lastCompletedAt: roleEntry.lastCompletedAt } };
};

const dedupe = (items, nameOf) => {
  const seen = new Set();
  return items.filter((item) => {
    const k = keyOf(nameOf(item));
    if (!k || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

const dayMonth = (value) => new Date(value).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'Asia/Karachi' });
const fraction = (s) => `${+Number(s.earned ?? 0).toFixed(1)}/${+Number(s.total ?? 0).toFixed(1)}`;

/**
 * Strengths and gaps of one career, from the shared requirement status (requirementStatus.js), so they agree with My
 * Skills: per requirement (an any-of group counts once), only skills in the user's CURRENT profile count as held.
 *   strengths: quiz-verified requirements (with level; also optional ones), held requirements not yet verified, and
 *              requirements proven "strong" in the role assessment — each by the option that satisfies it
 *   gaps:      required requirements that are missing — also when only a related skill is held (a hint, no credit) —
 *              then held ones that are partial / gap in the role assessment ("Needs practice", a Verify action);
 *              a strong role result for an option that is not held adds an "Add to my skills" action. A role result
 *              for an option of a requirement that is already met is a note, never a gap.
 * `heldKeys` null = the AIServices status decides (older callers).
 */
export const strengthsAndGaps = ({ member, verifiedSkills, assessment, heldKeys = null, roleTitle = '' }) => {
  const context = requirementContext({ heldKeys, verifiedSkills, assessment, roleTitle });
  const { required, optional } = evaluateRequirements(member, context);
  const withNote = (r) => (r.note ? { note: r.note } : {});
  const strengths = dedupe([
    ...[...required, ...optional].filter((r) => r.status === 'verified')
      .map((r) => ({ skill: r.primary, source: 'verified', level: r.verified.level, ...withNote(r) })),
    ...required.filter((r) => r.status === 'held').map((r) => ({ skill: r.primary, source: 'held', ...withNote(r) })),
    ...required.filter((r) => r.status === 'proven')
      .map((r) => ({ skill: r.primary, source: 'role_assessment', percent: r.role?.percent, ...withNote(r) })),
  ], (x) => x.skill);
  const gaps = [
    ...required.filter((r) => r.status === 'missing').map((r) => ({
      skill: r.name, source: r.relatedOnly ? 'related' : 'missing',
      ...(r.options.length > 1 ? { options: r.options } : {}),
      ...(r.relatedVia ? { related: r.relatedVia } : {}),
      ...withNote(r), ...(r.action ? { action: r.action } : {}),
    })),
    // Held but partial / gap in this career's latest role assessment: "Needs practice" (Verify, not Learn).
    ...required.filter((r) => r.status === 'practice').map((r) => ({ skill: r.primary, source: 'practice', label: r.note,
      ...(r.options.length > 1 ? { requirement: r.name } : {}), action: r.action })),
  ];
  return { strengths, gaps, requirements: required };
};

/** Strengths only (see strengthsAndGaps). */
export const strengthsOf = (args) => strengthsAndGaps(args).strengths;
/** Gaps only (see strengthsAndGaps). */
export const gapsOf = (args) => strengthsAndGaps({ verifiedSkills: [], ...args }).gaps;

const CATEGORY_LABELS = { technical: 'technical accuracy', communication: 'communication',
  problemSolving: 'problem solving', confidence: 'confidence' };

/**
 * Rule-based advice for one career, in this order, at most MAX_RECOMMENDATIONS:
 *  1. a missing required requirement (also related-only) → Learn X (open the learning path, or create one)
 *  2. a learning path that is not complete → Continue your learning path (c of t done)
 *  3. a held required requirement, not quiz-verified and not "strong" in the latest role assessment → Verify X
 *  4. no role assessment → Take the role assessment
 *  5. no interview for the career → Practise an interview for {role}; else the lowest latest category < 50 →
 *     Practise an interview — focus on {category}. Skipped while interview results are unavailable.
 * Rules 1 and 3 give at most MAX_PER_SKILL_RULE items each.
 */
export const recommendationsOf = ({ role, member, path, progress, verifiedSkills, assessment, interview, heldKeys = null }) => {
  const out = [];
  const pathAction = path ? { label: 'Open learning path', path: `/learning-paths/${path._id}` } : null;
  // Per requirement, from the shared status (requirementStatus.js): Learn = missing (also related-only), Verify = held
  // but neither quiz-verified nor proven strong in this career's latest role assessment.
  const required = evaluateRequirements(member, requirementContext({ heldKeys, verifiedSkills, assessment, roleTitle: role.title })).required;

  for (const r of required.filter((x) => x.status === 'missing').slice(0, MAX_PER_SKILL_RULE)) {
    out.push({ type: 'learn_skill', title: `Learn ${r.name}`,
      reason: r.relatedOnly
        ? `${role.title} requires ${r.name}; ${r.relatedVia || 'your related skill'} is related but does not count.`
        : `${role.title} requires ${r.name}, and it is not in your profile yet.`,
      action: pathAction || { label: 'Create a learning path', path: '/career-matches' } });
  }
  if (path && progress && progress.completed < progress.total) {
    out.push({ type: 'continue_learning', title: `Continue your learning path (${progress.completed} of ${progress.total} done)`,
      reason: 'Finishing the modules closes the skill gaps for this career.', action: pathAction });
  }
  // A requirement proven "strong" in the role assessment gets no "Verify X" (advice only: never a verified skill);
  // one that needs practice (partial / gap there) comes first.
  const toVerify = [...required.filter((x) => x.status === 'practice'), ...required.filter((x) => x.status === 'held')];
  for (const r of toVerify.slice(0, MAX_PER_SKILL_RULE)) {
    const skill = r.primary;
    out.push({ type: 'verify_skill', title: `Verify ${skill}`,
      reason: r.status === 'practice' ? `${r.note}. A skill quiz shows what you know now.` : 'A skill quiz turns a listed skill into proof.',
      action: { label: 'Take the skill quiz', path: `/skill-verification?skill=${encodeURIComponent(skill)}` } });
  }
  if (!assessment) {
    out.push({ type: 'role_assessment', title: 'Take the role assessment', reason: `Tests the key skills of ${role.title} in one quiz.`,
      action: { label: 'Start the role assessment',
        path: `/skill-verification?tab=roles&role=${encodeURIComponent(role.professionId)}` } });
  }
  if (interview.available) {
    const entry = interview.roleEntry;
    if (!entry) {
      out.push({ type: 'interview', title: `Practise an interview for ${role.title}`,
        reason: 'A mock interview shows how you explain your skills.', action: { label: 'Start a mock interview', path: '/interview' } });
    } else {
      const weakest = Object.entries(CATEGORY_LABELS)
        .map(([k, label]) => ({ label, score: entry.latest?.[k] }))
        .filter((c) => typeof c.score === 'number')
        .sort((a, b) => a.score - b.score)[0];
      if (weakest && weakest.score < WEAK_INTERVIEW_CATEGORY) {
        out.push({ type: 'interview_focus', title: `Practise an interview — focus on ${weakest.label}`,
          reason: `Your latest ${weakest.label} score was ${round(weakest.score)}.`,
          action: { label: 'Start a mock interview', path: '/interview' } });
      }
    }
  }
  return out.slice(0, MAX_RECOMMENDATIONS);
};

export const SELECT_CAREER = Object.freeze({
  type: 'select_career', title: 'Choose a career to work towards',
  reason: 'Readiness is measured for the careers you select from your matches.',
  action: { label: 'Open career matches', path: '/career-matches' },
});

/** Run fn over items with at most `limit` running at once; results in input order (allSettled shape). */
export const mapLimit = async (items, limit, fn) => {
  const results = new Array(items.length);
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const i = next++;
      try {
        results[i] = { status: 'fulfilled', value: await fn(items[i], i) };
      } catch (reason) {
        results[i] = { status: 'rejected', reason };
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
};
