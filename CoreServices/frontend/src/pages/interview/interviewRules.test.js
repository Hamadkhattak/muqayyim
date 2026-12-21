import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CLOSING_LINE, applyStep, deadlineFrom, errorMessage, formatClock, openingLine, scoreText, secondsLeft, transcript,
} from './interviewRules.js';

const turn = (t, kind, prompt, answer = null) => ({ t, kind, prompt, answer });
const QS = [
  { idx: 0, status: 'done', transition: 'Thanks. Next one.', turns: [turn(0, 'main', 'Q1?', { text: 'A1' }), turn(1, 'followup', 'F1?', { text: '', skipped: true })] },
  { idx: 1, status: 'open', transition: null, turns: [turn(0, 'main', 'Q2?', { text: 'A2' }), turn(1, 'followup', 'F2?')] },
  { idx: 2, status: 'open', transition: null, turns: [turn(0, 'main', 'Q3?')] },
];

test('the transcript shows the conversation up to the current turn, with transitions between questions', () => {
  const bubbles = transcript(QS, { qIdx: 1, turn: 1 });
  assert.deepEqual(bubbles.map((b) => [b.who, b.kind, b.text]), [
    ['interviewer', 'question', 'Q1?'], ['candidate', 'answer', 'A1'], ['interviewer', 'followup', 'F1?'],
    ['candidate', 'answer', ''], ['interviewer', 'transition', 'Thanks. Next one.'],
    ['interviewer', 'question', 'Q2?'], ['candidate', 'answer', 'A2'], ['interviewer', 'followup', 'F2?']]);
  assert.equal(bubbles[3].skipped, true);
  const upToMain = transcript(QS, { qIdx: 1, turn: 0 }); // the follow-up F2 and question 3 are not shown yet
  assert.deepEqual(upToMain.slice(-2).map((x) => x.text), ['Q2?', 'A2']);
  assert.equal(upToMain.length, 7);
  const framed = transcript(QS, null, { opening: openingLine('Web Developer'), finished: true });
  assert.equal(framed[0].text, "Hi, I'll be interviewing you for the Web Developer role today. We'll go through about 7 questions — answer as you would in a real interview.");
  assert.equal(framed.at(-1).text, CLOSING_LINE);
});

test('a clarification is an interviewer turn of its own', () => {
  const qs = applyStep(QS, 2, 0, { text: 'ggjhg' }, { next: 'clarify', prompt: "Sorry, I didn't quite catch that.", qIdx: 2, turn: 1 });
  assert.equal(qs[2].turns[1].kind, 'clarify');
  const hint = applyStep(QS, 2, 0, { text: "I don't know" }, { next: 'scaffold', prompt: 'No problem — have you…?', qIdx: 2, turn: 1 });
  assert.equal(transcript(hint, { qIdx: 2, turn: 1 }).at(-1).kind, 'scaffold');
  const reply = applyStep(QS, 2, 0, { text: 'What is a hook?' }, { next: 'reply', prompt: 'A hook is a function. Q3?', qIdx: 2, turn: 1 });
  assert.deepEqual(transcript(reply, { qIdx: 2, turn: 1 }).at(-1), { key: '2-1-ask', who: 'interviewer', kind: 'reply',
    text: 'A hook is a function. Q3?', qIdx: 2 });
  assert.deepEqual(transcript(qs, { qIdx: 2, turn: 1 }).slice(-3).map((b) => b.kind), ['question', 'answer', 'clarify']);
});

test('an answer response updates the questions locally (follow-up or moving on)', () => {
  const follow = applyStep(QS, 2, 0, { text: 'A3' }, { next: 'followup', prompt: 'F3?', qIdx: 2, turn: 1 });
  assert.deepEqual(follow[2].turns.map((t) => [t.kind, t.prompt, t.answer?.text ?? null]), [['main', 'Q3?', 'A3'], ['followup', 'F3?', null]]);
  const moved = applyStep(QS, 1, 1, { text: 'A2b' }, { next: 'question', transition: 'Okay.', qIdx: 2, turn: 0 });
  assert.equal(moved[1].status, 'done');
  assert.equal(moved[1].transition, 'Okay.');
  assert.equal(moved[1].turns[1].answer.text, 'A2b');
  assert.equal(QS[1].turns[1].answer, null); // not mutated
});

test('the countdown starts from the server\'s remainingSec on the browser clock and never goes below 0', () => {
  const received = 1_000_000;
  const deadline = deadlineFrom(90, 120, received);
  assert.equal(secondsLeft(deadline, received), 90);
  assert.equal(secondsLeft(deadline, received + 30_400), 60);
  assert.equal(secondsLeft(deadline, received + 500_000), 0);
  assert.equal(secondsLeft(deadlineFrom(undefined, 120, received), received), 120); // missing → the full limit
  assert.equal(secondsLeft(deadlineFrom(-5, 120, received), received), 0);
  assert.equal(formatClock(95), '01:35');
});

test('messages and score texts', () => {
  assert.match(errorMessage({ code: 'INTERVIEW_GENERATION_FAILED' }), /not counted/);
  assert.match(errorMessage({ code: 'LLM_RATE_LIMITED', retryAfterSeconds: 30 }), /30 seconds/);
  assert.match(errorMessage({ status: 500, message: 'trace' }), /on our side/);
  assert.equal(scoreText('confidence', null), 'N/A in text mode');
  assert.equal(scoreText('technical', 70), '70');
  // Codes the backend sends that now have their own text (audit L5).
  for (const code of ['INTERVIEW_COMPLETED', 'INTERVIEW_ABANDONED', 'TURN_NOT_CURRENT', 'TURN_NOT_STARTED', 'TURN_NOT_FOUND',
    'LLM_INVALID_OUTPUT', 'DATABASE_UNAVAILABLE']) {
    assert.doesNotMatch(errorMessage({ code, message: 'server text' }), /server text/, code);
  }
});
