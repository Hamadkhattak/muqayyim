import React from 'react';
import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

// Module 10 batch 3: the admin Interviews page — overview tiles, "unavailable" when InterviewService is down,
// filters and pages, the read-only session detail, and the two actions with a confirm step.

vi.mock('../../services/adminService.js', () => ({
  adminService: { getInterviewOverview: vi.fn(), getInterviewSessions: vi.fn(), getInterviewSession: vi.fn(),
    endInterviewSession: vi.fn(), resetInterviewLimit: vi.fn() },
}));
vi.mock('../../components/admin/AdminLayout.jsx', () => ({
  default: ({ children, title }) => (<div><h1>{title}</h1>{children}</div>),
}));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { adminService } = await import('../../services/adminService.js');
const { default: AdminInterviewsPage } = await import('./AdminInterviewsPage.jsx');

const OVERVIEW = { available: true, today: 2, last7Days: 9, last7DaysByStatus: { completed: 6, abandoned: 2, expired: 1, inProgress: 0 },
  averageByCareer: [{ roleId: 'curated:web', roleTitle: 'Web Developer', completed: 4, averageTotal: 71.25 }],
  aiBusy: { today: 1, last7Days: 5 }, stuckInProgress: 1 };
const row = (id, over = {}) => ({ id, userId: 'u'.repeat(24), user: { name: 'Ayesha', email: 'a@example.com' }, roleId: 'curated:web',
  roleTitle: 'Web Developer', mode: 'text', difficulty: 'medium', status: 'completed', createdAt: '2026-12-05T08:00:00Z', total: 70, stuck: false, ...over });
const LIST = { items: [row('s1'), row('s2', { status: 'in_progress', total: null, stuck: true })], total: 45, page: 1, limit: 20, pages: 3,
  careers: [{ roleId: 'curated:web', roleTitle: 'Web Developer' }] };
const DETAIL = { ...row('s2', { status: 'in_progress', total: null }), overall: { technical: 60, communication: 80, problemSolving: 60, confidence: 55, total: 67 },
  confidenceBreakdown: { confidence: 55, delivery: 60, presence: 50, language: 52, answeredQuestions: 4 },
  questions: [{ idx: 0, category: 'behavioural', text: 'Tell me about a project.', turns: [{ t: 0, kind: 'main', prompt: 'Tell me about a project.', answer: { text: 'I built a shop.', skipped: false } },
    { t: 1, kind: 'followup', prompt: 'What was hard?', answer: { text: 'Payments.', skipped: false } }],
  evaluation: { scores: { communication: 80, total: 80 }, feedback: 'Clear and concrete.' } },
  { idx: 1, category: 'technical', text: null, turns: [] }] };

beforeEach(() => {
  vi.clearAllMocks();
  adminService.getInterviewOverview.mockResolvedValue(OVERVIEW);
  adminService.getInterviewSessions.mockResolvedValue(LIST);
  adminService.getInterviewSession.mockResolvedValue(DETAIL);
});
afterEach(cleanup);

test('overview tiles and the average score per career', async () => {
  render(<AdminInterviewsPage />);
  expect((await screen.findByTestId('tile-today')).textContent).toContain('2');
  expect(screen.getByTestId('tile-week').textContent).toContain('6 completed · 2 abandoned · 1 expired');
  expect(screen.getByTestId('tile-busy').textContent).toMatch(/1.*today · 5 in 7 days/);
  expect(screen.getByTestId('tile-stuck').textContent).toContain('1');
  expect(screen.getByTestId('average-by-career').textContent).toContain('Web Developer471.3');
});

test('InterviewService down → "unavailable" for the overview and the list shows the error', async () => {
  adminService.getInterviewOverview.mockResolvedValue({ available: false });
  adminService.getInterviewSessions.mockRejectedValue({ response: { status: 503, data: { message: 'The interview service is unavailable right now.' } } });
  render(<AdminInterviewsPage />);
  expect(await screen.findByTestId('interviews-unavailable')).toBeTruthy();
  expect((await screen.findByText('The interview service is unavailable right now.'))).toBeTruthy();
});

test('filters are sent when applied; pages move', async () => {
  render(<AdminInterviewsPage />);
  await screen.findAllByTestId('session-row');
  expect(adminService.getInterviewSessions).toHaveBeenLastCalledWith({ page: 1, limit: 20 });
  fireEvent.change(screen.getByLabelText('User (email or id)'), { target: { value: 'a@example.com' } });
  fireEvent.change(screen.getByLabelText('Career'), { target: { value: 'curated:web' } });
  fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'completed' } });
  fireEvent.change(screen.getByLabelText('From'), { target: { value: '2026-12-01' } });
  fireEvent.click(screen.getByRole('button', { name: 'Apply' }));
  await waitFor(() => expect(adminService.getInterviewSessions).toHaveBeenLastCalledWith(
    { user: 'a@example.com', career: 'curated:web', status: 'completed', from: '2026-12-01', page: 1, limit: 20 }));
  fireEvent.click(screen.getByRole('button', { name: 'Next' }));
  await waitFor(() => expect(adminService.getInterviewSessions).toHaveBeenLastCalledWith(expect.objectContaining({ page: 2 })));
  expect(screen.getByTestId('pagination').textContent).toContain('45 interview(s)');
  expect(screen.getAllByTestId('session-row')[1].textContent).toContain('(stuck)');
});

test('the detail shows answers, feedback, scores and the Confidence breakdown, read-only', async () => {
  render(<AdminInterviewsPage />);
  fireEvent.click((await screen.findAllByRole('button', { name: /View interview/ }))[1]);
  const detail = await screen.findByTestId('session-detail');
  await within(detail).findByTestId('session-questions');
  expect(adminService.getInterviewSession).toHaveBeenCalledWith('s2');
  const q = within(detail).getAllByTestId('session-question');
  expect(q).toHaveLength(1); // a question not written yet is not shown
  expect(q[0].textContent).toContain('I built a shop.');
  expect(q[0].textContent).toContain('Interviewer (followup): What was hard?');
  expect(within(q[0]).getByTestId('question-feedback').textContent).toBe('Clear and concrete.');
  expect(within(detail).getByTestId('overall-scores').textContent).toContain('Total: 67');
  expect(within(detail).getByTestId('confidence-breakdown').textContent).toMatch(/Delivery: 60.*Presence: 50.*Language: 52/);
  expect(within(detail).queryAllByRole('textbox')).toHaveLength(0);
  expect(detail.textContent).not.toMatch(/medium/i); // a stored (old) difficulty is never shown
  expect(within(detail).getByTestId('paste-attempts').textContent).toBe('Paste allowed'); // no blockPaste (old session)
  expect(within(detail).queryByTestId('question-paste-attempts')).toBeNull();
});

test('the detail shows the blocked paste attempts read-only, for the session and per question', async () => {
  adminService.getInterviewSession.mockResolvedValue({ ...DETAIL, blockPaste: true, pasteAttempts: 2,
    questions: DETAIL.questions.map((q) => ({ ...q, pasteAttempts: q.idx === 0 ? 2 : 0 })) });
  render(<AdminInterviewsPage />);
  fireEvent.click((await screen.findAllByRole('button', { name: /View interview/ }))[1]);
  const detail = await screen.findByTestId('session-detail');
  await within(detail).findByTestId('session-questions');
  expect(within(detail).getByTestId('paste-attempts').textContent).toBe('Paste blocked · Paste attempts: 2');
  expect(within(detail).getByTestId('question-paste-attempts').textContent).toBe('Paste attempts: 2');
  expect(within(detail).getByTestId('overall-scores').textContent).toContain('Total: 67'); // scores unchanged
  expect(within(detail).queryAllByRole('textbox')).toHaveLength(0);
});

test('ending a stuck interview and resetting the daily limit both need a confirm', async () => {
  adminService.endInterviewSession.mockResolvedValue({ ...DETAIL, status: 'abandoned', endedByAdmin: true, overall: null });
  adminService.resetInterviewLimit.mockResolvedValue({ interviewsCountedBefore: 3, aiCallsUsedBefore: 40 });
  render(<AdminInterviewsPage />);
  fireEvent.click((await screen.findAllByRole('button', { name: /View interview/ }))[1]);
  fireEvent.click(await screen.findByTestId('end-session'));
  expect(screen.getByTestId('confirm-dialog').textContent).toContain('No score is calculated');
  expect(adminService.endInterviewSession).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('confirm-button'));
  await waitFor(() => expect(adminService.endInterviewSession).toHaveBeenCalledWith('s2'));
  await waitFor(() => expect(screen.queryByTestId('end-session')).toBeNull()); // now abandoned
  fireEvent.click(screen.getByTestId('reset-limit'));
  fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
  expect(adminService.resetInterviewLimit).not.toHaveBeenCalled();
  fireEvent.click(screen.getByTestId('reset-limit'));
  fireEvent.click(screen.getByTestId('confirm-button'));
  await waitFor(() => expect(adminService.resetInterviewLimit).toHaveBeenCalledWith('u'.repeat(24)));
});

test('the nav says "Interviews" (no "soon", no question bank) and the route exists', () => {
  const nav = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/adminNav.js'), 'utf8');
  expect(nav).toMatch(/label: 'Interviews', to: '\/admin\/interviews'/);
  expect(nav).not.toContain('Interview Bank');
  expect(fs.readFileSync(path.join(process.cwd(), 'src/App.jsx'), 'utf8')).toContain('path="/admin/interviews"');
});
