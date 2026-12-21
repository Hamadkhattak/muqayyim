import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Module 8: mock interview pages (text mode, conversational room with follow-ups) with a mocked interviewService.

vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, ResponsiveContainer: ({ children }) => React.cloneElement(children, { width: 640, height: 320 }) };
});
vi.mock('../../components/Navbar.jsx', () => ({ default: () => <nav data-testid="navbar" /> }));
vi.mock('../../components/ai/AiConsentCard.jsx', () => ({ default: () => <div data-testid="consent-card" /> }));
vi.mock('../../services/aiService.js', () => ({ aiService: { getConsent: vi.fn() } }));
vi.mock('../../services/interviewService.js', () => ({
  interviewService: {
    roles: vi.fn(), list: vi.fn(), create: vi.fn(), get: vi.fn(), remove: vi.fn(),
    startTurn: vi.fn(), answerTurn: vi.fn(), complete: vi.fn(), abandon: vi.fn(),
  },
}));

const { aiService } = await import('../../services/aiService.js');
const { interviewService } = await import('../../services/interviewService.js');
const { default: InterviewPage } = await import('./InterviewPage.jsx');
const { default: InterviewRoomPage } = await import('./InterviewRoomPage.jsx');
const { default: InterviewReportPage } = await import('./InterviewReportPage.jsx');

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

const NOW = Date.parse('2026-12-04T10:00:00Z');
const err = (status, code) => Object.assign(new Error(code), { status, code });
const FE = 'curated:frontend-developer';
const DA = 'curated:data-analyst';
const OPTIONS = {
  roles: [{ roleId: FE, title: 'Frontend Developer', requirements: ['React', 'CSS', 'JavaScript', 'HTTP', 'Git'] },
    { roleId: DA, title: 'Data Analyst', requirements: ['SQL', 'Excel'] }], modes: ['text', 'video'],
  questionCount: 7, timeLimitSec: 120, followUpTimeLimitSec: 90, maxAnswerChars: 3000, config: { blockPaste: false },
};
const CATS = ['behavioural', 'technical', 'technical', 'technical', 'problem_solving', 'problem_solving', 'behavioural'];
const PROBE = 'How exactly would you measure that?';
const mainTurn = (idx, answer = null) => ({ t: 0, kind: 'main', prompt: `Question text ${idx + 1}`, timeLimitSec: 120, startedAt: null, remainingSec: null, answer });
const question = (idx, over = {}) => ({ idx, category: CATS[idx], text: `Question text ${idx + 1}`, timeLimitSec: 120, status: 'open',
  evalStatus: null, transition: null, turns: [mainTurn(idx)], ...over });
const session = (over = {}) => ({
  id: 's1', roleId: FE, roleTitle: 'Frontend Developer', difficulty: 'medium', mode: 'text', status: 'in_progress',
  createdAt: '2026-12-04T09:59:00Z', completedAt: null, overall: null, report: null, current: { qIdx: 0, turn: 0 },
  questions: CATS.map((_, idx) => question(idx)), config: { blockPaste: false },
  serverTime: new Date(NOW).toISOString(), ...over,
});
// startTurn: the question with its started turn, remainingSec from the turn's own limit.
const startedTurn = (_id, idx, t) => {
  const kind = t === 0 ? 'main' : 'followup';
  const turn = { t, kind, prompt: t === 0 ? `Question text ${idx + 1}` : PROBE, timeLimitSec: t === 0 ? 120 : 90,
    startedAt: new Date(Date.now()).toISOString(), remainingSec: t === 0 ? 120 : 90, answer: null };
  const turns = t === 0 ? [turn] : [mainTurn(idx, { text: 'earlier', skipped: false }), turn];
  return Promise.resolve({ question: question(idx, { turns }), turn, serverTime: new Date(Date.now()).toISOString() });
};
const moveOn = (_id, idx) => Promise.resolve(idx < 6
  ? { next: 'question', transition: 'Thank you. Next question.', qIdx: idx + 1, turn: 0 }
  : { next: 'complete', transition: 'Thank you.' });

const renderAt = (path) => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes>
      <Route path="/interview" element={<InterviewPage />} />
      <Route path="/interview/session/:id" element={<InterviewRoomPage />} />
      <Route path="/interview/report/:id" element={<InterviewReportPage />} />
    </Routes>
  </MemoryRouter>,
);
const answerBox = () => screen.getByLabelText('Your answer');
const ready = () => waitFor(() => expect(answerBox().disabled).toBe(false));

beforeEach(() => {
  vi.clearAllMocks();
  aiService.getConsent.mockResolvedValue({ granted: true });
  interviewService.roles.mockResolvedValue(OPTIONS);
  interviewService.list.mockResolvedValue([]);
  interviewService.get.mockResolvedValue(session());
  interviewService.startTurn.mockReset().mockImplementation(startedTurn); // no queued *Once values leak between tests
  interviewService.answerTurn.mockReset().mockImplementation(moveOn);
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('setup page', () => {
  test('lists the selected careers and starts a text interview', async () => {
    interviewService.create.mockResolvedValue(session({ id: 'new1' }));
    interviewService.get.mockResolvedValue(session({ id: 'new1' }));
    renderAt('/interview');
    const cards = await screen.findAllByTestId('role-card');
    expect(cards.map((c) => c.textContent)).toEqual(['Frontend DeveloperReact · CSS · JavaScript · HTTP · +1 more', 'Data AnalystSQL · Excel']);
    fireEvent.click(screen.getByRole('button', { name: /Data Analyst/ }));
    // one standard level: no difficulty selector
    expect(screen.queryByText('Difficulty')).toBeNull();
    for (const level of ['Easy', 'Medium', 'Hard']) expect(screen.queryByLabelText(level)).toBeNull();
    expect(document.querySelector('input[name="difficulty"]')).toBeNull();
    expect(screen.getByLabelText('Video (spoken interview)').disabled).toBe(false);
    expect(screen.getByTestId('setup-notice').textContent).toMatch('7 questions · about 2 minutes each · answers are evaluated by AI');
    fireEvent.click(screen.getByRole('button', { name: 'Start interview' }));
    expect(screen.getByText(/Preparing your questions… this can take up to a minute/)).toBeTruthy();
    await screen.findByTestId('interview-room');
    expect(interviewService.create).toHaveBeenCalledWith({ roleId: DA, mode: 'text' }); // no difficulty sent
  });

  test('shows "Resume interview" instead of Start when one is in progress', async () => {
    interviewService.list.mockResolvedValue([{ id: 'run1', roleId: DA, roleTitle: 'Data Analyst', difficulty: 'easy', mode: 'text', status: 'in_progress', createdAt: '2026-12-04T09:00:00Z', overall: null }]);
    renderAt('/interview');
    const resume = await screen.findByRole('link', { name: /Resume interview/ });
    expect(resume.getAttribute('href')).toBe('/interview/session/run1');
    expect(screen.queryByRole('button', { name: 'Start interview' })).toBeNull();
    expect(screen.getByTestId('resume-card').textContent).not.toMatch(/Easy/); // an old session's difficulty is not shown
  });

  test('without selected careers: a link to Career Matches instead of the setup', async () => {
    interviewService.roles.mockResolvedValue({ ...OPTIONS, roles: [] });
    renderAt('/interview');
    const box = await screen.findByTestId('no-roles');
    expect(box.textContent).toMatch('Select a career in Career Matches to practise interviews for it');
    expect(within(box).getByRole('link').getAttribute('href')).toBe('/career-matches');
    expect(screen.queryByRole('button', { name: 'Start interview' })).toBeNull();
  });

  test('ROLE_NOT_SELECTED is explained and the careers are reloaded', async () => {
    interviewService.create.mockRejectedValue(err(403, 'ROLE_NOT_SELECTED'));
    renderAt('/interview');
    fireEvent.click(await screen.findByRole('button', { name: 'Start interview' }));
    expect((await screen.findByTestId('start-error')).textContent).toMatch('no longer one of your selected careers');
    expect(interviewService.create).toHaveBeenCalledWith({ roleId: FE, mode: 'text' });
    await waitFor(() => expect(interviewService.roles).toHaveBeenCalledTimes(2));
  });

  test('a daily-limit error is explained', async () => {
    interviewService.create.mockRejectedValue(Object.assign(err(429, 'INTERVIEW_DAILY_LIMIT'), { message: "You have used today's 3 mock interviews. The limit resets at 12:00 AM Pakistan time." }));
    renderAt('/interview');
    fireEvent.click(await screen.findByRole('button', { name: 'Start interview' }));
    expect((await screen.findByTestId('start-error')).textContent).toMatch(/resets at 12:00 AM Pakistan time/);
  });

  test('deleting a history entry asks for confirmation first', async () => {
    const done = { id: 'd1', roleId: FE, roleTitle: 'Cloud Engineer', difficulty: 'medium', mode: 'text', status: 'completed', createdAt: '2026-12-01T10:00:00Z', completedAt: '2026-12-01T10:20:00Z', overall: { total: 64 } };
    const older = { ...done, id: 'd0', createdAt: '2026-11-20T10:00:00Z', completedAt: '2026-11-20T10:20:00Z', overall: { total: 50 } };
    interviewService.list.mockResolvedValue([done, older]);
    interviewService.remove.mockResolvedValue({ deleted: true });
    renderAt('/interview');
    const rows = await screen.findAllByTestId('history-row');
    expect(within(rows[0]).getByRole('link', { name: 'Open report' }).getAttribute('href')).toBe('/interview/report/d1');
    expect(screen.getByTestId('trend-chart')).toBeTruthy();
    expect(screen.queryByRole('columnheader', { name: 'Difficulty' })).toBeNull(); // old sessions: difficulty not shown
    expect(rows[0].textContent).not.toMatch(/Medium/);
    fireEvent.click(within(rows[0]).getByRole('button', { name: /Delete the Cloud Engineer interview/ }));
    const dialog = screen.getByTestId('delete-confirm');
    expect(interviewService.remove).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));
    await waitFor(() => expect(interviewService.remove).toHaveBeenCalledWith('d1'));
    expect(interviewService.list).toHaveBeenCalledTimes(2);
  });

  test('a 403 AI_CONSENT_REQUIRED shows the consent gate', async () => {
    interviewService.roles.mockRejectedValue(err(403, 'AI_CONSENT_REQUIRED'));
    renderAt('/interview');
    expect(await screen.findByTestId('consent-gate')).toBeTruthy();
    expect(screen.getByTestId('consent-card')).toBeTruthy();
  });
});

describe('interview room', () => {
  test('submit and skip move to the next question, with the transcript and no scores', async () => {
    renderAt('/interview/session/s1');
    expect((await screen.findByTestId('progress')).textContent).toMatch('Question 1 of 7');
    await ready();
    expect(screen.getByTestId('question-category').textContent).toMatch('Behavioural');
    expect(screen.getByTestId('bubble-question').textContent).toMatch('Question text 1');
    fireEvent.change(answerBox(), { target: { value: 'My typed answer' } });
    expect(screen.getByTestId('char-count').textContent).toMatch('15 / 3000');
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    await waitFor(() => expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7'));
    expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0, { text: 'My typed answer', source: 'text', skipped: false });
    expect(screen.getByTestId('bubble-candidate').textContent).toMatch('My typed answer');
    expect(screen.getByTestId('bubble-transition').textContent).toMatch('Thank you. Next question.');
    expect(screen.queryByText(/score/i)).toBeNull();
    await ready();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(screen.getByTestId('progress').textContent).toMatch('Question 3 of 7'));
    expect(interviewService.answerTurn).toHaveBeenLastCalledWith('s1', 1, 0, { text: '', source: 'text', skipped: true });
    expect(interviewService.startTurn).toHaveBeenLastCalledWith('s1', 2, 0);
    expect(screen.getAllByTestId('bubble-candidate')[1].textContent).toMatch('(skipped)');
  });

  test('a follow-up appears as an interviewer bubble with its own turn, "Interviewer is thinking…" while evaluating', async () => {
    let resolve;
    interviewService.answerTurn.mockImplementationOnce(() => new Promise((r) => { resolve = r; }));
    renderAt('/interview/session/s1');
    await ready();
    fireEvent.change(answerBox(), { target: { value: 'A vague answer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    expect(screen.getByTestId('evaluating').textContent).toMatch('Interviewer is thinking…');
    await act(async () => resolve({ next: 'followup', prompt: PROBE, qIdx: 0, turn: 1 }));
    await waitFor(() => expect(screen.getByTestId('bubble-followup').textContent).toMatch(PROBE));
    expect(interviewService.startTurn).toHaveBeenLastCalledWith('s1', 0, 1);
    expect(screen.getByTestId('progress').textContent).toMatch('Question 1 of 7');
    expect(screen.getByTestId('followup-badge')).toBeTruthy();
    await ready();
    expect(screen.getByTestId('timer').textContent).toMatch('01:30'); // the follow-up's own 90 s
    fireEvent.change(answerBox(), { target: { value: 'A deeper answer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    await waitFor(() => expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7'));
    expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 1, { text: 'A deeper answer', source: 'text', skipped: false });
  });

  test('at 0 the timer shows "Time\'s up" and submits the current text', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(NOW);
    let resolveAnswer;
    interviewService.answerTurn.mockImplementation(() => new Promise((r) => { resolveAnswer = r; }));
    renderAt('/interview/session/s1');
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByTestId('timer').textContent).toMatch('02:00');
    fireEvent.change(answerBox(), { target: { value: 'Half-finished answer' } });
    await act(() => vi.advanceTimersByTimeAsync(119000));
    expect(screen.getByTestId('timer').textContent).toMatch('00:01');
    expect(interviewService.answerTurn).not.toHaveBeenCalled();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.getByTestId('timer').textContent).toMatch("Time's up");
    expect(screen.getByTestId('evaluating').textContent).toMatch('Interviewer is thinking…');
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(1);
    expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0, { text: 'Half-finished answer', source: 'text', skipped: false });
    resolveAnswer({ next: 'question', transition: 'Okay.', qIdx: 1, turn: 0 });
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7');
  });

  test('a 503 evaluation failure shows Retry, and Retry resubmits the same turn', async () => {
    interviewService.answerTurn.mockRejectedValueOnce(err(503, 'INTERVIEW_EVALUATION_FAILED'));
    renderAt('/interview/session/s1');
    await ready();
    fireEvent.change(answerBox(), { target: { value: 'An answer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    expect((await screen.findByTestId('eval-failed')).textContent).toMatch("Couldn't evaluate");
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    await waitFor(() => expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7'));
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(2);
    expect(interviewService.answerTurn).toHaveBeenLastCalledWith('s1', 0, 0, { text: 'An answer', source: 'text', skipped: false });
  });

  test('after the last question the interview is completed and the report opens', async () => {
    const answered = (idx) => question(idx, { status: 'done', evalStatus: 'done', transition: 'Okay.', turns: [mainTurn(idx, { text: 'x', skipped: false })] });
    const questions = CATS.map((_, idx) => (idx < 6 ? answered(idx) : question(idx)));
    interviewService.get.mockResolvedValueOnce(session({ questions, current: { qIdx: 6, turn: 0 } }));
    interviewService.complete.mockResolvedValue(session({ status: 'completed' }));
    interviewService.get.mockResolvedValue(session({ status: 'completed', current: null, questions, overall: { total: 60 }, report: { status: 'done', summary: 'S', strengths: [], improvements: [] } }));
    renderAt('/interview/session/s1');
    expect((await screen.findByTestId('progress')).textContent).toMatch('Question 7 of 7');
    expect(screen.getAllByTestId('bubble-transition')).toHaveLength(6);
    await ready();
    expect(screen.queryByTestId('bubble-closing')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    expect((await screen.findByTestId('bubble-closing')).textContent).toBe("That's all from me — thanks for your time. Your report is ready.");
    expect(await screen.findByTestId('report', {}, { timeout: 4000 })).toBeTruthy(); // opens after the closing line
    expect(interviewService.complete).toHaveBeenCalledWith('s1');
  });

  test('the interviewer opens with a line for the role and asks for clarification after a non-answer', async () => {
    const clarify = "Sorry, I didn't quite catch that. Could you answer in a sentence or two?";
    interviewService.answerTurn.mockResolvedValueOnce({ next: 'clarify', prompt: clarify, qIdx: 0, turn: 1 });
    interviewService.startTurn.mockImplementation((_id, idx, t) => (t === 0 ? startedTurn(_id, idx, 0) : Promise.resolve({
      question: question(idx, { turns: [mainTurn(idx, { text: 'ggjhg', skipped: false, nonAnswer: true }),
        { t: 1, kind: 'clarify', prompt: clarify, timeLimitSec: 120, startedAt: new Date().toISOString(), remainingSec: 120, answer: null }] }),
      turn: { t: 1, kind: 'clarify', prompt: clarify, timeLimitSec: 120, startedAt: new Date().toISOString(), remainingSec: 120, answer: null },
    })));
    renderAt('/interview/session/s1');
    const opening = await screen.findByTestId('bubble-opening');
    expect(opening.textContent).toBe("Hi, I'll be interviewing you for the Frontend Developer role today. We'll go through about 7 questions — answer as you would in a real interview.");
    expect(screen.getByTestId('transcript').firstElementChild).toBe(opening);
    await ready();
    fireEvent.change(answerBox(), { target: { value: 'ggjhg' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    expect((await screen.findByTestId('bubble-clarify')).textContent).toBe(clarify);
    expect(interviewService.startTurn).toHaveBeenLastCalledWith('s1', 0, 1);
    expect(screen.getByTestId('progress').textContent).toMatch('Question 1 of 7');
    expect(screen.queryByTestId('followup-badge')).toBeNull(); // a clarification is not a follow-up
  });

  const busyErr = (sec) => Object.assign(err(503, 'INTERVIEWER_BUSY'), { retryAfterSeconds: sec });
  const fakeTimers = () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(NOW);
  };
  const submitAnswer = async () => {
    renderAt('/interview/session/s1');
    await act(() => vi.advanceTimersByTimeAsync(0));
    fireEvent.change(answerBox(), { target: { value: 'An answer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
  };

  test('INTERVIEWER_BUSY: "needs a moment — retrying in Ns", then the same answer is posted again', async () => {
    fakeTimers();
    interviewService.answerTurn.mockRejectedValueOnce(busyErr(5)).mockRejectedValueOnce(busyErr(5));
    await submitAnswer();
    expect(screen.getByTestId('interviewer-moment').textContent).toMatch('The interviewer needs a moment — retrying in 5s');
    await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(screen.getByTestId('interviewer-moment').textContent).toMatch('retrying in 3s'); // a live countdown
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(1);
    await act(() => vi.advanceTimersByTimeAsync(3000));
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(2);
    await act(() => vi.advanceTimersByTimeAsync(5000));
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(3);
    for (const call of interviewService.answerTurn.mock.calls) {
      expect(call).toEqual(['s1', 0, 0, { text: 'An answer', source: 'text', skipped: false }]); // the saved answer each time
    }
    expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7');
  });

  test('after 3 automatic retries the room stops and shows Retry (never an endless spinner)', async () => {
    fakeTimers();
    interviewService.answerTurn.mockRejectedValue(busyErr(2));
    await submitAnswer();
    for (let i = 0; i < 4; i += 1) await act(() => vi.advanceTimersByTimeAsync(2000));
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(4); // the first try + 3 automatic retries
    expect(screen.getByTestId('eval-failed').textContent).toMatch('The interviewer needs a moment');
    await act(() => vi.advanceTimersByTimeAsync(10000));
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(4); // stopped
    interviewService.answerTurn.mockImplementationOnce(moveOn);
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(5);
    expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7');
  });

  test('"Interviewer is thinking… (Ns)" and, after 45 s, Keep waiting / Try again / Save & exit', async () => {
    fakeTimers();
    let resolveFirst;
    interviewService.answerTurn.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    await submitAnswer();
    await act(() => vi.advanceTimersByTimeAsync(12000));
    expect(screen.getByTestId('evaluating').textContent).toMatch('Interviewer is thinking… (12s)');
    expect(screen.queryByTestId('slow-options')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(34000));
    const options = screen.getByTestId('slow-options');
    expect(['Keep waiting', 'Try again', 'Save & exit'].every((name) => within(options).getByRole('button', { name }))).toBe(true);
    fireEvent.click(within(options).getByRole('button', { name: 'Keep waiting' }));
    expect(screen.queryByTestId('slow-options')).toBeNull();
    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(screen.queryByTestId('slow-options')).toBeNull(); // dismissed for this turn
    await act(async () => resolveFirst({ next: 'question', transition: 'Okay.', qIdx: 1, turn: 0 }));
    expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7');
  });

  test('"Try again" after 45 s re-posts the saved answer; a stale late reply is ignored', async () => {
    fakeTimers();
    let resolveFirst;
    interviewService.answerTurn.mockImplementationOnce(() => new Promise((r) => { resolveFirst = r; }));
    await submitAnswer();
    await act(() => vi.advanceTimersByTimeAsync(46000));
    interviewService.answerTurn.mockImplementationOnce(moveOn);
    fireEvent.click(within(screen.getByTestId('slow-options')).getByRole('button', { name: 'Try again' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(interviewService.answerTurn).toHaveBeenCalledTimes(2);
    expect(interviewService.answerTurn.mock.calls[1]).toEqual(['s1', 0, 0, { text: 'An answer', source: 'text', skipped: false }]);
    expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7');
    await act(async () => resolveFirst({ next: 'question', transition: 'Late.', qIdx: 1, turn: 0 }));
    expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7'); // nothing changed
  });

  test('"Save & exit" leaves the interview in progress (not abandoned) so it can be resumed', async () => {
    fakeTimers();
    interviewService.answerTurn.mockImplementationOnce(() => new Promise(() => {}));
    await submitAnswer();
    await act(() => vi.advanceTimersByTimeAsync(46000));
    fireEvent.click(within(screen.getByTestId('slow-options')).getByRole('button', { name: 'Save & exit' }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(interviewService.abandon).not.toHaveBeenCalled();
    expect(screen.getByTestId('setup') || screen.getByTestId('resume-card')).toBeTruthy(); // back on /interview
  });

  test('resuming with a saved (pending) answer offers Retry with that answer', async () => {
    const saved = question(0, { evalStatus: 'pending', turns: [{ ...mainTurn(0, { text: 'My saved answer', skipped: false, source: 'text' }),
      startedAt: new Date(NOW).toISOString() }] });
    interviewService.get.mockResolvedValue(session({ questions: CATS.map((_, idx) => (idx === 0 ? saved : question(idx))) }));
    renderAt('/interview/session/s1');
    expect((await screen.findByTestId('eval-failed')).textContent).toMatch("Couldn't evaluate");
    fireEvent.click(screen.getByRole('button', { name: /Retry/ }));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0,
      { text: 'My saved answer', source: 'text', skipped: false }));
  });

  test('a rephrased question is a plain interviewer bubble without the Follow-up label', async () => {
    const rephrased = 'Put simply: which project did you enjoy most, and why?';
    interviewService.answerTurn.mockResolvedValueOnce({ next: 'rephrase', prompt: rephrased, qIdx: 0, turn: 1 });
    interviewService.startTurn.mockImplementation((_id, idx, t) => (t === 0 ? startedTurn(_id, idx, 0) : Promise.resolve({
      question: question(idx), turn: { t: 1, kind: 'rephrase', prompt: rephrased, timeLimitSec: 120, startedAt: new Date().toISOString(), remainingSec: 120, answer: null },
    })));
    renderAt('/interview/session/s1');
    await ready();
    fireEvent.change(answerBox(), { target: { value: 'Sorry, can you rephrase?' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    const bubble = await screen.findByTestId('bubble-rephrase');
    expect(bubble.textContent).toBe(rephrased); // no "Follow-up" label
    expect(screen.queryByTestId('followup-badge')).toBeNull();
  });

  test('End interview asks first, then abandons', async () => {
    interviewService.abandon.mockResolvedValue(session({ status: 'abandoned' }));
    renderAt('/interview/session/s1');
    fireEvent.click(await screen.findByRole('button', { name: 'End interview' }));
    expect(interviewService.abandon).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByTestId('end-confirm')).getByRole('button', { name: 'End interview' }));
    await waitFor(() => expect(interviewService.abandon).toHaveBeenCalledWith('s1'));
    expect(await screen.findByTestId('setup')).toBeTruthy();
  });

  test('paste and drag-drop are allowed when the session does not block paste (and old sessions without the flag)', async () => {
    renderAt('/interview/session/s1'); // config.blockPaste false
    await ready();
    expect(fireEvent.paste(answerBox(), { clipboardData: { getData: () => 'pasted' } })).toBe(true); // not prevented
    expect(fireEvent.drop(answerBox())).toBe(true);
    expect(screen.getByTestId('paste-note').textContent).toBe('');
    fireEvent.change(answerBox(), { target: { value: 'My typed answer' } });
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0,
      { text: 'My typed answer', source: 'text', skipped: false })); // no pasteAttempts sent
    cleanup();
    interviewService.get.mockResolvedValue(session({ config: {} })); // an old session: no blockPaste
    renderAt('/interview/session/s1');
    await ready();
    expect(fireEvent.paste(answerBox(), { clipboardData: { getData: () => 'pasted' } })).toBe(true);
  });

  test('with blockPaste on: paste, context-menu paste and drop are blocked, counted per answer and sent; typing works', async () => {
    interviewService.get.mockResolvedValue(session({ config: { blockPaste: true } }));
    renderAt('/interview/session/s1');
    await ready();
    expect(fireEvent.paste(answerBox(), { clipboardData: { getData: () => 'pasted' } })).toBe(false); // prevented
    expect(fireEvent.paste(answerBox())).toBe(false); // the context menu's Paste fires the same event
    expect(fireEvent.drop(answerBox())).toBe(false);
    expect(screen.getByTestId('paste-note').textContent)
      .toBe('Pasting is disabled during the interview — please type your answer.');
    fireEvent.change(answerBox(), { target: { value: 'My typed answer' } }); // typing and editing still work
    expect(answerBox().value).toBe('My typed answer');
    fireEvent.click(screen.getByRole('button', { name: 'Submit answer' }));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0,
      { text: 'My typed answer', source: 'text', skipped: false, pasteAttempts: 3 }));
    await waitFor(() => expect(screen.getByTestId('progress').textContent).toMatch('Question 2 of 7'));
    await ready();
    expect(screen.getByTestId('paste-note').textContent).toBe(''); // the next answer starts again
    fireEvent.paste(answerBox());
    fireEvent.click(screen.getByRole('button', { name: 'Skip' }));
    await waitFor(() => expect(interviewService.answerTurn).toHaveBeenLastCalledWith('s1', 1, 0,
      { text: '', source: 'text', skipped: true, pasteAttempts: 1 }));
  });
});

describe('report page', () => {
  const evaluation = (idx) => ({
    scores: {}, followUpsAsked: idx === 1 ? 2 : 0, skipped: idx === 4, noClearAnswer: idx === 5, offTopic: idx === 3, scaffolded: idx === 2,
    coveredPoints: idx === 1 ? ['Mentions DNS'] : [], missedPoints: idx === 1 ? ['No caching'] : [], feedback: `Feedback ${idx + 1}`,
  });
  const turnsFor = (idx) => {
    if (idx === 4) return [mainTurn(idx, { text: '', skipped: true, timeExceeded: false })];
    if (idx === 5) {
      return [mainTurn(idx, { text: ';.;.;.', skipped: false, nonAnswer: true }),
        { t: 1, kind: 'clarify', prompt: "Sorry, I didn't quite catch that.", answer: { text: '.......', skipped: false, nonAnswer: true } }];
    }
    if (idx === 6) return [];
    const main = mainTurn(idx, { text: `Answer ${idx + 1}`, skipped: false, timeExceeded: idx === 2 });
    if (idx !== 1) return [main];
    return [main, { t: 1, kind: 'followup', prompt: 'How exactly does the browser find the server?', answer: { text: 'Follow-up answer 1', skipped: false } },
      { t: 2, kind: 'followup', prompt: 'What would happen if that lookup failed?', answer: { text: '', skipped: true } }];
  };
  const report = (over = {}) => session({
    status: 'completed', completedAt: '2026-12-04T10:20:00Z', current: null,
    overall: { technical: 72, communication: 65, problemSolving: 58, confidence: null, total: 65 },
    report: { status: 'done', summary: 'A solid start.', strengths: ['Clear structure', 'Good HTTP basics', 'Calm tone'], improvements: ['More examples', 'Talk about testing', 'Be specific'] },
    questions: CATS.map((_, idx) => question(idx, { status: 'done', turns: turnsFor(idx), evaluation: evaluation(idx) })),
    ...over,
  });

  test('shows N/A confidence, strengths and every question with its follow-ups and "needed prompting"', async () => {
    interviewService.get.mockResolvedValue(report());
    renderAt('/interview/report/s1');
    expect((await screen.findByTestId('overall-total')).textContent).toMatch('65');
    expect(screen.getByTestId('score-confidence').textContent).toMatch('N/A in text mode');
    expect(screen.getByTestId('score-technical').textContent).toMatch('72');
    expect(screen.getByTestId('report').textContent).toMatch('Frontend Developer · Text mode'); // the old session's 'medium' is not shown
    expect(screen.getByTestId('report').textContent).not.toMatch(/Medium/);
    expect(within(screen.getByTestId('strengths')).getAllByRole('listitem')).toHaveLength(3);
    expect(screen.getByText('Clear structure')).toBeTruthy();
    const reviews = screen.getAllByTestId('question-review');
    expect(reviews).toHaveLength(7);
    expect(within(reviews[1]).getByTestId('needed-prompting').textContent).toBe('Needed prompting (2)');
    expect(within(reviews[0]).queryByTestId('needed-prompting')).toBeNull();
    expect(within(reviews[1]).getAllByTestId('turn-followup')).toHaveLength(2);
    expect(within(reviews[1]).getByText('How exactly does the browser find the server?')).toBeTruthy();
    expect(within(reviews[1]).getByText('Follow-up answer 1')).toBeTruthy();
    expect(within(reviews[1]).getByText('Answer 2')).toBeTruthy();
    const strong = within(reviews[1]).getByTestId('strong-answer');
    expect(strong.tagName).toBe('DIV'); // always visible
    expect(within(strong).getByText('A strong answer would cover:')).toBeTruthy();
    expect(within(strong).queryByText('Feedback 2')).toBeNull(); // the feedback is separate
    expect(within(reviews[1]).getByTestId('feedback').textContent).toBe('FeedbackFeedback 2');
    expect(within(strong).getAllByTestId('point-covered').map((li) => li.textContent)).toEqual(['Covered: Mentions DNS']);
    expect(within(strong).getAllByTestId('point-missed').map((li) => li.textContent)).toEqual(['Missed: No caching']);
    expect(within(strong).getAllByTestId('point-covered')[0].querySelector('svg')).toBeTruthy(); // ✓ / ✗ icons
    expect(within(reviews[0]).queryByTestId('strong-answer')).toBeNull(); // no points → no list
    expect(within(reviews[1]).getByText('Feedback 2')).toBeTruthy();
    expect(within(reviews[2]).getByText('Time exceeded')).toBeTruthy();
    expect(within(reviews[2]).getByTestId('needed-hint').textContent).toBe('Needed a hint');
    expect(within(reviews[4]).getAllByText('Skipped').length).toBeGreaterThan(0);
    expect(within(reviews[5]).getByTestId('no-clear-answer').textContent).toBe('No clear answer');
    expect(within(reviews[5]).getByTestId('turn-clarify').textContent).toMatch("Interviewer: Sorry, I didn't quite catch that.");
    expect(within(reviews[3]).getByTestId('off-topic').textContent).toBe('Off topic');
    expect(within(reviews[0]).queryByTestId('off-topic')).toBeNull();
    expect(within(reviews[6]).getByText('Not reached')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Start another' }).getAttribute('href')).toBe('/interview');
  });

  test('a question answered well without follow-ups shows its points with ✓ and the feedback separately', async () => {
    const good = report();
    good.questions[0] = question(0, { status: 'done', turns: [mainTurn(0, { text: 'A strong answer', skipped: false })],
      evaluation: { scores: {}, followUpsAsked: 0, coveredPoints: ['Explains the project', 'Names the stack', 'Describes the outcome'],
        missedPoints: [], feedback: 'Clear and specific answer.' } });
    interviewService.get.mockResolvedValue(good);
    renderAt('/interview/report/s1');
    const review = (await screen.findAllByTestId('question-review'))[0];
    const strong = within(review).getByTestId('strong-answer');
    expect(within(strong).getAllByTestId('point-covered').map((li) => li.textContent)).toEqual([
      'Covered: Explains the project', 'Covered: Names the stack', 'Covered: Describes the outcome']);
    expect(within(strong).queryByTestId('point-missed')).toBeNull();
    expect(strong.textContent).not.toMatch('Clear and specific answer.');
    expect(within(review).getByTestId('feedback').textContent).toMatch('Clear and specific answer.');
    expect(within(review).queryByTestId('needed-prompting')).toBeNull();
  });

  test('a video interview shows the delivery of each spoken answer and the overall pace', async () => {
    const spokenReport = report({ mode: 'video', speech: { wpm: 128, words: 256, seconds: 120, fillerCount: 3 } });
    spokenReport.questions[0] = question(0, { status: 'done', evaluation: { scores: {}, followUpsAsked: 0, feedback: 'Fine.' },
      turns: [mainTurn(0, { text: 'A spoken answer', skipped: false, source: 'speech', wpm: 131, fillerCount: 1 })] });
    spokenReport.questions[2] = question(2, { status: 'done', evaluation: { scores: {}, followUpsAsked: 0, feedback: 'Fine.' },
      turns: [mainTurn(2, { text: 'A typed answer', skipped: false, source: 'text' })] });
    interviewService.get.mockResolvedValue(spokenReport);
    renderAt('/interview/report/s1');
    expect((await screen.findByTestId('speaking-pace')).textContent).toMatch('Speaking pace: 128 words per minute · 3 filler words');
    const reviews = screen.getAllByTestId('question-review');
    expect(within(reviews[0]).getByTestId('answer-delivery').textContent).toMatch('131 wpm · 1 filler word');
    expect(within(reviews[0]).getByText(/Your answer \(spoken\)/)).toBeTruthy();
    expect(within(reviews[2]).queryByTestId('answer-delivery')).toBeNull();
  });

  test('presence, tips, the Confidence breakdown (overall and per question) and how Confidence is calculated', async () => {
    const breakdown = { confidence: 58, language: 55,
      delivery: { score: 52, longPausesPerMin: 2.5, silenceRatio: 0.48, fillersPerMin: 1.2, wpm: 104 },
      presence: { score: 64, attentionOnScreenPct: 66, uprightCenteredPct: 62, facePresentPct: 90, headStability: 75, calibrated: false } };
    const r = report({ mode: 'video', confidenceBreakdown: breakdown,
      visual: { attentionOnScreenPct: 66, uprightCenteredPct: 62, facePresentPct: 76, headStability: 81, blinkRatePerMin: 12, score: 62,
        answers: 2, calibrated: false } });
    r.questions[0] = question(0, { status: 'done', turns: [mainTurn(0, { text: 'A spoken answer', skipped: false, source: 'speech', wpm: 120,
      fillerCount: 0, visual: { attentionOnScreenPct: 44.6, uprightCenteredPct: 61, facePresentPct: 80, headStability: 79.4,
        blinkRatePerMin: 12, framesAnalysed: 30, calibrated: false } })],
      evaluation: { scores: {}, followUpsAsked: 0, feedback: 'Fine.', confidenceParts: { confidence: 61, language: 60,
        delivery: { score: 58, longPausesPerMin: 1, silenceRatio: 0.3, fillersPerMin: 0, wpm: 120 }, presence: null } } });
    interviewService.get.mockResolvedValue(r);
    renderAt('/interview/report/s1');
    const overall = await screen.findByTestId('confidence-breakdown');
    expect(overall.textContent).toMatch('Confidence 58 — breakdown');
    expect(within(overall).getByTestId('overall-confidence-delivery').textContent).toMatch('2.5 long pauses/min · silence 48 % · 1.2 fillers/min · 104 wpm');
    expect(within(overall).getByTestId('overall-confidence-presence').textContent).toMatch('attention on screen 66 % · upright & centred 62 %');
    expect(within(overall).getByTestId('overall-confidence-language').textContent).toMatch('55');
    expect(overall.textContent).toMatch('behavioural indicators, not judgements of emotion or personality');
    expect(within(overall).queryByTestId('skipped-lowers-confidence')).toBeNull(); // the old note is gone
    const section = screen.getByTestId('visual-engagement');
    expect(within(section).getByTestId('visual-attention').textContent).toMatch('66 %');
    expect(within(section).getByTestId('visual-upright').textContent).toMatch('62 %');
    expect(within(section).getByTestId('calibration-note')).toBeTruthy();
    expect(within(section).getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      'Try to keep your attention on the interview screen.', 'Sit upright and centred, as you would in a real interview.',
      'Stay centred in the frame.']);
    const review = screen.getAllByTestId('question-review')[0];
    expect(within(review).getByTestId('answer-visual').textContent).toMatch('Attention on screen 45 % · Upright & centred 61 %');
    expect(within(review).getByTestId('question-confidence-presence').textContent).toMatch('Not measured');
    expect(within(review).getByText('Confidence 61 on this question')).toBeTruthy();
    expect(screen.getByTestId('confidence-explanation').textContent).toMatch('40 % Delivery');
    expect(screen.getByTestId('confidence-explanation').textContent).toMatch('65 % Delivery + 35 % Language');
    expect(document.body.textContent).not.toMatch('Eye contact');
  });

  test('the breakdown says how many answered questions it is based on; skipped ones are left out', async () => {
    interviewService.get.mockResolvedValue(report({ mode: 'video', confidenceBreakdown: { confidence: 61, language: 50,
      answeredQuestions: 3, delivery: { score: 60, longPausesPerMin: 1, silenceRatio: 0.3, fillersPerMin: 0, wpm: 120 }, presence: null } }));
    renderAt('/interview/report/s1');
    expect((await screen.findByTestId('confidence-based-on')).textContent).toMatch('Based on 3 answered questions');
    expect(screen.queryByTestId('skipped-lowers-confidence')).toBeNull();
    expect(screen.queryByTestId('confidence-not-enough')).toBeNull();
    expect(screen.getByTestId('confidence-explanation').textContent).toMatch('skipped questions are left out');
  });

  test('with fewer than 2 answered questions the report says Confidence could not be measured', async () => {
    interviewService.get.mockResolvedValue(report({ mode: 'video',
      overall: { technical: 40, communication: 50, problemSolving: 30, confidence: null, total: 40 },
      confidenceBreakdown: { confidence: null, language: 50, answeredQuestions: 1,
        delivery: { score: 60, longPausesPerMin: 1, silenceRatio: 0.3, fillersPerMin: 0, wpm: 120 }, presence: null } }));
    renderAt('/interview/report/s1');
    expect((await screen.findByTestId('confidence-not-enough')).textContent).toBe('Not enough answers to measure Confidence');
    expect(screen.queryByTestId('confidence-breakdown')).toBeNull();
  });

  test('a text interview has no visual section and says Confidence is not measured', async () => {
    interviewService.get.mockResolvedValue(report());
    renderAt('/interview/report/s1');
    expect((await screen.findByTestId('confidence-explanation')).textContent).toBe('Confidence is not measured in text mode.');
    expect(screen.queryByTestId('visual-engagement')).toBeNull();
  });

  test('a failed report can be retried', async () => {
    interviewService.get.mockResolvedValue(report({ report: { status: 'failed', code: 'LLM_TIMEOUT' } }));
    interviewService.complete.mockResolvedValue(report());
    renderAt('/interview/report/s1');
    fireEvent.click(await screen.findByRole('button', { name: /Retry report/ }));
    expect(await screen.findByTestId('strengths')).toBeTruthy();
    expect(interviewService.complete).toHaveBeenCalledWith('s1');
  });
});
