import React from 'react';
import { afterEach, beforeAll, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// Module 9: Career Readiness page with a mocked readinessService.

vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, ResponsiveContainer: ({ children }) => React.cloneElement(children, { width: 640, height: 320 }) };
});
vi.mock('../../components/Navbar.jsx', () => ({ default: () => <nav data-testid="navbar" /> }));
vi.mock('../../services/readinessService.js', () => ({ readinessService: { getReadiness: vi.fn() } }));
vi.mock('../../services/profileService.js', () => ({ profileService: { addSkill: vi.fn() } }));

const { readinessService } = await import('../../services/readinessService.js');
const { default: CareerReadinessPage } = await import('./CareerReadinessPage.jsx');
const { profileService } = await import('../../services/profileService.js');

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});

const WEB = 'curated:web-developer';
const DATA = 'curated:data-analyst';
const ROLES = [
  { professionId: WEB, title: 'Web Developer', readiness: 58, level: 'Developing' },
  { professionId: DATA, title: 'Data Analyst', readiness: 53, level: 'Developing' },
];
const measured = (score, details = {}) => ({ score, status: 'measured', details });
const webComponents = {
  proof: measured(64, { source: 'role_assessment', assessedAt: '2026-12-03T10:00:00Z' }),
  match: measured(72, { rank: 1 }),
  interview: measured(56, { count: 4 }),
  learning: measured(25, { completed: 1, total: 4 }),
};
const dataComponents = {
  proof: measured(50, { source: 'verified_skills', verified: 1, required: 2 }),
  match: measured(92),
  interview: { score: 0, status: 'not_started', details: { count: 0 } },
  learning: { score: 100, status: 'not_needed', details: { pathId: null } },
};
const rec = (type, title, path) => ({ type, title, reason: `Why ${title}`, action: { label: `Go ${title}`, path } });
const payload = (roleId = WEB, overrides = {}) => {
  const web = roleId === WEB;
  const role = ROLES.find((r) => r.professionId === roleId);
  return {
    roles: ROLES, closest: WEB, selectedRoleId: roleId, selected: { ...role, components: web ? webComponents : dataComponents },
    components: web ? webComponents : dataComponents,
    strengths: web ? [{ skill: 'JavaScript', source: 'verified', level: 'Advanced' }, { skill: 'SQL', source: 'held' }] : [{ skill: 'Python', source: 'verified', level: 'Intermediate' }],
    gaps: web ? [{ skill: 'Docker', source: 'missing' }, { skill: 'CSS', source: 'role_assessment', label: 'partial' }] : [{ skill: 'Statistics', source: 'missing' }],
    recommendations: web
      ? [rec('learn_skill', 'Learn Docker', '/learning-paths/p1'), rec('interview_focus', 'Practise an interview — focus on problem solving', '/interview')]
      : [rec('role_assessment', 'Take the role assessment', `/skill-verification?tab=roles&role=${encodeURIComponent(DATA)}`)],
    topMatches: [{ professionId: WEB, title: 'Web Developer', score: 72, selected: true }, { professionId: 'curated:qa', title: 'QA Engineer', score: 50, selected: false }],
    learningPaths: [{ id: 'p1', professionId: WEB, title: 'Web Developer', progress: { total: 4, completed: 1, inProgress: 0, percent: 25 }, pending: ['Docker', 'Testing'] }],
    interviews: { completed: 5, latest: { roleId: WEB, technical: 60, communication: 60, problemSolving: 35, confidence: null, total: 52 },
      history: [{ completedAt: '2026-12-02T10:00:00Z', roleId: WEB, roleTitle: 'Web Developer', technical: 50, communication: 55, problemSolving: 40, confidence: null, total: 48 },
        { completedAt: '2026-12-03T10:00:00Z', roleId: WEB, roleTitle: 'Web Developer', technical: 60, communication: 60, problemSolving: 35, confidence: null, total: 52 }],
      role: web ? { roleId: WEB, completed: 4, avgLast3Total: 56 } : null },
    sections: { matches: 'ok', interviews: 'ok' },
    ...overrides,
  };
};

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}{loc.search}</div>;
}
const renderPage = () => render(
  <MemoryRouter initialEntries={['/career-readiness']}>
    <Routes>
      <Route path="/career-readiness" element={<CareerReadinessPage />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>,
);

beforeEach(() => {
  vi.clearAllMocks();
  readinessService.getReadiness.mockImplementation(async (roleId) => payload(roleId || WEB));
});
afterEach(() => cleanup());

describe('Career Readiness — page', () => {
  test('loads the server-selected career with its score, level, parts and formula', async () => {
    renderPage();
    expect(screen.getByTestId('state-loading')).toBeTruthy();
    expect(await screen.findByTestId('readiness-percent')).toHaveProperty('textContent', '58%');
    expect(readinessService.getReadiness).toHaveBeenCalledWith(undefined);
    expect(screen.getByTestId('readiness-level').textContent).toBe('Developing');
    const chips = screen.getAllByTestId('career-chip');
    expect(chips.map((c) => c.getAttribute('aria-pressed'))).toEqual(['true', 'false']);
    expect(chips[0].textContent).toContain('58%');
    expect(within(screen.getByTestId('component-proof')).getByText(/from role assessment, 3 Dec/)).toBeTruthy();
    expect(within(screen.getByTestId('component-interview')).getByText('avg of last 3 interviews (4 completed)')).toBeTruthy();
    expect(within(screen.getByTestId('component-learning')).getByText('1 of 4 modules')).toBeTruthy();
    expect(screen.getByTestId('formula').textContent)
      .toBe('How readiness is calculated: 40% skill proof + 20% skill match + 25% interview + 15% learning');
    expect(within(screen.getByTestId('strengths')).getByText('Verified · Advanced')).toBeTruthy();
    expect(within(screen.getByTestId('gaps')).getByText('Docker')).toBeTruthy();
    expect(screen.getAllByTestId('top-match')[0].textContent).toContain('Selected');
    expect(screen.getByTestId('learning-path').textContent).toContain('1 of 4 done');
    expect(screen.getByTestId('learning-path').textContent).toContain('Next: Docker, Testing');
    expect(screen.getByTestId('interview-role-average').textContent).toContain('56%');
    expect(screen.getByTestId('interview-chart')).toBeTruthy();
  });

  test('switching careers re-fetches with ?roleId= and shows that career\'s statuses and actions', async () => {
    renderPage();
    await screen.findByTestId('readiness-percent');
    fireEvent.click(screen.getAllByTestId('career-chip')[1]);
    await waitFor(() => expect(screen.getByTestId('readiness-percent').textContent).toBe('53%'));
    expect(readinessService.getReadiness).toHaveBeenLastCalledWith(DATA);
    expect(screen.getAllByTestId('career-chip').map((c) => c.getAttribute('aria-pressed'))).toEqual(['false', 'true']);
    expect(screen.getByTestId('component-learning-status').textContent).toBe('Not needed — no skill gaps');
    expect(screen.getByTestId('component-interview-status').textContent).toBe('Not started');
    const action = screen.getByTestId('component-interview-action');
    expect(action.textContent).toBe('Practise an interview');
    expect(action.getAttribute('href')).toBe('/interview');
    expect(screen.queryByTestId('component-learning-action')).toBeNull();
    expect(within(screen.getByTestId('component-proof')).getByText('1 of 2 required skills verified by a quiz')).toBeTruthy();
  });

  test('a not-started proof offers the role assessment for that career', async () => {
    readinessService.getReadiness.mockResolvedValue(payload(WEB, {
      components: { ...webComponents, proof: { score: 0, status: 'not_started', details: { source: null, verified: 0, required: 3 } } } }));
    renderPage();
    const action = await screen.findByTestId('component-proof-action');
    expect(action.getAttribute('href')).toBe(`/skill-verification?tab=roles&role=${encodeURIComponent(WEB)}`);
  });

  test('no selected careers → empty state with a link to Career Matches', async () => {
    readinessService.getReadiness.mockResolvedValue({ ...payload(), roles: [], closest: null, selectedRoleId: null, selected: null,
      components: null, recommendations: [{ type: 'select_career' }] });
    renderPage();
    const box = await screen.findByTestId('state-no-careers');
    expect(box.textContent).toContain('Select a career in Career Matches to see how ready you are');
    expect(within(box).getByRole('link', { name: /Open career matches/ }).getAttribute('href')).toBe('/career-matches');
    expect(screen.queryByTestId('score-widget')).toBeNull();
  });

  test('readiness null → "Can\'t calculate right now" with the reason; match unavailable', async () => {
    const components = { ...webComponents, match: { score: null, status: 'unavailable', details: { note: 'Career matching is temporarily unavailable.' } } };
    readinessService.getReadiness.mockResolvedValue(payload(WEB, {
      roles: ROLES.map((r) => ({ ...r, readiness: null, level: null })), closest: null,
      selected: { ...ROLES[0], readiness: null, level: null }, components,
      topMatches: [], sections: { matches: 'unavailable', interviews: 'ok' } }));
    renderPage();
    const box = await screen.findByTestId('readiness-null');
    expect(box.textContent).toContain("Can't calculate right now");
    expect(box.textContent).toContain('Career matching is temporarily unavailable.');
    expect(screen.getByTestId('readiness-percent').textContent).toBe('—');
    expect(screen.getByTestId('component-match-status').textContent).toBe('Unavailable');
    // Widget-level errors: only the widgets that need career matches.
    expect(screen.getByTestId('matches-error')).toBeTruthy();
    expect(screen.getByTestId('strengths-error')).toBeTruthy();
    expect(screen.queryByTestId('interviews-error')).toBeNull();
    expect(screen.getByTestId('learning-path')).toBeTruthy();
  });

  test('InterviewService unavailable → error inside the interview widget only', async () => {
    readinessService.getReadiness.mockResolvedValue(payload(WEB, { interviews: null, sections: { matches: 'ok', interviews: 'unavailable' },
      components: { ...webComponents, interview: { score: 0, status: 'unavailable', details: { note: 'Mock interview results are temporarily unavailable; counted as 0 for now.' } } } }));
    renderPage();
    expect(await screen.findByTestId('interviews-error')).toBeTruthy();
    expect(screen.queryByTestId('matches-error')).toBeNull();
    expect(screen.getAllByTestId('top-match')).toHaveLength(2);
    expect(within(screen.getByTestId('component-interview')).getByText(/counted as 0 for now/)).toBeTruthy();
  });

  test('no interviews yet → empty state with "Practise an interview"', async () => {
    readinessService.getReadiness.mockResolvedValue(payload(WEB, { interviews: { completed: 0, latest: null, history: [], role: null } }));
    renderPage();
    const empty = await screen.findByTestId('interviews-empty');
    expect(within(empty).getByRole('link', { name: 'Practise an interview' }).getAttribute('href')).toBe('/interview');
  });

  test('a recommendation button navigates to its action path', async () => {
    renderPage();
    const cards = await screen.findAllByTestId('recommendation');
    expect(cards.map((c) => within(c).getByText(/^Learn|^Practise/).textContent))
      .toEqual(['Learn Docker', 'Practise an interview — focus on problem solving']);
    fireEvent.click(within(cards[0]).getByRole('button', { name: /Go Learn Docker/ }));
    expect(screen.getByTestId('where').textContent).toBe('/learning-paths/p1');
  });

  test('a failed load shows Try again, which loads again', async () => {
    readinessService.getReadiness.mockRejectedValueOnce(Object.assign(new Error('Could not load your career readiness'), { status: 500 }));
    renderPage();
    const box = await screen.findByTestId('state-error');
    fireEvent.click(within(box).getByRole('button', { name: /Try again/ }));
    expect(await screen.findByTestId('readiness-percent')).toBeTruthy();
    expect(readinessService.getReadiness).toHaveBeenCalledTimes(2);
  });

  test('re-fetches the shown career on window focus and when the tab becomes visible (FR11.7)', async () => {
    renderPage();
    await screen.findByTestId('readiness-percent');
    fireEvent.click(screen.getAllByTestId('career-chip')[1]);
    await waitFor(() => expect(screen.getByTestId('readiness-percent').textContent).toBe('53%'));
    readinessService.getReadiness.mockImplementation(async (roleId) => payload(roleId, {
      roles: ROLES.map((r) => (r.professionId === DATA ? { ...r, readiness: 61, level: 'Almost ready' } : r)),
      selected: { ...ROLES[1], readiness: 61, level: 'Almost ready' } }));
    await act(async () => { window.dispatchEvent(new Event('focus')); });
    await waitFor(() => expect(screen.getByTestId('readiness-percent').textContent).toBe('61%'));
    expect(readinessService.getReadiness).toHaveBeenLastCalledWith(DATA); // the career being shown, not the default
    const calls = readinessService.getReadiness.mock.calls.length;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(readinessService.getReadiness.mock.calls.length).toBe(calls + 1));
    expect(screen.queryByTestId('state-loading')).toBeNull(); // background refresh: no loading screen
  });

  test('a gap for a removed skill shows its note; "Add to my skills" adds it on click and refreshes', async () => {
    const gap = { skill: 'Docker', source: 'missing', note: 'not in your profile, but you scored Strong (3/3) in the Web Developer assessment',
      action: { label: 'Add to my skills', skill: 'Docker' } };
    readinessService.getReadiness.mockResolvedValue(payload(WEB, { gaps: [gap] }));
    profileService.addSkill.mockResolvedValue({ added: true, skill: 'Docker' });
    renderPage();
    const item = await screen.findByTestId('gap');
    expect(within(item).getByTestId('gap-note').textContent).toBe(gap.note);
    expect(profileService.addSkill).not.toHaveBeenCalled();
    const calls = readinessService.getReadiness.mock.calls.length;
    fireEvent.click(within(item).getByRole('button', { name: 'Add Docker to my skills' }));
    await waitFor(() => expect(readinessService.getReadiness.mock.calls.length).toBe(calls + 1));
    expect(profileService.addSkill).toHaveBeenCalledWith('Docker');
  });

  test('proof detail shows the "before your latest profile change" note (score unchanged)', async () => {
    readinessService.getReadiness.mockResolvedValue(payload(WEB, { components: { ...webComponents,
      proof: measured(64, { source: 'role_assessment', assessedAt: '2026-12-03T10:00:00Z', note: 'assessment taken 3 Dec, before your latest profile change' }) } }));
    renderPage();
    const proof = await screen.findByTestId('component-proof');
    expect(proof.textContent).toContain('from role assessment — assessment taken 3 Dec, before your latest profile change');
    expect(proof.textContent).toContain('64%');
  });

  test('a held skill weak in the role assessment is a "Needs practice" gap with Verify (not Learn)', async () => {
    readinessService.getReadiness.mockResolvedValue(payload(WEB, { gaps: [{ skill: 'SQL', source: 'practice',
      label: 'Needs practice (2/3 in Web Developer assessment)', action: { label: 'Verify', skill: 'SQL', path: '/skill-verification?skill=SQL' } }] }));
    renderPage();
    const gap = await screen.findByTestId('gap');
    expect(gap.textContent).toContain('Needs practice');
    expect(within(gap).getByTestId('gap-label').textContent).toBe('Needs practice (2/3 in Web Developer assessment)');
    expect(within(gap).getByTestId('gap-verify').getAttribute('href')).toBe('/skill-verification?skill=SQL');
    expect(gap.textContent).not.toMatch(/Learn/);
  });

  test('the weights shown come from the server (one source with the score; audit L2)', async () => {
    readinessService.getReadiness.mockResolvedValue(payload(WEB, { weights: { proof: 50, match: 10, interview: 25, learning: 15 } }));
    renderPage();
    expect((await screen.findByTestId('formula')).textContent)
      .toBe('How readiness is calculated: 50% skill proof + 10% skill match + 25% interview + 15% learning');
    expect(screen.getByTestId('component-proof').textContent).toContain('(50%)');
  });
});

