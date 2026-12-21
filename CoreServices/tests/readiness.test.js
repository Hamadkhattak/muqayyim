import {
  gapsOf, interviewComponent, strengthsAndGaps, learningComponent, levelOf, mapLimit, matchComponent, proofComponent, readinessOf,
  recommendationsOf, roleMember, strengthsOf,
} from '../backend/services/readiness.js';
import { LEVELS, MAX_RECOMMENDATIONS, WEIGHTS } from '../backend/config/readiness.js';

// Module 9: the pure readiness scoring and advice (services/readiness.js); no database, no HTTP.

const row = (name, status, extra = {}) => ({ name, key: name.toLowerCase(), status, ...extra });
const MEMBER = {
  profession_id: 'curated:web', title: 'Web Developer',
  required: [
    row('JavaScript', 'matched', { via: { name: 'javascript' } }),
    row('React / Vue', 'matched', { via: { name: 'Vue' }, group: { alternatives: ['React', 'Vue'] } }),
    row('SQL', 'matched', { via: { name: 'SQL' } }),
    row('Docker', 'missing'),
    row('Testing', 'missing'),
    row('Git', 'missing'),
  ],
  optional: [row('TypeScript', 'missing')],
};
const role = { professionId: 'curated:web', title: 'Web Developer' };
const measured = (score) => ({ score, status: 'measured', details: {} });
const verified = (skill, level = 'Intermediate') => ({ skill, skillKey: skill.toLowerCase(), level, score: 70 });
const assessment = (percent, bySkill = []) => ({ _id: 'a1', gradedAt: new Date('2026-12-01'), result: { percent, bySkill } });

describe('readiness formula and levels', () => {
  test('weights add up to 1 and levels cover 0–100', () => {
    expect(Object.values(WEIGHTS).reduce((a, b) => a + b, 0)).toBeCloseTo(1, 10);
    expect(LEVELS.at(-1).min).toBe(0);
  });

  test('weighted sum, rounded: proof .40, match .20, interview .25, learning .15', () => {
    const c = { proof: measured(80), match: measured(70), interview: measured(60), learning: measured(50) };
    expect(readinessOf(c)).toBe(Math.round(0.4 * 80 + 0.2 * 70 + 0.25 * 60 + 0.15 * 50)); // 68.5 → 69
    expect(readinessOf({ proof: measured(0), match: measured(0), interview: measured(0), learning: measured(0) })).toBe(0);
    expect(readinessOf({ proof: measured(100), match: measured(100), interview: measured(100), learning: measured(100) })).toBe(100);
  });

  test('levels at the boundaries', () => {
    expect([100, 80, 79, 60, 59, 40, 39, 0].map(levelOf)).toEqual(['Job-ready', 'Job-ready', 'Almost ready', 'Almost ready',
      'Developing', 'Developing', 'Getting started', 'Getting started']);
    expect(levelOf(null)).toBeNull();
  });

  test('match or proof unavailable → readiness null; interview unavailable still counts as 0', () => {
    const base = { proof: measured(50), match: measured(50), interview: measured(50), learning: measured(50) };
    expect(readinessOf({ ...base, match: matchComponent({ available: false }) })).toBeNull();
    expect(readinessOf({ ...base, proof: proofComponent({ assessment: null, member: null, verifiedKeys: new Set() }) })).toBeNull();
    const iv = interviewComponent({ available: false });
    expect(iv).toMatchObject({ score: 0, status: 'unavailable' });
    expect(iv.details.note).toMatch(/counted as 0/);
    expect(readinessOf({ ...base, interview: iv })).toBe(Math.round(0.4 * 50 + 0.2 * 50 + 0.15 * 50));
  });
});

describe('components', () => {
  test('match: from the list, else from the detail; a role no longer matched is unavailable', () => {
    expect(matchComponent({ listEntry: { score: 72.4, rank: 2 }, available: true })).toMatchObject({ score: 72, status: 'measured' });
    expect(matchComponent({ detail: { score: 55.5, rank: 9 }, available: true })).toMatchObject({ score: 56, details: { rank: 9 } });
    expect(matchComponent({ available: true }).status).toBe('unavailable');
  });

  test('proof: the role assessment wins over verified skills', () => {
    const p = proofComponent({ assessment: assessment(64), member: MEMBER, verifiedKeys: new Set(['javascript', 'sql']) });
    expect(p).toMatchObject({ score: 64, status: 'measured', details: { source: 'role_assessment', attemptId: 'a1' } });
    expect(p.details.assessedAt).toEqual(new Date('2026-12-01'));
  });

  test('proof: share of REQUIREMENTS verified through an option the user holds (any-of counts once)', () => {
    // React is verified but the group is held through Vue → not verified (audit H4); JavaScript is → 1 of 6.
    const p = proofComponent({ assessment: null, member: MEMBER, verifiedKeys: new Set(['javascript', 'react']) });
    expect(p).toMatchObject({ score: 17, status: 'measured', details: { source: 'verified_skills', verified: 1, required: 6 } });
    const viaVue = proofComponent({ assessment: null, member: MEMBER, verifiedKeys: new Set(['javascript', 'vue']) });
    expect(viaVue.details).toMatchObject({ verified: 2, required: 6 });
    // With the current profile: a verified skill the user removed does not count.
    const removed = proofComponent({ assessment: null, member: MEMBER, verifiedKeys: new Set(['javascript', 'vue']),
      heldKeys: new Set(['vue', 'sql']) });
    expect(removed.details).toMatchObject({ verified: 1, required: 6 });
    expect(proofComponent({ assessment: null, member: MEMBER, verifiedKeys: new Set(['typescript']) }))
      .toMatchObject({ score: 0, status: 'not_started' }); // optional skills do not count
  });

  test('learning: path progress; no path → not_needed at match ≥ 90, else 0 not_started', () => {
    expect(learningComponent({ path: { _id: 'p1' }, progress: { completed: 2, total: 8, percent: 25 }, matchScore: 95 }))
      .toMatchObject({ score: 25, status: 'measured', details: { completed: 2, total: 8 } });
    expect(learningComponent({ path: null, matchScore: 90 })).toMatchObject({ score: 100, status: 'not_needed' });
    expect(learningComponent({ path: null, matchScore: 89 })).toMatchObject({ score: 0, status: 'not_started' });
    expect(learningComponent({ path: null, matchScore: null })).toMatchObject({ score: 0, status: 'not_started' });
  });

  test('interview: the mean of the last 3 for this role; none → 0 not_started', () => {
    expect(interviewComponent({ available: true, roleEntry: { avgLast3Total: 61.6, completed: 4 } }))
      .toMatchObject({ score: 62, status: 'measured', details: { count: 4 } });
    expect(interviewComponent({ available: true, roleEntry: null })).toMatchObject({ score: 0, status: 'not_started' });
  });

  test('roleMember picks the profession, else the first member', () => {
    const detail = { members: [{ profession_id: 'a' }, { profession_id: 'b' }] };
    expect(roleMember(detail, 'b').profession_id).toBe('b');
    expect(roleMember(detail, 'z').profession_id).toBe('a');
    expect(roleMember(null, 'a')).toBeNull();
  });
});

describe('strengths and gaps', () => {
  test('verified (with level), then held but unverified, then role-assessment strong — deduplicated', () => {
    const s = strengthsOf({ member: MEMBER, verifiedSkills: [verified('JavaScript', 'Advanced'), verified('Python')],
      assessment: assessment(60, [{ skill: 'SQL', label: 'strong', percent: 90 }, { skill: 'Kotlin', label: 'strong', percent: 80 }]) });
    expect(s).toEqual([
      { skill: 'JavaScript', source: 'verified', level: 'Advanced' }, // Python is not a skill of this role
      { skill: 'Vue', source: 'held' },
      { skill: 'SQL', source: 'role_assessment', percent: 90 }, // proven strong; Kotlin is no requirement of this role
    ]);
  });

  test('missing requirements, then held ones weak in the role assessment ("Needs practice", Verify — not a strength)', () => {
    const g = gapsOf({ member: MEMBER, assessment: assessment(40, [{ skill: 'docker', label: 'gap', percent: 10 },
      { skill: 'SQL', label: 'partial', percent: 55, earned: 2, total: 3 }, { skill: 'JavaScript', label: 'strong', percent: 90 }]) });
    expect(g.map((x) => [x.skill, x.source])).toEqual([['Docker', 'missing'], ['Testing', 'missing'], ['Git', 'missing'],
      ['SQL', 'practice']]);
    expect(g.at(-1)).toEqual({ skill: 'SQL', source: 'practice', label: 'Needs practice (2/3 in role assessment)',
      action: { label: 'Verify', skill: 'SQL', path: '/skill-verification?skill=SQL' } });
    const s = strengthsOf({ member: MEMBER, verifiedSkills: [], assessment: assessment(40, [
      { skill: 'SQL', label: 'partial', percent: 55, earned: 2, total: 3 }]) });
    expect(s.find((x) => x.skill === 'SQL')).toBeUndefined();
  });

  test('a quiz-verified skill stays a strength even if weak in the role assessment (a full quiz outweighs 3 questions)', () => {
    const { strengths, gaps } = strengthsAndGaps({ member: MEMBER, verifiedSkills: [verified('SQL', 'Intermediate')],
      assessment: assessment(40, [{ skill: 'SQL', label: 'gap', percent: 20, earned: 0.5, total: 3 }]) });
    expect(strengths.find((x) => x.skill === 'SQL')).toEqual({ skill: 'SQL', source: 'verified', level: 'Intermediate',
      note: 'Gap (0.5/3) in the role assessment' });
    expect(gaps.some((x) => x.skill === 'SQL')).toBe(false);
  });

  test('related only → a gap (with the related skill as a hint), never a strength', () => {
    const member = { required: [row('SQL', 'related', { via: { name: 'MySQL', similarity: 0.8 } }), row('Git', 'matched', { via: { name: 'Git' } })] };
    const { strengths, gaps } = strengthsAndGaps({ member, verifiedSkills: [], heldKeys: new Set(['mysql', 'git']) });
    expect(gaps).toEqual([{ skill: 'SQL', source: 'related', related: 'MySQL',
      note: 'you have MySQL, which is related but does not count for this requirement' }]);
    expect(strengths.map((x) => x.skill)).toEqual(['Git']);
  });
});

describe('held skills only (current profile)', () => {
  const held = (...names) => new Set(names.map((n) => n.toLowerCase()));
  const member = { ...MEMBER, required: [row('JavaScript', 'matched', { via: { name: 'JavaScript' } }), row('Docker', 'missing'),
    row('SQL', 'matched', { via: { name: 'SQL' } })] };

  test('a removed skill: not a strength (even if quiz-verified); strong role result → gap with note and "Add to my skills"', () => {
    const { strengths, gaps } = strengthsAndGaps({ member, roleTitle: 'Web Developer', heldKeys: held('JavaScript', 'SQL'),
      verifiedSkills: [verified('JavaScript', 'Advanced'), verified('Docker')], // Docker was verified, then removed
      assessment: assessment(70, [{ skill: 'Docker', label: 'strong', earned: 3, total: 3 }, { skill: 'Kotlin', label: 'strong', earned: 2.5, total: 3 }]) });
    expect(strengths).toEqual([{ skill: 'JavaScript', source: 'verified', level: 'Advanced' }, { skill: 'SQL', source: 'held' }]);
    // Kotlin is no requirement of this role, so its result creates nothing.
    expect(gaps).toEqual([
      { skill: 'Docker', source: 'missing', note: 'not in your profile, but you scored Strong (3/3) in the Web Developer assessment',
        action: { label: 'Add to my skills', skill: 'Docker' } },
    ]);
  });

  test('held + strong → proven strength; held + partial → "Needs practice" gap; never in both', () => {
    const { strengths, gaps } = strengthsAndGaps({ member, roleTitle: 'Web Developer', heldKeys: held('JavaScript', 'SQL'),
      verifiedSkills: [], assessment: assessment(70, [{ skill: 'JavaScript', label: 'strong' }, { skill: 'SQL', label: 'partial' }]) });
    expect(strengths.map((s) => [s.skill, s.source])).toEqual([['JavaScript', 'role_assessment']]);
    expect(gaps.map((g) => [g.skill, g.source])).toEqual([['Docker', 'missing'], ['SQL', 'practice']]);
    expect(recommendationsOf({ role: { professionId: 'x', title: 'Web Developer' }, member, path: null, verifiedSkills: [],
      heldKeys: held('JavaScript', 'SQL'), assessment: assessment(70, [{ skill: 'JavaScript', label: 'strong' }, { skill: 'SQL', label: 'partial' }]),
      interview: { available: false } }).filter((r) => r.type !== 'learn_skill').map((r) => r.title)).toEqual(['Verify SQL']);
    const keys = new Set(strengths.map((s) => s.skill.toLowerCase()));
    expect(gaps.some((g) => keys.has(g.skill.toLowerCase()))).toBe(false);
  });

  test('proof: the score is unchanged; a note when the profile changed after the assessment', () => {
    const a = { ...assessment(64), gradedAt: new Date('2026-12-03T05:00:00Z') };
    expect(proofComponent({ assessment: a, verifiedKeys: new Set(), skillsChangedAt: new Date('2026-12-04T05:00:00Z') }))
      .toMatchObject({ score: 64, details: { note: 'assessment taken 3 Dec, before your latest profile change' } });
    expect(proofComponent({ assessment: a, verifiedKeys: new Set(), skillsChangedAt: new Date('2026-12-02T05:00:00Z') }).details.note)
      .toBeUndefined();
  });
});

describe('either-or groups (audit H1)', () => {
  const group = row('React / Angular / Vue.js', 'matched', { via: { name: 'Angular' }, group: { alternatives: ['React', 'Angular', 'Vue.js'] } });
  const member = { required: [group, row('HTML', 'matched', { via: { name: 'HTML' } }), row('Docker', 'missing')] };
  const args = { member, roleTitle: 'Full-Stack Developer', heldKeys: new Set(['angular', 'html']),
    verifiedSkills: [verified('Angular', 'Intermediate')],
    assessment: assessment(80, [{ skill: 'React', label: 'strong', earned: 3, total: 3 }]) }; // React since removed

  test('Angular verified + React removed + an old strong React result → no React gap; the result is a note only', () => {
    const { strengths, gaps, requirements } = strengthsAndGaps(args);
    expect(gaps.map((g) => g.skill)).toEqual(['Docker']);
    expect(strengths[0]).toEqual({ skill: 'Angular', source: 'verified', level: 'Intermediate',
      note: 'also Strong in React (3/3) in the Full-Stack Developer assessment — not in your profile' });
    expect(requirements.map((r) => [r.name, r.status, r.primary])).toEqual([
      ['React / Angular / Vue.js', 'verified', 'Angular'], ['HTML', 'held', 'HTML'], ['Docker', 'missing', null]]);
  });

  test('recommendations are per requirement: Learn Docker, Verify HTML — nothing about React', () => {
    const recs = recommendationsOf({ role: { professionId: 'curated:full-stack', title: 'Full-Stack Developer' }, member,
      path: null, verifiedSkills: args.verifiedSkills, assessment: args.assessment, heldKeys: args.heldKeys, interview: { available: false } });
    expect(recs.map((r) => r.title)).toEqual(['Learn Docker', 'Verify HTML']);
  });
});

describe('recommendations', () => {
  const ivNone = { available: true, roleEntry: null };

  test('rule order, at most 2 per skill rule, at most 5 in all', () => {
    const recs = recommendationsOf({ role, member: MEMBER, path: { _id: 'p1' }, progress: { completed: 1, total: 4 },
      verifiedSkills: [], assessment: null, interview: ivNone });
    expect(recs).toHaveLength(MAX_RECOMMENDATIONS);
    expect(recs.map((r) => r.type)).toEqual(['learn_skill', 'learn_skill', 'continue_learning', 'verify_skill', 'verify_skill']);
    expect(recs[0]).toMatchObject({ title: 'Learn Docker', action: { path: '/learning-paths/p1' } });
    expect(recs[2].title).toBe('Continue your learning path (1 of 4 done)');
    expect(recs[3]).toMatchObject({ title: 'Verify javascript', action: { path: '/skill-verification?skill=javascript' } });
    for (const r of recs) expect(Object.keys(r).sort()).toEqual(['action', 'reason', 'title', 'type']);
  });

  test('no "Verify X" for skills strong in the latest role assessment; partial / gap still recommended', () => {
    const recs = recommendationsOf({ role, member: { ...MEMBER, required: MEMBER.required.filter((r) => r.status === 'matched') },
      path: null, progress: null, verifiedSkills: [], interview: ivNone,
      assessment: assessment(70, [{ skill: 'JavaScript', label: 'strong' }, { skill: 'Vue', label: 'strong' }, { skill: 'SQL', label: 'partial' }]) });
    expect(recs.filter((r) => r.type === 'verify_skill').map((r) => r.title)).toEqual(['Verify SQL']);
  });

  test('no path → Learn X creates one; assessment and interview advice when there is room', () => {
    const member = { ...MEMBER, required: [row('Docker', 'missing'), row('SQL', 'matched', { via: { name: 'SQL' } })] };
    const recs = recommendationsOf({ role, member, path: null, progress: null, verifiedSkills: [verified('SQL')],
      assessment: null, interview: ivNone });
    expect(recs.map((r) => r.type)).toEqual(['learn_skill', 'role_assessment', 'interview']);
    expect(recs[0].action).toEqual({ label: 'Create a learning path', path: '/career-matches' });
    expect(recs[1].action.path).toBe('/skill-verification?tab=roles&role=curated%3Aweb');
    expect(recs[2]).toMatchObject({ title: 'Practise an interview for Web Developer', action: { path: '/interview' } });
  });

  test('interview: the lowest latest category under 50; nothing when all ≥ 50 or results unavailable', () => {
    const member = { ...MEMBER, required: [] };
    const entry = (latest) => ({ available: true, roleEntry: { completed: 2, avgLast3Total: 55, latest } });
    const focus = recommendationsOf({ role, member, path: null, verifiedSkills: [], assessment: assessment(70),
      interview: entry({ technical: 62, communication: 41, problemSolving: 30, confidence: null, total: 50 }) });
    expect(focus).toEqual([expect.objectContaining({ type: 'interview_focus', title: 'Practise an interview — focus on problem solving' })]);
    expect(recommendationsOf({ role, member, path: null, verifiedSkills: [], assessment: assessment(70),
      interview: entry({ technical: 60, communication: 70, problemSolving: 50, confidence: 80 }) })).toEqual([]);
    expect(recommendationsOf({ role, member, path: null, verifiedSkills: [], assessment: assessment(70),
      interview: { available: false } })).toEqual([]);
  });

  test('a complete path gives no "continue" advice', () => {
    const member = { ...MEMBER, required: [] };
    const recs = recommendationsOf({ role, member, path: { _id: 'p1' }, progress: { completed: 3, total: 3 },
      verifiedSkills: [], assessment: assessment(80), interview: { available: true, roleEntry: { latest: { technical: 90 } } } });
    expect(recs).toEqual([]);
  });
});

test('mapLimit keeps the order and never runs more than the limit at once', async () => {
  let running = 0; let peak = 0;
  const out = await mapLimit([1, 2, 3, 4, 5, 6, 7], 3, async (n) => {
    running += 1; peak = Math.max(peak, running);
    await new Promise((r) => setTimeout(r, 5));
    running -= 1;
    if (n === 4) throw new Error('boom');
    return n * 10;
  });
  expect(peak).toBe(3);
  expect(out.map((r) => r.status)).toEqual(['fulfilled', 'fulfilled', 'fulfilled', 'rejected', 'fulfilled', 'fulfilled', 'fulfilled']);
  expect(out[6].value).toBe(70);
});
