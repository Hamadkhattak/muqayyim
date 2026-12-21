import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Module 6 Part 5: the learning-path pages and the setup dialog. Part 6: feedback, more, regenerate.
vi.mock('../../services/learningPathService.js', () => ({
  learningPathService: { list: vi.fn(), get: vi.fn(), create: vi.fn(), setStatus: vi.fn(), remove: vi.fn(),
    freshness: vi.fn(), regenerate: vi.fn(), vote: vi.fn(), more: vi.fn(), enrich: vi.fn() },
}));
vi.mock('../../services/aiService.js', () => ({ aiService: { giveConsent: vi.fn() } }));
vi.mock('../../components/Navbar.jsx', () => ({ default: () => <nav data-testid="navbar" /> }));

const { learningPathService } = await import('../../services/learningPathService.js');
const { aiService } = await import('../../services/aiService.js');
const { default: LearningPathsPage } = await import('../LearningPathsPage.jsx');
const { default: LearningPathPage } = await import('./LearningPathPage.jsx');
const { default: GeneratePathDialog } = await import('./GeneratePathDialog.jsx');

const rec = (title, free = true) => ({ platform: 'YouTube', title, instructor: 'Net Ninja', description: 'Course.', free,
  searchUrl: `https://www.youtube.com/results?search_query=${encodeURIComponent(title)}`, searchLabel: 'Find on YouTube',
  label: free ? 'AI recommendation' : 'AI recommendation, check before buying' });
const PATH = {
  id: 'p1', title: 'Frontend Developer', source: 'curated', preferences: { cost: 'include_paid', hoursPerWeek: 6 },
  enrichment: { status: 'enriched' }, more: { count: 2, skills: ['Git', 'Figma'] },
  progress: { total: 2, completed: 0, inProgress: 0, percent: 0 },
  modules: [
    { key: 'javascript', skill: 'JavaScript', order: 1, tier: 'essential', quickWin: false, status: 'not_started', why: 'The language of the web.',
      subtopics: ['Syntax', 'DOM', 'Async'], project: 'A to-do app.', hours: { min: 8, max: 12 }, recommendations: [rec('JS Course'), rec('JS Bootcamp', false)] },
    { key: 'react', skill: 'React', order: 2, tier: 'essential', quickWin: true, hint: { skill: 'Vue.js' }, status: 'not_started',
      why: 'Builds UIs.', subtopics: ['JSX', 'State', 'Hooks'], project: 'A dashboard.', hours: { min: 4, max: 8 }, recommendations: [rec('React Course')] },
  ],
};

beforeEach(() => {
  vi.clearAllMocks();
  learningPathService.freshness.mockResolvedValue({ available: true, stale: false, profileChanged: false, dataChanged: false });
});
afterEach(cleanup);

const renderAt = (path, element, route) => render(
  <MemoryRouter initialEntries={[path]}><Routes><Route path={route} element={element} />
    <Route path="/learning-paths/:id" element={<div data-testid="opened-path" />} /></Routes></MemoryRouter>,
);

describe('LearningPathsPage', () => {
  test('lists paths with progress and has an empty state', async () => {
    learningPathService.list.mockResolvedValueOnce([{ id: 'p1', title: 'Frontend Developer', source: 'curated',
      progress: { total: 4, completed: 1, percent: 25 } }]);
    renderAt('/learning-paths', <LearningPathsPage />, '/learning-paths');
    const row = await screen.findByTestId('path-row');
    expect(row.textContent).toContain('Frontend Developer');
    expect(row.textContent).toContain('1 of 4 modules completed (25%)');
    expect(row.textContent).toContain('Curated');
    expect(screen.getByText('Back to dashboard')).toBeTruthy();
    cleanup();
    learningPathService.list.mockResolvedValueOnce([]);
    renderAt('/learning-paths', <LearningPathsPage />, '/learning-paths');
    expect(await screen.findByTestId('no-paths')).toBeTruthy();
  });
});

describe('LearningPathPage', () => {
  test('a module met by another option shows "Already covered by …" instead of a status to work on (audit M2)', async () => {
    const covered = { ...PATH, modules: PATH.modules.map((m) => (m.key === 'react'
      ? { ...m, requirement: 'React / Angular / Vue.js', coveredBy: 'Vue.js' } : m)) };
    learningPathService.get.mockResolvedValue(covered);
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    const rows = await screen.findAllByTestId('module-row');
    expect(within(rows[1]).getByTestId('module-status').textContent).toBe('Already covered by Vue.js');
    expect(within(rows[0]).getByTestId('module-status').textContent).toBe('Not started');
    await userEvent.click(rows[1]);
    expect((await screen.findByTestId('module-covered')).textContent)
      .toContain('Already covered by Vue.js: this requirement accepts any one of its options (React / Angular / Vue.js)');
  });

  test('modules in order with status, the timeline, details with labelled AI recommendations and search links', async () => {
    learningPathService.get.mockResolvedValue(PATH);
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    const rows = await screen.findAllByTestId('module-row');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('1. JavaScript'), expect.stringContaining('2. React')]);
    expect(rows[1].textContent).toContain('quick win');
    expect(screen.getByTestId('path-progress').textContent).toContain('0 of 2 modules completed (0%) · about 3 weeks at 6 h per week');
    expect(screen.getByTestId('timeline').textContent).toContain('Week 1: JavaScript (6 h)');
    expect(screen.getByTestId('more-skills').textContent).toBe('2 more skills — create the next path after this one');
    const details = screen.getByTestId('module-details');
    expect(details.textContent).toContain('8–12 h (estimated)');
    const recs = within(details).getAllByTestId('recommendation');
    expect(within(recs[0]).getByTestId('rec-label').textContent).toContain('AI recommendation · free');
    expect(within(recs[1]).getByTestId('rec-label').textContent).toContain('AI recommendation, check before buying · paid');
    const link = within(recs[0]).getByRole('link', { name: /Find on YouTube/ });
    expect(link.getAttribute('href')).toBe('https://www.youtube.com/results?search_query=JS%20Course');
    expect(link.getAttribute('rel')).toContain('noopener');
  });

  test('marking a module completed updates it and says the skill is now in the profile (not verified)', async () => {
    const user = userEvent.setup();
    learningPathService.get.mockResolvedValue(PATH);
    const done = { ...PATH, progress: { total: 2, completed: 1, percent: 50 },
      modules: [{ ...PATH.modules[0], status: 'completed' }, PATH.modules[1]] };
    learningPathService.setStatus.mockResolvedValue(done);
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    await user.click(await screen.findByRole('button', { name: /Mark completed/ }));
    expect(learningPathService.setStatus).toHaveBeenCalledWith('p1', 'javascript', 'completed');
    await waitFor(() => expect(screen.getAllByTestId('module-status')[0].textContent).toBe('Completed'));
    expect(screen.getByTestId('module-details').textContent).toContain('completed in your learning path (not verified)');
    expect(screen.getByTestId('path-progress').textContent).toContain('1 of 2 modules completed (50%)');
  });

  test('a path without AI details says what failed and still shows its modules', async () => {
    learningPathService.get.mockResolvedValue({ ...PATH, enrichment: { status: 'failed', code: 'LLM_INVALID_OUTPUT' },
      modules: PATH.modules.map(({ why, subtopics, project, hours, recommendations, ...m }) => ({ ...m, aiStatus: 'failed' })) });
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    expect((await screen.findByTestId('ai-status')).textContent).toBe('AI details for 2 modules failed.Retry');
    expect(screen.getAllByTestId('module-row')).toHaveLength(2);
    expect(screen.queryByTestId('timeline')).toBeNull();
    expect(screen.getByTestId('module-hours').textContent).toBe('Estimated hours not available (AI details missing)');
  });

  test('partial AI details: filled modules show their estimate; "Retry AI details" retries just the failed module', async () => {
    const user = userEvent.setup();
    const { why, subtopics, project, hours, recommendations, ...bare } = PATH.modules[1];
    const partial = { ...PATH, enrichment: { status: 'partial', code: 'LLM_INVALID_OUTPUT' },
      modules: [{ ...PATH.modules[0], aiStatus: 'enriched' }, { ...bare, aiStatus: 'failed' }] };
    learningPathService.get.mockResolvedValue(partial);
    learningPathService.enrich.mockResolvedValue({ ...PATH, modules: PATH.modules.map((m) => ({ ...m, aiStatus: 'enriched' })) });
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    expect((await screen.findByTestId('ai-status')).textContent).toContain('AI details for 1 module failed.');
    expect(screen.getByTestId('module-hours').textContent).toBe('8–12 h (estimated)');
    await user.click(screen.getAllByTestId('module-row')[1]);
    await user.click(within(screen.getByTestId('module-ai-failed')).getByRole('button', { name: 'Retry AI details' }));
    expect(learningPathService.enrich).toHaveBeenCalledWith('p1', ['react']);
    await waitFor(() => expect(screen.queryByTestId('ai-status')).toBeNull());
    expect(screen.getByTestId('module-hours').textContent).toBe('4–8 h (estimated)');
  });

  test('while the automatic retry runs the page says so and reloads until the details arrive', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      const { why, subtopics, project, hours, recommendations, ...bare } = PATH.modules[1];
      learningPathService.get
        .mockResolvedValueOnce({ ...PATH, enrichment: { status: 'partial' }, modules: [{ ...PATH.modules[0], aiStatus: 'enriched' }, { ...bare, aiStatus: 'pending' }] })
        .mockResolvedValue({ ...PATH, modules: PATH.modules.map((m) => ({ ...m, aiStatus: 'enriched' })) });
      renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
      expect((await screen.findByTestId('ai-status')).textContent).toBe('Getting AI details for 1 module…');
      await vi.advanceTimersByTimeAsync(4100);
      await waitFor(() => expect(screen.queryByTestId('ai-status')).toBeNull());
      expect(learningPathService.get).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('LearningPathPage — Part 6', () => {
  test('thumbs up / down on a resource: pressed state from the saved feedback; clicking again takes it back', async () => {
    const user = userEvent.setup();
    learningPathService.get.mockResolvedValue({ ...PATH, feedback: [{ moduleKey: 'javascript', title: 'JS Course', vote: 'up' }] });
    learningPathService.vote.mockResolvedValueOnce({ ...PATH, feedback: [] })
      .mockResolvedValueOnce({ ...PATH, feedback: [{ moduleKey: 'javascript', title: 'JS Bootcamp', vote: 'down' }] });
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    const up = await screen.findByRole('button', { name: 'Helpful: JS Course' });
    expect(up.getAttribute('aria-pressed')).toBe('true');
    await user.click(up);
    expect(learningPathService.vote).toHaveBeenLastCalledWith('p1', 'javascript', 'JS Course', null);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Helpful: JS Course' }).getAttribute('aria-pressed')).toBe('false'));
    await user.click(screen.getByRole('button', { name: 'Not helpful: JS Bootcamp' }));
    expect(learningPathService.vote).toHaveBeenLastCalledWith('p1', 'javascript', 'JS Bootcamp', 'down');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Not helpful: JS Bootcamp' }).getAttribute('aria-pressed')).toBe('true'));
  });

  test('"Suggest another resource" asks for consent when needed, then adds the new resource', async () => {
    const user = userEvent.setup();
    learningPathService.get.mockResolvedValue(PATH);
    const withMore = { ...PATH, modules: [{ ...PATH.modules[0], recommendations: [...PATH.modules[0].recommendations, rec('JS Deep Dive')] }, PATH.modules[1]] };
    learningPathService.more
      .mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'AI_CONSENT_REQUIRED', data: { text: 'Notice…', currentVersion: '2026-12-03' } }))
      .mockResolvedValueOnce(withMore);
    aiService.giveConsent.mockResolvedValue({ granted: true });
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    await user.click(await screen.findByRole('button', { name: /Suggest another resource/ }));
    await user.click(await screen.findByRole('button', { name: /Agree/ }));
    await waitFor(() => expect(within(screen.getByTestId('module-details')).getAllByTestId('recommendation')).toHaveLength(3));
    expect(aiService.giveConsent).toHaveBeenCalledWith('2026-12-03');
    expect(learningPathService.more).toHaveBeenCalledTimes(2);
    learningPathService.more.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'SUGGESTION_UNAVAILABLE' }));
    await user.click(screen.getByRole('button', { name: /Suggest another resource/ }));
    expect((await screen.findByRole('alert')).textContent).toContain('No new suggestion right now');
  });

  test('the regenerate banner shows when the path is stale and goes away after regenerating', async () => {
    const user = userEvent.setup();
    learningPathService.get.mockResolvedValue(PATH);
    learningPathService.freshness.mockResolvedValue({ available: true, stale: true, profileChanged: true, dataChanged: false });
    learningPathService.regenerate.mockResolvedValue({ ...PATH, title: 'Frontend Developer' });
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    const banner = await screen.findByTestId('regenerate-banner');
    expect(banner.textContent).toContain('Your skills have changed since this path was made.');
    await user.click(within(banner).getByRole('button', { name: /Regenerate/ }));
    expect(learningPathService.regenerate).toHaveBeenCalledWith('p1');
    await waitFor(() => expect(screen.queryByTestId('regenerate-banner')).toBeNull());
  });

  test('no banner when the path is current or the check is unavailable', async () => {
    learningPathService.get.mockResolvedValue(PATH);
    learningPathService.freshness.mockRejectedValue(new Error('down'));
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    await screen.findAllByTestId('module-row');
    expect(screen.queryByTestId('regenerate-banner')).toBeNull();
  });
});

describe('GeneratePathDialog', () => {
  const member = { required: [
    { key: 'react', name: 'React / Angular', status: 'missing', group: { phrase: 'React / Angular', alternatives: ['React', 'Angular'] } },
    { key: 'git', name: 'Git', status: 'matched' },
  ] };

  test('chooses the alternative and preferences, and asks for consent first when needed', async () => {
    const user = userEvent.setup();
    learningPathService.create
      .mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'AI_CONSENT_REQUIRED',
        data: { text: "One agreement covers all of Muqayyim's AI features. … skills and learning preferences (CV writing help and learning paths) …", currentVersion: '2026-12-03' } }))
      .mockResolvedValueOnce({ id: 'new1' });
    aiService.giveConsent.mockResolvedValue({ granted: true });
    renderAt('/careers', <GeneratePathDialog professionId="curated:frontend-developer" title="Frontend Developer" member={member} onClose={vi.fn()} />, '/careers');
    await user.selectOptions(screen.getByLabelText('React / Angular'), 'angular');
    expect(screen.queryByLabelText('Language')).toBeNull(); // English only
    await user.selectOptions(screen.getByLabelText('Resources'), 'include_paid');
    await user.click(screen.getByRole('button', { name: 'Create learning path' }));
    expect(await screen.findByTestId('ai-consent-text')).toBeTruthy();
    expect(screen.getByTestId('ai-consent-text').textContent).toContain('learning preferences (CV writing help and learning paths)');
    await user.click(screen.getByRole('button', { name: /Agree/ }));
    await waitFor(() => expect(screen.getByTestId('opened-path')).toBeTruthy());
    expect(aiService.giveConsent).toHaveBeenCalledWith('2026-12-03');
    expect(learningPathService.create).toHaveBeenLastCalledWith({ professionId: 'curated:frontend-developer', choices: { react: 'angular' },
      preferences: { cost: 'include_paid', hoursPerWeek: 5 } });
  });

  test('shows the reason when a path cannot be created', async () => {
    const user = userEvent.setup();
    learningPathService.create.mockRejectedValueOnce(Object.assign(new Error('x'), { code: 'PATH_LIMIT' }));
    renderAt('/careers', <GeneratePathDialog professionId="onet:15-1252.00" title="Software Developers" member={{ required: [] }} onClose={vi.fn()} />, '/careers');
    await user.click(screen.getByRole('button', { name: 'Create learning path' }));
    expect((await screen.findByRole('alert')).textContent).toContain('You have 5 learning paths');
  });
});
