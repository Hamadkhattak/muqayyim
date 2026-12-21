// Module 9 — Career Readiness Dashboard: every number the readiness score uses, in one place.
// Readiness (0–100) = Σ weight × component score; the weights must add up to 1.

export const WEIGHTS = Object.freeze({
  proof: 0.40, // role assessment readiness, or the share of the role's required skills verified by a quiz
  match: 0.20, // the career-match score (Module 5)
  interview: 0.25, // mean total of the last INTERVIEW_LAST_N mock interviews for this career (Module 8)
  learning: 0.15, // learning-path progress for this career (Module 6)
});

// Highest first: the first level whose `min` the readiness reaches.
export const LEVELS = Object.freeze([
  { min: 80, label: 'Job-ready' },
  { min: 60, label: 'Almost ready' },
  { min: 40, label: 'Developing' },
  { min: 0, label: 'Getting started' },
]);

export const LEARNING_NO_GAP_MATCH = 90; // no learning path and a match ≥ this → learning is "not_needed" (100)
export const INTERVIEW_LAST_N = 3; // InterviewService computes byRole.avgLast3Total over this many interviews
export const MAX_ROLES = 10; // selected careers scored per request
export const MAX_RECOMMENDATIONS = 5;
export const MAX_PER_SKILL_RULE = 2; // "Learn X" / "Verify X": at most this many each, so other advice still fits
export const TOP_MATCHES = 5;
export const MAX_PENDING_MODULES = 5; // pending module names listed per learning path
export const DETAIL_CONCURRENCY = 3; // career-match detail requests to AIServices at the same time
export const WEAK_INTERVIEW_CATEGORY = 50; // a latest interview category below this gets a "focus on" recommendation
