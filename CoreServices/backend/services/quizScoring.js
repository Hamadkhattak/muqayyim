// Module 7: server-side quiz scoring (pure; no I/O).
//
// Weights 1 / 2 / 3 by difficulty (easy / medium / hard; AIServices sends the weight with each question).
// MCQ: the full weight when the chosen option (a display index, mapped back through the shuffle `order`) is the
// correct one, else 0. Short answer: the AI score (covered / total key points, 0-1) × weight.
// percent = earned / total × 100 (1 decimal). The same per sub-topic; a sub-topic under 60 % is weak.
// Levels (full quizzes): ≥ 85 Advanced, 70–84 Intermediate (both verified), 50–69 Developing, < 50 Not yet.

export const WEAK_BELOW = 60;
export const LEVELS = [
  { min: 85, level: 'Advanced', verified: true },
  { min: 70, level: 'Intermediate', verified: true },
  { min: 50, level: 'Developing', verified: false },
  { min: 0, level: 'Not yet', verified: false },
];
export const VERIFIED_LEVELS = LEVELS.filter((l) => l.verified).map((l) => l.level);
/** The lowest percent that verifies a skill (sent to the frontend; audit L3). */
export const VERIFIED_PERCENT = Math.min(...LEVELS.filter((l) => l.verified).map((l) => l.min));

const round = (n, digits = 2) => Math.round(n * 10 ** digits) / 10 ** digits;
export const percentOf = (earned, total) => (total > 0 ? round((100 * earned) / total, 1) : 0);
/** The pass mark of LEVELS (70): Intermediate's minimum, the lowest verified percent. */
export const DEFAULT_PASS_MARK = VERIFIED_PERCENT;
/** Module 10 batch 2: the levels for a pass mark set on the Configuration page (50-90). Intermediate (verified) starts at
 *  the pass mark, Advanced at max(85, pass mark); Developing stays 50 up to the pass mark. With the default pass mark
 *  (70) these are exactly LEVELS. */
const validPassMark = (p) => Number.isInteger(p) && p >= 50 && p <= 90; // anything else → the default levels
export const levelsFor = (passMark = DEFAULT_PASS_MARK) => (!validPassMark(passMark) || passMark === DEFAULT_PASS_MARK ? LEVELS : [
  { min: Math.max(85, passMark), level: 'Advanced', verified: true },
  { min: passMark, level: 'Intermediate', verified: true },
  { min: 50, level: 'Developing', verified: false },
  { min: 0, level: 'Not yet', verified: false },
]);
export const levelFor = (percent, passMark = DEFAULT_PASS_MARK) => levelsFor(passMark).find((l) => percent >= l.min).level;
export const isVerifiedLevel = (level) => VERIFIED_LEVELS.includes(level);

/** The original option index a display index points at (undefined for no / invalid choice). */
export const originalIndex = (question, displayIndex) => {
  if (!Number.isInteger(displayIndex) || displayIndex < 0 || displayIndex >= (question.order || []).length) return undefined;
  return question.order[displayIndex];
};

/** Display index of the correct option (shown after grading). */
export const correctDisplayIndex = (question) => (question.order || []).indexOf(question.correctIndex);

// Role assessment (Module 7 Part 4b): readiness labels per skill. Never a level, never a verified skill.
export const ROLE_LABELS = [{ min: 70, label: 'strong' }, { min: 50, label: 'partial' }, { min: 0, label: 'gap' }];
export const roleLabelFor = (percent) => ROLE_LABELS.find((l) => percent >= l.min).label;

const mcqRow = (q, a) => {
  const correct = originalIndex(q, a?.choice) === q.correctIndex;
  return { questionId: q.id, type: q.type, subtopic: q.subtopic, max: q.weight, earned: correct ? q.weight : 0, correct };
};

export const FULL_ROLE_COVERAGE = 3; // questions per skill when nothing was left unfilled

/**
 * Role assessment: all MCQ, scored instantly. readiness = percent over the questions asked; per skill the same with
 * its label; `skills` (from the attempt) gives each skill's held / missing state from the career match.
 * A chosen skill that got no question (AIServices left its slots unfilled) is "not_assessed" and does not count in
 * the readiness; a skill with 1-2 questions is scored normally and flagged partialCoverage.
 */
export const scoreRoleAttempt = (questions, answers, skills = []) => {
  const answerOf = new Map((answers || []).map((a) => [a.questionId, a]));
  const perQuestion = questions.map((q) => mcqRow(q, answerOf.get(q.id)));
  const earned = perQuestion.reduce((n, p) => n + p.earned, 0);
  const total = perQuestion.reduce((n, p) => n + p.max, 0);
  const heldOf = new Map(skills.map((s) => [s.skill, Boolean(s.held)]));
  const order = [...skills.map((s) => s.skill), ...questions.map((q) => q.skill)].filter((s, i, all) => s && all.indexOf(s) === i);
  const bySkill = order.map((skill) => {
    const rows = perQuestion.filter((_, i) => questions[i].skill === skill);
    const held = heldOf.get(skill) ?? false;
    if (!rows.length) return { skill, held, earned: 0, total: 0, percent: null, label: 'not_assessed', questions: 0 };
    const e = rows.reduce((n, p) => n + p.earned, 0);
    const t = rows.reduce((n, p) => n + p.max, 0);
    const percent = percentOf(e, t);
    return { skill, held, earned: e, total: t, percent, label: roleLabelFor(percent), questions: rows.length,
      ...(rows.length < FULL_ROLE_COVERAGE ? { partialCoverage: true } : {}) };
  });
  return { earned, total, percent: percentOf(earned, total), bySkill, perQuestion };
};

/**
 * questions: stored attempt questions; answers: [{questionId, choice, text}];
 * shortGrades: Map questionId → {score, covered, total, coveredKeyPoints, feedback} from AIServices;
 * mode: 'full' | 'practice' (practice gets no level).
 */
export const scoreAttempt = (questions, answers, shortGrades, mode, passMark = DEFAULT_PASS_MARK) => {
  const answerOf = new Map((answers || []).map((a) => [a.questionId, a]));
  const perQuestion = questions.map((q) => {
    const a = answerOf.get(q.id);
    if (q.type === 'mcq') {
      const correct = originalIndex(q, a?.choice) === q.correctIndex;
      return { questionId: q.id, type: q.type, subtopic: q.subtopic, max: q.weight, earned: correct ? q.weight : 0, correct };
    }
    const g = shortGrades.get(q.id) || { score: 0, covered: 0, total: (q.keyPoints || []).length, coveredKeyPoints: [], feedback: '' };
    const score = Math.min(1, Math.max(0, Number(g.score) || 0));
    return { questionId: q.id, type: q.type, subtopic: q.subtopic, max: q.weight, earned: round(score * q.weight),
      score, covered: g.covered, total: g.total, coveredKeyPoints: g.coveredKeyPoints || [], feedback: g.feedback || '' };
  });
  const earned = round(perQuestion.reduce((n, p) => n + p.earned, 0));
  const total = perQuestion.reduce((n, p) => n + p.max, 0);
  const groups = new Map();
  for (const p of perQuestion) {
    const g = groups.get(p.subtopic) || { subtopic: p.subtopic, earned: 0, total: 0 };
    g.earned = round(g.earned + p.earned);
    g.total += p.max;
    groups.set(p.subtopic, g);
  }
  const bySubtopic = [...groups.values()].map((g) => {
    const percent = percentOf(g.earned, g.total);
    return { ...g, percent, weak: percent < WEAK_BELOW };
  });
  const weakSubtopics = bySubtopic.filter((g) => g.weak).sort((a, b) => a.percent - b.percent).map((g) => g.subtopic);
  const percent = percentOf(earned, total);
  return { earned, total, percent, level: mode === 'full' ? levelFor(percent, passMark) : undefined,
    ...(mode === 'full' ? { passMark } : {}), bySubtopic, weakSubtopics, perQuestion };
};
