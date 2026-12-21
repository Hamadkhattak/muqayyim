import crypto from 'crypto';

// ONE rule for "is this career requirement met?" (audit 2026-12-05 batch 2: H1, H3, H4, M2). Used by readiness
// (strengths, gaps, recommendations, verified-skills proof), My Skills (careerNeeds / listSkills) and learning paths.
//
// A requirement is one row of a career-match detail (`member.required` / `member.optional`); an any-of group
// ("React / Angular / Vue.js") is ONE requirement whose options are its alternatives. Per requirement:
//   held options  the options (and the matched skill AIServices names in `via`) that are in the user's CURRENT profile
//                 skills (`heldKeys`); with heldKeys null, the AIServices status decides (older callers)
//   status        verified  an held option is verified by a skill quiz
//                 proven    else an held option is "strong" in this career's latest role assessment
//                 practice  else an held option's latest role result for this career is partial / gap ("Needs
//                           practice": a gap with a Verify action, not a strength; a quiz-verified skill outweighs it)
//                 held      else an option is held
//                 missing   no option held — also when only a RELATED skill is held (`relatedOnly`, a hint, no credit)
//   primary       the option that satisfies it (verified, else strong, else the first held); other held options are
//                 `alternatives` (a note, never separate to-dos)
//   strongNotHeld a "strong" role result for an option that is NOT held: on a missing requirement it is a gap with an
//                 "Add to my skills" action; on a met requirement it is a note only (never a gap)
// A role-assessment partial / gap result for the primary option is a note only.

export const keyOf = (name) => String(name || '').trim().replace(/\s+/g, ' ').toLowerCase(); // = skillKeyOf (Module 7)

const fraction = (s) => (Number.isFinite(s?.total) && s.total > 0
  ? ` (${+Number(s.earned ?? 0).toFixed(1)}/${+Number(s.total).toFixed(1)})` : '');
const LABEL = { strong: 'Strong', partial: 'Partial', gap: 'Gap' };

/** The options of a requirement row: any-of alternatives, else the requirement itself. */
export const optionsOf = (row) => (row?.group?.alternatives?.length ? [...row.group.alternatives] : [row?.name].filter(Boolean));

const uniqueByKey = (names) => {
  const seen = new Set();
  return names.filter((n) => {
    const k = keyOf(n);
    if (!n || seen.has(k)) return false;
    seen.add(k);
    return true;
  });
};

/**
 * @param row          a career-match detail requirement row {name, status, via?, group?}
 * @param ctx          { heldKeys: Set | null, verifiedByKey: Map(key → {skill, level, score}),
 *                       roleByKey: Map(key → bySkill entry), roleTitle }
 * @param kind         'required' | 'optional'
 */
export const evaluateRequirement = (row, ctx, kind = 'required') => {
  const { heldKeys = null, verifiedByKey = new Map(), roleByKey = new Map(), roleTitle = '' } = ctx || {};
  const options = optionsOf(row);
  const via = row.status === 'matched' ? row.via?.name : null;
  const candidates = uniqueByKey([...options, via]);
  const held = heldKeys
    ? candidates.filter((n) => heldKeys.has(keyOf(n)))
    : (row.status === 'matched' ? [via || options[0]] : []);
  const verifiedOpt = held.find((n) => verifiedByKey.has(keyOf(n)));
  const strongOpt = held.find((n) => roleByKey.get(keyOf(n))?.label === 'strong');
  const weakOpt = held.find((n) => ['partial', 'gap'].includes(roleByKey.get(keyOf(n))?.label));
  const status = verifiedOpt ? 'verified' : strongOpt ? 'proven' : weakOpt ? 'practice' : held.length ? 'held' : 'missing';
  // The satisfying option, spelled as the user has it (a verified skill by its verified name).
  const primary = verifiedOpt ? (verifiedByKey.get(keyOf(verifiedOpt)).skill || verifiedOpt) : strongOpt || weakOpt || held[0] || null;
  const heldSet = new Set(held.map(keyOf));
  const strongNotHeldEntry = candidates.filter((n) => !heldSet.has(keyOf(n)))
    .map((n) => roleByKey.get(keyOf(n))).find((b) => b?.label === 'strong') || null;
  const relatedOnly = status === 'missing' && row.status === 'related';
  const role = primary ? roleByKey.get(keyOf(primary)) || null : null;
  const roleText = roleTitle ? `the ${roleTitle} assessment` : 'the role assessment';

  let note = null;
  let action = null;
  if (status === 'practice') {
    const total = Number.isFinite(role?.total) && role.total > 0 ? `${+Number(role.earned ?? 0).toFixed(1)}/${+Number(role.total).toFixed(1)} ` : '';
    note = `Needs practice (${total}in ${roleText.replace(/^the /, '')})`;
    action = { label: 'Verify', skill: primary, path: `/skill-verification?skill=${encodeURIComponent(primary)}` };
  } else if (status === 'missing' && strongNotHeldEntry) {
    note = `not in your profile, but you scored Strong${fraction(strongNotHeldEntry)} in ${roleText}`;
    action = { label: 'Add to my skills', skill: strongNotHeldEntry.skill };
  } else if (relatedOnly) {
    note = `you have ${row.via?.name || 'a related skill'}, which is related but does not count for this requirement`;
  } else if (status !== 'missing' && strongNotHeldEntry) {
    note = `also Strong in ${strongNotHeldEntry.skill}${fraction(strongNotHeldEntry)} in ${roleText} — not in your profile`;
  } else if ((status === 'held' || status === 'verified') && role && role.label !== 'strong') {
    note = `${LABEL[role.label] || role.label}${fraction(role)} in ${roleText}`;
  }
  return {
    name: row.name, key: keyOf(row.name), kind, options, status, primary,
    alternatives: held.filter((n) => keyOf(n) !== keyOf(primary)),
    verified: verifiedOpt ? { level: verifiedByKey.get(keyOf(verifiedOpt)).level, score: verifiedByKey.get(keyOf(verifiedOpt)).score } : null,
    role: role ? { label: role.label, earned: role.earned, total: role.total, percent: role.percent } : null,
    relatedOnly, relatedVia: relatedOnly ? row.via?.name || null : null,
    strongNotHeld: strongNotHeldEntry ? { skill: strongNotHeldEntry.skill, earned: strongNotHeldEntry.earned,
      total: strongNotHeldEntry.total, percent: strongNotHeldEntry.percent } : null,
    note, action,
  };
};

/** The context from the user's data: current skill keys, quiz-verified skills, the career's latest role assessment. */
export const requirementContext = ({ heldKeys = null, verifiedSkills = [], assessment = null, roleTitle = '' }) => ({
  heldKeys,
  verifiedByKey: new Map((verifiedSkills || []).map((v) => [v.skillKey || keyOf(v.skill), v])),
  roleByKey: new Map((assessment?.result?.bySkill || assessment?.bySkill || []).map((b) => [keyOf(b.skill), b])),
  roleTitle,
});

/** → { required: [...], optional: [...] } evaluated requirements of one career member. */
export const evaluateRequirements = (member, context) => ({
  required: (member?.required || []).map((row) => evaluateRequirement(row, context, 'required')),
  optional: (member?.optional || []).map((row) => evaluateRequirement(row, context, 'optional')),
});

/** Counts by status (the same numbers on Career Readiness and My Skills). */
export const statusCounts = (requirements) => {
  const counts = { verified: 0, proven: 0, held: 0, practice: 0, missing: 0 };
  for (const r of requirements) counts[r.status] += 1;
  return counts;
};

/** sha256 of a career's requirement set (names, options, required / optional) — learning-path freshness (M2). */
export const requirementsHash = (member) => {
  if (!member) return '';
  const part = (rows) => (rows || []).map((r) => [keyOf(r.name), optionsOf(r).map(keyOf).sort()]).sort((a, b) => (a[0] < b[0] ? -1 : 1));
  return crypto.createHash('sha256').update(JSON.stringify({ required: part(member.required), optional: part(member.optional) }))
    .digest('hex');
};
