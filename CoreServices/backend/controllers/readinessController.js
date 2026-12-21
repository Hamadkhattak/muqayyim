import LearningPath from '../models/LearningPath.js';
import Profile from '../models/Profile.js';
import QuizAttempt from '../models/QuizAttempt.js';
import { DETAIL_CONCURRENCY, MAX_PENDING_MODULES, MAX_ROLES, TOP_MATCHES } from '../config/readiness.js';
import { readinessWeights } from '../services/adminSettings.js';
import { fetchMatch, fetchMatches, userRef } from './careerMatchController.js';
import { progressOf } from './learningPathController.js';
import { getInterviewSummary } from '../services/interviewClient.js';
import { ensureTargets } from '../services/targetRoles.js';
import {
  SELECT_CAREER, UNAVAILABLE, interviewComponent, keyOf, strengthsAndGaps, learningComponent, levelOf, mapLimit, matchComponent,
  proofComponent, readinessOf, recommendationsOf, roleMember,
} from '../services/readiness.js';
import { mergedSkills } from '../services/skillEmbeddingSync.js';
import { handleServerError } from '../utils/serverError.js';

// ─── Career Readiness Dashboard (Module 9) ────────────────────────────────────
// GET /api/readiness[?roleId=<professionId>]   the signed-in user's readiness for each selected career
//
// An aggregator: no data of its own. Careers = Profile.targetRoles (ensureTargets, at most MAX_ROLES). Each
// career's readiness combines proof (Module 7), match (Module 5), interview (Module 8) and learning (Module 6);
// the scoring is in services/readiness.js, the numbers in config/readiness.js.
// External parts (AIServices matches, InterviewService summary) are fetched in parallel and may fail on their own:
// `sections` says which ones were reachable, so the page can show an error per widget; one failure never fails
// the whole response. The user id comes only from the JWT. Logs: a hash of the user id, counts and timings.

const ok = (result) => result.status === 'fulfilled' && result.value;

const loadDetail = async (req, professionId) => {
  const r = await fetchMatch(req, professionId);
  if (r.status === 200 && r.data?.success) return { ok: true, detail: r.data.data };
  return { ok: false, gone: r.status === 404 };
};

const pathView = (path) => {
  const progress = progressOf(path);
  const pending = [...path.modules].filter((m) => m.status !== 'completed')
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0)).slice(0, MAX_PENDING_MODULES).map((m) => m.skill);
  return { id: String(path._id), professionId: path.professionId, title: path.title, progress, pending };
};

export const getReadiness = async (req, res) => {
  const started = Date.now();
  const userId = req.user.userId;
  try {
    const targets = (await ensureTargets(userId)).slice(0, MAX_ROLES);
    const ids = targets.map((t) => t.professionId);

    const [matchesR, detailsR, summaryR, profileR, attemptsR, pathsR] = await Promise.allSettled([
      fetchMatches(req),
      mapLimit(ids, DETAIL_CONCURRENCY, (id) => loadDetail(req, id)),
      getInterviewSummary(userId, req),
      Profile.findOne({ userId }).select('verifiedSkills skills skillsChangedAt').lean(),
      ids.length
        ? QuizAttempt.find({ userId, mode: 'role', status: 'graded', professionId: { $in: ids } }).sort({ gradedAt: -1 })
          .select('professionId gradedAt result.percent result.bySkill').lean()
        : [],
      LearningPath.find({ userId }).sort({ updatedAt: -1 })
        .select('professionId title modules.skill modules.status modules.order updatedAt').lean(),
    ]);
    // Core's own data must load; a database error is a real 500.
    for (const r of [profileR, attemptsR, pathsR]) if (r.status === 'rejected') throw r.reason;

    const matches = ok(matchesR);
    const matchesOk = Boolean(matches && matches.status === 200 && matches.data?.success);
    const results = matchesOk ? matches.data.data?.results || [] : [];
    const listed = new Map(results.map((r, i) => [r.profession_id, { ...r, rank: i + 1 }]));
    const details = ok(detailsR) || ids.map(() => ({ status: 'rejected' }));
    const summary = ok(summaryR) || { ok: false };
    const interviewsOk = summary.ok;
    const byRole = new Map((interviewsOk ? summary.data.byRole || [] : []).map((r) => [r.roleId, r]));
    const verifiedSkills = profileR.value?.verifiedSkills || [];
    const verifiedKeys = new Set(verifiedSkills.map((v) => v.skillKey));
    // "Held" = in the CURRENT merged profile skills (a removed skill's old results are not strengths).
    const heldKeys = new Set(mergedSkills(profileR.value).map((x) => keyOf(x.name)));
    const skillsChangedAt = profileR.value?.skillsChangedAt || null;
    const latestAssessment = new Map();
    for (const a of attemptsR.value) if (!latestAssessment.has(a.professionId)) latestAssessment.set(a.professionId, a);
    const paths = pathsR.value;
    const pathFor = new Map(paths.map((p) => [p.professionId, p]));

    const weights = await readinessWeights(); // recalculated on read with the weights in use now
    const scored = targets.map((t, i) => {
      const d = details[i].status === 'fulfilled' ? details[i].value : { ok: false };
      const detail = d.ok ? d.detail : null;
      const member = roleMember(detail, t.professionId);
      const listEntry = listed.get(t.professionId);
      const assessment = latestAssessment.get(t.professionId) || null;
      const path = pathFor.get(t.professionId) || null;
      const progress = path ? progressOf(path) : null;
      const roleEntry = byRole.get(t.professionId) || null;
      const match = matchComponent({ listEntry, detail, available: matchesOk || d.ok, gone: Boolean(d.gone) });
      const components = {
        proof: proofComponent({ assessment, member, verifiedKeys, skillsChangedAt, heldKeys }),
        match,
        interview: interviewComponent({ available: interviewsOk, roleEntry }),
        learning: learningComponent({ path, progress, matchScore: match.score }),
      };
      const readiness = readinessOf(components, weights);
      const role = { professionId: t.professionId, title: member?.title || listEntry?.title || t.title };
      return { role, readiness, level: levelOf(readiness), components, member, assessment, path, progress, roleEntry };
    });

    const withScore = scored.filter((s) => s.readiness !== null);
    const closest = withScore.length
      ? withScore.reduce((best, s) => (s.readiness > best.readiness ? s : best)).role.professionId : null;
    const asked = typeof req.query.roleId === 'string' ? req.query.roleId : null;
    const selectedRoleId = (asked && ids.includes(asked) && asked) || closest || ids[0] || null;
    const sel = scored.find((s) => s.role.professionId === selectedRoleId) || null;
    const selectedTargets = new Set(ids);

    const data = {
      roles: scored.map((s) => ({ ...s.role, readiness: s.readiness, level: s.level })),
      closest,
      selectedRoleId,
      selected: sel ? { ...sel.role, readiness: sel.readiness, level: sel.level, components: sel.components } : null,
      components: sel ? sel.components : null,
      ...(sel ? strengthsAndGaps({ member: sel.member, verifiedSkills, assessment: sel.assessment, heldKeys, roleTitle: sel.role.title })
        : { strengths: [], gaps: [] }),
      recommendations: sel
        ? recommendationsOf({ role: sel.role, member: sel.member, path: sel.path, progress: sel.progress, verifiedSkills,
          assessment: sel.assessment, interview: { available: interviewsOk, roleEntry: sel.roleEntry }, heldKeys })
        : [SELECT_CAREER],
      topMatches: results.slice(0, TOP_MATCHES).map((r) => ({ professionId: r.profession_id, title: r.title, score: r.score,
        selected: selectedTargets.has(r.profession_id) })),
      learningPaths: paths.map(pathView),
      interviews: interviewsOk
        ? { completed: summary.data.completed, latest: summary.data.latest, history: summary.data.history || [],
          role: sel ? sel.roleEntry : null }
        : null,
      sections: { matches: matchesOk ? 'ok' : UNAVAILABLE, interviews: interviewsOk ? 'ok' : UNAVAILABLE },
      // The weights the score uses (Configuration page, default config/readiness.js), so the page shows them (audit L2).
      weights: Object.fromEntries(Object.entries(weights).map(([k, w]) => [k, Math.round(w * 100)])),
    };
    console.info(`[Readiness] user=${userRef(userId)} roles=${ids.length} matches=${data.sections.matches} `
      + `interviews=${data.sections.interviews} ms=${Date.now() - started}`);
    return res.json({ success: true, data });
  } catch (error) {
    return handleServerError(res, req, error, { module: 'readiness', message: 'Could not load your career readiness' });
  }
};
