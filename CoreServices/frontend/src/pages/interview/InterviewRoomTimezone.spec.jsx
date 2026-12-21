// Module 8 bug fix: in Asia/Karachi (UTC+5) every question was auto-skipped at once — startedAt came without its
// offset ("…T10:00:00"), the browser read it as local time (5 hours earlier) and the countdown started at 0. The room
// now counts down from the server's remainingSec and never auto-submits on load. This file runs in UTC+5.
const PREVIOUS_TZ = process.env.TZ;
process.env.TZ = 'Asia/Karachi';

import React from 'react';
import { afterAll, afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

vi.mock('../../components/Navbar.jsx', () => ({ default: () => <nav data-testid="navbar" /> }));
vi.mock('../../services/aiService.js', () => ({ aiService: { getConsent: vi.fn() } }));
vi.mock('../../services/interviewService.js', () => ({
  interviewService: { get: vi.fn(), startTurn: vi.fn(), answerTurn: vi.fn(), complete: vi.fn(), abandon: vi.fn() },
}));

const { aiService } = await import('../../services/aiService.js');
const { interviewService } = await import('../../services/interviewService.js');
const { default: InterviewRoomPage } = await import('./InterviewRoomPage.jsx');

const NOW = Date.parse('2026-12-04T10:00:00Z'); // 15:00 in Karachi
const NAIVE_NOW = '2026-12-04T10:00:00'; // the old, offset-less format of "just started"
const CATS = ['behavioural', 'technical', 'technical', 'technical', 'problem_solving', 'problem_solving', 'behavioural'];
const session = {
  id: 's1', roleId: 'curated:frontend-developer', roleTitle: 'Frontend Developer', difficulty: 'medium', mode: 'text',
  status: 'in_progress', createdAt: NAIVE_NOW, overall: null, report: null, current: { qIdx: 0, turn: 0 }, config: { blockPaste: false },
  questions: CATS.map((category, idx) => ({ idx, category, text: `Question text ${idx + 1}`, timeLimitSec: 120, status: 'open', evalStatus: null,
    transition: null, turns: [{ t: 0, kind: 'main', prompt: `Question text ${idx + 1}`, timeLimitSec: 120, startedAt: null, remainingSec: null, answer: null }] })),
};
const startedWith = (remainingSec) => async (_id, idx, t) => {
  const turn = { t, kind: 'main', prompt: `Question text ${idx + 1}`, timeLimitSec: 120, startedAt: NAIVE_NOW, remainingSec, answer: null };
  return { question: { ...session.questions[idx], turns: [turn] }, turn, serverTime: NAIVE_NOW };
};
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
const advance = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(NOW);
  aiService.getConsent.mockResolvedValue({ granted: true });
  interviewService.get.mockResolvedValue(session);
  interviewService.answerTurn.mockResolvedValue({ next: 'question', transition: 'Okay.', qIdx: 1, turn: 0 });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});
afterAll(() => {
  if (PREVIOUS_TZ === undefined) delete process.env.TZ; else process.env.TZ = PREVIOUS_TZ;
});

const renderRoom = () => render(
  <MemoryRouter initialEntries={['/interview/session/s1']}>
    <Routes><Route path="/interview/session/:id" element={<InterviewRoomPage />} /></Routes>
  </MemoryRouter>,
);

test('the browser really runs in UTC+5 here, so an offset-less startedAt would look 5 hours old', () => {
  expect(new Date(NOW).getTimezoneOffset()).toBe(-300);
  expect((NOW - Date.parse(NAIVE_NOW)) / 3600000).toBe(5);
});

test('a just-started question is NOT auto-submitted; the countdown runs from remainingSec', async () => {
  interviewService.startTurn.mockImplementation(startedWith(120));
  renderRoom();
  await settle();
  expect(screen.getByTestId('timer').textContent).toMatch('02:00');
  await advance(5000);
  expect(screen.getByTestId('timer').textContent).toMatch('01:55');
  expect(interviewService.answerTurn).not.toHaveBeenCalled();
  expect(screen.getByTestId('progress').textContent).toMatch('Question 1 of 7');
  fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Typed in Karachi' } });
  await advance(115000);
  expect(interviewService.answerTurn).toHaveBeenCalledTimes(1); // only when it reaches 0 on this question
  expect(interviewService.answerTurn).toHaveBeenCalledWith('s1', 0, 0, { text: 'Typed in Karachi', source: 'text', skipped: false });
});

test('time that already ran out (reload after leaving) shows "Time\'s up" but does not auto-submit on load', async () => {
  interviewService.startTurn.mockImplementation(startedWith(0));
  renderRoom();
  await settle();
  await advance(3000);
  expect(screen.getByTestId('timer').textContent).toMatch("Time's up");
  expect(screen.getByTestId('time-ran-out')).toBeTruthy();
  expect(interviewService.answerTurn).not.toHaveBeenCalled();
  expect(screen.getByRole('button', { name: 'Skip' })).toBeTruthy();
});
