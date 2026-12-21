import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Module 7 Part 5a: Skill Verification pages with mocked services. Timer, autosave and polling tests use fake timers
// (no real waits).
vi.mock('../../services/skillVerificationService.js', () => ({
  skillVerificationService: { listSkills: vi.fn(), listRoles: vi.fn(), start: vi.fn(), get: vi.fn(), saveAnswers: vi.fn(), submit: vi.fn() },
}));
vi.mock('../../services/aiService.js', () => ({ aiService: { getConsent: vi.fn(), giveConsent: vi.fn(), withdrawConsent: vi.fn() } }));
vi.mock('../../components/Navbar.jsx', () => ({ default: () => <nav data-testid="navbar" /> }));

const { skillVerificationService: svc } = await import('../../services/skillVerificationService.js');
const { aiService } = await import('../../services/aiService.js');
const { default: SkillVerificationPage } = await import('./SkillVerificationPage.jsx');
const { default: QuizPage } = await import('./QuizPage.jsx');
const { default: Badge, levelVariant } = await import('../../components/Badge.jsx');

const CONSENT = { granted: true, version: 'v', currentVersion: 'v', text: 'Notice text.' };
const row = (skill, extra = {}) => ({ skill, skillKey: skill.toLowerCase(), source: 'manual', verified: null, lastFull: null,
  attemptsLeft: { full: 3, practice: 5 }, inProgressAttemptId: null, gradingAttemptId: null, ...extra });
const LIMITS = { full: 3, practice: 5, minutes: 30, timezone: 'Asia/Karachi' };

const NOW = Date.parse('2026-12-03T10:00:00Z');
const mcq = (n, extra = {}) => ({ id: `q${n}`, slot: n, type: 'mcq', difficulty: 'easy', weight: 1, subtopic: 'Hooks',
  stem: `Question ${n}?`, options: ['A', 'B', 'C', 'D'], ...extra });
const short = (n) => ({ id: `q${n}`, slot: n, type: 'short', difficulty: 'hard', weight: 3, subtopic: 'State', stem: `Explain ${n}.` });
const attempt = (extra = {}) => ({
  id: 'att1', skill: 'React', mode: 'full', status: 'in_progress', subtopics: ['Hooks', 'State'],
  startedAt: new Date(NOW).toISOString(), expiresAt: new Date(NOW + 10 * 60000).toISOString(), serverTime: new Date(NOW).toISOString(),
  questions: [mcq(1), mcq(2), short(3)], answers: [], ...extra,
});
const GRADED = attempt({
  status: 'graded',
  questions: [
    { ...mcq(1), correctIndex: 2, explanation: 'Because C.', result: { earned: 1, max: 1, correct: true } },
    { ...mcq(2), correctIndex: 0, explanation: 'Because A.', result: { earned: 0, max: 1, correct: false } },
    { ...short(3), keyPoints: ['First idea', 'Second idea'], explanation: 'Both ideas.',
      result: { earned: 1.5, max: 3, score: 0.5, covered: 1, total: 2, coveredKeyPoints: [0], feedback: 'Mention the second idea.' } },
  ],
  answers: [{ questionId: 'q1', choice: 2, text: '' }, { questionId: 'q2', choice: 1, text: '' }, { questionId: 'q3', choice: null, text: 'My idea.' }],
  result: { earned: 2.5, total: 5, percent: 50, level: 'Developing',
    bySubtopic: [{ subtopic: 'Hooks', earned: 1, total: 2, percent: 50, weak: true }, { subtopic: 'State', earned: 1.5, total: 3, percent: 50, weak: true }],
    weakSubtopics: ['Hooks', 'State'] },
});

beforeEach(() => {
  vi.clearAllMocks();
  aiService.getConsent.mockResolvedValue(CONSENT);
  svc.listSkills.mockResolvedValue({ data: [row('React')], limits: LIMITS });
  svc.saveAnswers.mockResolvedValue({ saved: 1, answers: [] });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderPage = () => render(
  <MemoryRouter initialEntries={['/skill-verification']}>
    <Routes>
      <Route path="/skill-verification" element={<SkillVerificationPage />} />
      <Route path="/skill-verification/quiz/:id" element={<div data-testid="quiz-route" />} />
    </Routes>
  </MemoryRouter>,
);
const renderQuiz = (id = 'att1') => render(
  <MemoryRouter initialEntries={[`/skill-verification/quiz/${id}`]}>
    <Routes><Route path="/skill-verification/quiz/:id" element={<QuizPage />} /></Routes>
  </MemoryRouter>,
);
const useClock = () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
  vi.setSystemTime(NOW);
};
const settle = () => act(() => vi.advanceTimersByTimeAsync(0));
const advance = (ms) => act(() => vi.advanceTimersByTimeAsync(ms));

// ── Badge ─────────────────────────────────────────────────────────────────────
describe('Badge', () => {
  test('variants and the level mapping; the text carries the meaning', () => {
    expect(['Advanced', 'Intermediate', 'Developing', 'Not yet', 'x'].map(levelVariant))
      .toEqual(['advanced', 'intermediate', 'developing', 'not_yet', 'neutral']);
    render(<Badge variant="advanced">Advanced</Badge>);
    expect(screen.getByText('Advanced').dataset.variant).toBe('advanced');
  });
});

// ── page: consent and tabs ────────────────────────────────────────────────────
describe('Skill Verification page', () => {
  test('without consent the consent card is shown; agreeing shows the content', async () => {
    const user = userEvent.setup();
    aiService.getConsent.mockResolvedValue({ ...CONSENT, granted: false });
    aiService.giveConsent.mockResolvedValue(CONSENT);
    renderPage();
    expect(await screen.findByTestId('consent-gate')).toBeTruthy();
    expect(screen.queryByRole('tablist')).toBeNull();
    expect(svc.listSkills).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: 'Agree and turn on' }));
    expect(await screen.findByRole('tablist')).toBeTruthy();
    expect(await screen.findByTestId('skill-row')).toBeTruthy();
  });

  test('two tabs: My Skills and Role Assessment; arrow keys move between them', async () => {
    const user = userEvent.setup();
    svc.listRoles.mockResolvedValue({ data: [], limits: { role: 2, minutes: 40, maxSkills: 10 } });
    renderPage();
    const tabs = await screen.findAllByRole('tab');
    expect(tabs.map((t) => t.textContent)).toEqual(['My Skills', 'Role Assessment']);
    expect(tabs[0].getAttribute('aria-selected')).toBe('true');
    await user.click(tabs[1]);
    expect(await screen.findByTestId('no-roles')).toBeTruthy(); // Part 5b: the real Role Assessment tab
    tabs[1].focus();
    await user.keyboard('{ArrowRight}');
    expect(screen.getByRole('tab', { name: 'My Skills' }).getAttribute('aria-selected')).toBe('true');
    expect(document.activeElement.textContent).toBe('My Skills');
  });

  test('an AI_CONSENT_REQUIRED answer (withdrawn elsewhere) shows the consent card', async () => {
    svc.listSkills.mockRejectedValue(Object.assign(new Error('x'), { code: 'AI_CONSENT_REQUIRED' }));
    aiService.getConsent.mockResolvedValueOnce(CONSENT).mockResolvedValue({ ...CONSENT, granted: false });
    renderPage();
    expect(await screen.findByTestId('consent-gate')).toBeTruthy();
  });
});

// ── My Skills list ────────────────────────────────────────────────────────────
describe('My Skills', () => {
  test('rows: source chips, level badge with score, attempts left, Verify / Resume / Try again, disabled with a reason', async () => {
    svc.listSkills.mockResolvedValue({ limits: LIMITS, data: [
      row('React', { verified: { level: 'Advanced', score: 88.5 }, lastFull: { percent: 88.5 } }),
      row('Python', { source: 'cv', inProgressAttemptId: 'run1' }),
      row('Docker', { source: 'github' }),
      row('Jest', { source: 'learning', lastFull: { percent: 40 }, attemptsLeft: { full: 0, practice: 5 } }),
    ] });
    renderPage();
    const rows = await screen.findAllByTestId('skill-row');
    expect(rows.map((r) => within(r).getByTestId('source-chip').textContent)).toEqual(['Profile', 'CV', 'GitHub', 'Learning path']);
    expect(within(rows[0]).getByTestId('level-badge').textContent).toBe('Advanced · 89 %');
    expect(within(rows[0]).getByTestId('level-badge').dataset.variant).toBe('advanced');
    expect(within(rows[2]).getByTestId('attempts-left').textContent).toBe('Today: 3 full and 5 practice quizzes left');
    expect(rows.map((r) => within(r).getByRole('button').textContent)).toEqual(['Try again', 'Resume', 'Verify', 'Try again']);
    const limited = within(rows[3]).getByRole('button');
    expect(limited.disabled).toBe(true);
    expect(document.getElementById(limited.getAttribute('aria-describedby')).textContent).toMatch(/No full quizzes left today/);
  });

  test('empty and error states; a search box when there are more than 15 skills', async () => {
    const user = userEvent.setup();
    svc.listSkills.mockResolvedValueOnce({ data: [], limits: LIMITS });
    renderPage();
    expect(await screen.findByTestId('no-skills')).toBeTruthy();
    cleanup();
    svc.listSkills.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 503, code: 'QUIZ_UNAVAILABLE' }));
    renderPage();
    expect((await screen.findByRole('alert')).textContent).toMatch(/not available right now/);
    cleanup();
    svc.listSkills.mockResolvedValueOnce({ limits: LIMITS, data: [...Array(16).keys()].map((i) => row(`Skill ${i}`)) });
    renderPage();
    const search = await screen.findByTestId('skill-search');
    await user.type(search, 'Skill 1');
    expect(screen.getAllByTestId('skill-row')).toHaveLength(7); // Skill 1, 10-15
  });

  test('starting: "Preparing your quiz…", one request even on double clicks, then the quiz', async () => {
    const user = userEvent.setup();
    let resolve;
    svc.start.mockReturnValue(new Promise((r) => { resolve = r; }));
    renderPage();
    const button = await screen.findByRole('button', { name: 'Verify: React' });
    await user.dblClick(button);
    expect(screen.getByTestId('preparing').textContent).toMatch(/Preparing your quiz for React… This can take 10–20 seconds/);
    expect(button.disabled).toBe(true);
    expect(svc.start).toHaveBeenCalledTimes(1);
    expect(svc.start).toHaveBeenCalledWith({ skill: 'React', mode: 'full' });
    resolve({ id: 'new1' });
    expect(await screen.findByTestId('quiz-route')).toBeTruthy();
  });

  test('start errors become clear messages; Resume opens the running quiz', async () => {
    const user = userEvent.setup();
    svc.start.mockRejectedValue(Object.assign(new Error('internal'), { status: 502, code: 'QUIZ_GENERATION_FAILED' }));
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Verify: React' }));
    expect((await screen.findByTestId('start-error')).textContent).toBe('React: We could not create your quiz right now. Please try again in a moment; this try was not counted.');
    cleanup();
    svc.listSkills.mockResolvedValue({ data: [row('React', { inProgressAttemptId: 'run1' })], limits: LIMITS });
    renderPage();
    await user.click(await screen.findByRole('button', { name: 'Resume: React' }));
    expect(await screen.findByTestId('quiz-route')).toBeTruthy();
    expect(svc.start).toHaveBeenCalledTimes(1); // only the failed one
  });
});

// ── the quiz ──────────────────────────────────────────────────────────────────
describe('quiz', () => {
  test('resume after a reload: saved answers, navigator state and the server-clock timer', async () => {
    useClock();
    // the server is 60 s ahead of this browser: 10 minutes left on the server clock = 09:00 here + skew
    svc.get.mockResolvedValue(attempt({ serverTime: new Date(NOW + 60000).toISOString(),
      expiresAt: new Date(NOW + 60000 + 10 * 60000).toISOString(), answers: [{ questionId: 'q1', choice: 1, text: '' }] }));
    renderQuiz();
    await settle();
    expect(screen.getByTestId('timer').textContent).toMatch(/10:00/);
    expect(screen.getByRole('radio', { name: 'B' }).checked).toBe(true);
    const nav = within(screen.getByTestId('navigator')).getAllByRole('button');
    expect(nav.map((b) => b.getAttribute('aria-label'))).toEqual(['Question 1, answered', 'Question 2, not answered', 'Question 3, not answered']);
    await advance(1000);
    expect(screen.getByTestId('timer').textContent).toMatch(/09:59/);
  });

  test('autosave: debounced after a change, immediately when moving to another question; focus moves to the question', async () => {
    useClock();
    svc.get.mockResolvedValue(attempt());
    renderQuiz();
    await settle();
    fireEvent.click(screen.getByRole('radio', { name: 'C' }));
    await advance(1000);
    expect(svc.saveAnswers).not.toHaveBeenCalled();
    await advance(600);
    expect(svc.saveAnswers).toHaveBeenCalledWith('att1', [{ questionId: 'q1', choice: 2 }]);
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    await settle();
    expect(document.activeElement).toBe(screen.getByTestId('question-stem'));
    expect(screen.getByTestId('question-stem').textContent).toBe('Question 2?');
    fireEvent.click(screen.getByRole('button', { name: 'Question 3, not answered' }));
    await settle();
    fireEvent.change(screen.getByLabelText('Your answer'), { target: { value: 'Some text' } });
    expect(screen.getByTestId('char-count').textContent).toBe('9 / 1000');
    fireEvent.click(screen.getByRole('button', { name: /Previous/ })); // navigation saves at once
    await settle();
    expect(svc.saveAnswers).toHaveBeenLastCalledWith('att1', [{ questionId: 'q3', text: 'Some text' }]);
    expect(screen.getByTestId('save-state').textContent).toBe('All answers saved');
  });

  test('leaving the page asks first while the quiz runs', async () => {
    useClock();
    svc.get.mockResolvedValue(attempt());
    renderQuiz();
    await settle();
    const event = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true);
  });

  test('submit asks for confirmation and lists the unanswered questions', async () => {
    useClock();
    svc.get.mockResolvedValue(attempt({ answers: [{ questionId: 'q1', choice: 0, text: '' }] }));
    svc.submit.mockResolvedValue(GRADED);
    renderQuiz();
    await settle();
    fireEvent.click(screen.getByRole('button', { name: 'Submit quiz' }));
    expect(screen.getByTestId('unanswered-list').textContent).toMatch(/2 questions are not answered: 2, 3/);
    fireEvent.click(screen.getByRole('button', { name: 'Go back' }));
    expect(screen.queryByTestId('submit-confirm')).toBeNull();
    expect(svc.submit).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Submit quiz' }));
    fireEvent.click(screen.getByRole('button', { name: 'Submit now' }));
    await settle();
    expect(svc.submit).toHaveBeenCalledWith('att1', [{ questionId: 'q1', choice: 0 }]);
    expect(screen.getByTestId('results')).toBeTruthy();
  });

  test('auto-submit when the time is up, without the confirmation', async () => {
    useClock();
    svc.get.mockResolvedValue(attempt({ expiresAt: new Date(NOW + 3000).toISOString() }));
    svc.submit.mockResolvedValue(GRADED);
    renderQuiz();
    await settle();
    fireEvent.click(screen.getByRole('radio', { name: 'A' }));
    await advance(3000);
    expect(svc.submit).toHaveBeenCalledTimes(1);
    expect(svc.submit.mock.calls[0][1]).toEqual([{ questionId: 'q1', choice: 0 }]);
    expect(screen.queryByTestId('submit-confirm')).toBeNull();
    expect(screen.getByTestId('results')).toBeTruthy();
  });
});

// ── grading and results ───────────────────────────────────────────────────────
describe('grading and results', () => {
  test('"Grading your answers…" polls every 5 s until graded', async () => {
    useClock();
    svc.get.mockResolvedValueOnce(attempt({ status: 'grading', message: 'We are still grading your written answers.' }))
      .mockResolvedValueOnce(attempt({ status: 'grading' }))
      .mockResolvedValueOnce(GRADED);
    renderQuiz();
    await settle();
    expect(screen.getByTestId('grading').textContent).toMatch(/Grading your answers…/);
    expect(screen.getByTestId('grading-message').textContent).toMatch(/still grading/);
    await advance(4900);
    expect(svc.get).toHaveBeenCalledTimes(1);
    await advance(100);
    expect(svc.get).toHaveBeenCalledTimes(2);
    await advance(5000);
    expect(svc.get).toHaveBeenCalledTimes(3);
    expect(screen.getByTestId('results')).toBeTruthy();
  });

  test('a long grading stops polling with a clear message and a "Check again" button', async () => {
    useClock();
    svc.get.mockResolvedValue(attempt({ status: 'grading' }));
    renderQuiz();
    await settle();
    for (let i = 0; i < 36; i += 1) await advance(5000); // each poll schedules the next one after rendering
    expect(svc.get).toHaveBeenCalledTimes(37); // the first load + 36 polls
    expect(screen.getByTestId('grading-stalled').textContent).toMatch(/taking longer than usual/);
    const calls = svc.get.mock.calls.length;
    await advance(20000);
    expect(svc.get.mock.calls.length).toBe(calls); // stopped
    fireEvent.click(screen.getByRole('button', { name: 'Check again' }));
    await advance(5000);
    expect(svc.get.mock.calls.length).toBe(calls + 1);
  });

  test('results: percent, level, verified, sub-topic bars, weak areas, review with answers, explanations and key points', async () => {
    svc.get.mockResolvedValue(GRADED);
    renderQuiz();
    expect((await screen.findByTestId('result-percent')).textContent).toBe('50 %');
    expect(screen.getByTestId('result-level').textContent).toBe('Developing');
    expect(screen.getByTestId('verified-text').textContent).toMatch(/Not verified yet: 70 %/);
    expect(screen.getAllByTestId('subtopic-row').map((r) => r.textContent)).toEqual(['Hooks (weak)50 %', 'State (weak)50 %']);
    const items = screen.getAllByTestId('review-item');
    expect(items[0].textContent).toMatch(/Your answer: C.*Correct answer: C.*Why: Because C\./);
    expect(items[1].textContent).toMatch(/Your answer: B.*Correct answer: A/);
    expect(items[2].textContent).toMatch(/Your answer: My idea\..*Key points \(1 of 2 covered\)/);
    expect(within(items[2]).getByTestId('key-points').textContent).toMatch(/First idea \(covered\)Second idea/);
    expect(items[2].textContent).toMatch(/Feedback: Mention the second idea\./);
    expect(screen.queryByTestId('practice-note')).toBeNull();
  });

  test('"Practice weak areas" starts a practice quiz from this attempt; practice results do not change the level', async () => {
    const user = userEvent.setup();
    svc.get.mockResolvedValueOnce(GRADED).mockResolvedValueOnce(attempt({ id: 'prac1', mode: 'practice' }));
    svc.start.mockResolvedValue({ id: 'prac1' });
    renderQuiz();
    await user.click(await screen.findByRole('button', { name: 'Practice weak areas' }));
    expect(svc.start).toHaveBeenCalledWith({ skill: 'React', mode: 'practice', fromAttemptId: 'att1' });
    expect(await screen.findByText('React practice quiz')).toBeTruthy();
    cleanup();
    svc.get.mockResolvedValue({ ...GRADED, mode: 'practice', result: { ...GRADED.result, level: undefined } });
    renderQuiz();
    expect((await screen.findByTestId('practice-note')).textContent).toMatch(/don't change your level/);
    expect(screen.queryByTestId('result-level')).toBeNull();
    expect(screen.queryByTestId('weak-areas')).toBeNull();
  });
});
