import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  answersFromApi, answersToApi, clockSkew, errorMessage, filterSkills, formatClock, isAnswered, remainingMs, skillAction,
  unansweredNumbers, verifiedText,
} from './quizRules.js';

// Module 7 Part 5a: the framework-free rules of the skill-verification pages.

test('clock skew and remaining time follow the server clock', () => {
  const now = Date.parse('2026-12-03T10:00:00Z');
  const skew = clockSkew('2026-12-03T10:00:05Z', now); // the server is 5 s ahead
  assert.equal(skew, 5000);
  assert.equal(remainingMs('2026-12-03T10:30:00Z', skew, now), 30 * 60000 - 5000);
  assert.equal(remainingMs('2026-12-03T09:00:00Z', 0, now), 0); // never negative
  assert.equal(clockSkew(undefined, now), 0);
  assert.equal(formatClock(29 * 60000 + 55000), '29:55');
  assert.equal(formatClock(400), '00:01');
});

test('answered / unanswered and the API answer lists', () => {
  const qs = [{ id: 'a', type: 'mcq' }, { id: 'b', type: 'short' }, { id: 'c', type: 'mcq' }];
  const answers = answersFromApi([{ questionId: 'a', choice: 0, text: '' }, { questionId: 'b', choice: null, text: '  ' }]);
  assert.equal(isAnswered(qs[0], answers.a), true);
  assert.equal(isAnswered(qs[1], answers.b), false);
  assert.deepEqual(unansweredNumbers(qs, answers), [2, 3]);
  assert.deepEqual(answersToApi(qs, { a: { choice: 2 }, b: { text: 'x'.repeat(1200) } }, new Set(['a', 'b'])),
    [{ questionId: 'a', choice: 2 }, { questionId: 'b', text: 'x'.repeat(1000) }]);
});

test('the action per skill row', () => {
  const row = (extra) => ({ attemptsLeft: { full: 3, practice: 5 }, ...extra });
  assert.equal(skillAction(row({})).label, 'Verify');
  assert.equal(skillAction(row({ inProgressAttemptId: 'x' })).action, 'resume');
  assert.equal(skillAction(row({ gradingAttemptId: 'g' })).action, 'grading');
  assert.equal(skillAction(row({ verified: { level: 'Advanced' } })).label, 'Try again');
  const limited = skillAction(row({ attemptsLeft: { full: 0, practice: 5 }, lastFull: {} }));
  assert.equal(limited.disabled, true);
  assert.match(limited.reason, /No full quizzes left today/);
  assert.equal(skillAction(row({ attemptsLeft: { full: 0, practice: 0 }, inProgressAttemptId: 'x' })).disabled, false);
});

test('error messages and texts', () => {
  assert.match(errorMessage({ code: 'QUIZ_BUSY', retryAfterSeconds: 40 }), /40 seconds/);
  assert.equal(errorMessage({ code: 'QUIZ_DAILY_LIMIT', message: 'You have used today\'s 3 full quizzes for React.' }),
    'You have used today\'s 3 full quizzes for React.');
  assert.match(errorMessage({ code: 'QUIZ_GENERATION_FAILED' }), /not counted/);
  assert.match(errorMessage({ status: 500, message: 'stack trace' }), /on our side/);
  assert.equal(verifiedText(70), 'Verified');
  assert.match(verifiedText(69.9), /^Not verified yet/);
  // The backend verdict wins over the local fallback threshold (audit L3).
  assert.equal(verifiedText(65, true), 'Verified');
  assert.equal(verifiedText(75, false, 80), 'Not verified yet: 80 % or more verifies a skill');
  for (const code of ['AI_UNREACHABLE', 'NOT_GRADABLE']) {
    assert.doesNotMatch(errorMessage({ code, message: 'server text' }), /server text/, code);
  }
  assert.deepEqual(filterSkills([{ skill: 'React' }, { skill: 'Python' }], ' rea').map((r) => r.skill), ['React']);
});

test('"Practice this skill" needs a graded full quiz with weak sub-topics; otherwise "Take skill quiz"', async () => {
  const { practiceStart } = await import('./quizRules.js');
  assert.deepEqual(practiceStart('React', { attemptId: 'a1', weakSubtopics: ['Hooks'] }),
    { label: 'Practice this skill', request: { skill: 'React', mode: 'practice', fromAttemptId: 'a1' } });
  for (const last of [null, undefined, { attemptId: 'a1', weakSubtopics: [] }, { weakSubtopics: ['Hooks'] }]) {
    assert.deepEqual(practiceStart('React', last), { label: 'Take skill quiz', request: { skill: 'React', mode: 'full' } });
  }
});
