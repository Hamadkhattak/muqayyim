import { DETAIL_CONCURRENCY } from '../config/readiness.js';
import { fetchMatch } from '../controllers/careerMatchController.js';
import { keyOf, mapLimit, roleMember, rowNames } from './readiness.js';

// Module 7/9: which of the user's SELECTED careers need each skill, and what each career still misses. Uses the same
// career-match detail requirement rows as the readiness score (roleMember, rowNames; joined on the skill key) and the
// same concurrency (at most DETAIL_CONCURRENCY detail requests at once). No scoring here.

/** One career's required / optional rows → Map(skillKey → kind); "required" wins over "optional". */
export const requirementKinds = (member) => {
  const kinds = new Map();
  for (const [part, kind] of [['optional', 'optional'], ['required', 'required']]) {
    for (const row of member?.[part] || []) for (const name of rowNames(row)) kinds.set(keyOf(name), kind);
  }
  return kinds;
};

/** One required row for the My Skills page: { name, options: [names], status, via } (options = the any-of
 *  alternatives, else the requirement itself). */
export const requirementView = (row) => ({
  name: row.name,
  options: row.group?.alternatives?.length ? [...row.group.alternatives] : [row.name],
  status: row.status,
  via: row.status === 'matched' ? row.via?.name || null : null,
});

/**
 * For the selected careers `targets` ([{ professionId, title }]):
 *   { matching: 'ok' | 'unavailable', careers: [{ professionId, title, missingRequired: [names] | null }],
 *     neededFor(skillName) → [{ professionId, title, kind }] }
 * A career no longer in the matches (404) is left out. Any other failure (AIServices down or an error) →
 * matching 'unavailable', missingRequired null and neededFor() empty: no partial answer that looks complete.
 */
export const careerNeeds = async (req, targets) => {
  const results = await mapLimit(targets, DETAIL_CONCURRENCY, (t) => fetchMatch(req, t.professionId));
  let available = true;
  const careers = [];
  targets.forEach((t, i) => {
    const r = results[i];
    const res = r.status === 'fulfilled' ? r.value : null;
    if (res?.status === 404) return; // no longer matched
    if (!res || res.status !== 200 || !res.data?.success) {
      available = false;
      careers.push({ professionId: t.professionId, title: t.title, member: null });
      return;
    }
    const member = roleMember(res.data.data, t.professionId);
    careers.push({ professionId: t.professionId, title: member?.title || t.title, member });
  });
  const kinds = careers.map((c) => ({ ...c, kinds: available ? requirementKinds(c.member) : new Map() }));
  return {
    matching: available ? 'ok' : 'unavailable',
    careers: kinds.map((c) => ({ professionId: c.professionId, title: c.title,
      missingRequired: available ? (c.member?.required || []).filter((row) => row.status === 'missing').map((row) => row.name) : null,
      // Each required requirement once (an any-of group is ONE requirement): its options and the match status.
      requirements: available ? (c.member?.required || []).map(requirementView) : null })),
    // The career-match member per career (only while matching is available), for the shared requirement status.
    members: new Map(available ? kinds.map((c) => [c.professionId, c.member]) : []),
    neededFor: (skillName) => kinds.filter((c) => c.kinds.has(keyOf(skillName)))
      .map((c) => ({ professionId: c.professionId, title: c.title, kind: c.kinds.get(keyOf(skillName)) })),
  };
};
