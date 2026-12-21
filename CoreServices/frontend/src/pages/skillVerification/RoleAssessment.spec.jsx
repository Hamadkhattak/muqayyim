import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router-dom';

// Module 7 Part 5b: Role Assessment tab, role quizzes and results, verified-skill badges (career match details,
// profile), the learning-path "Verify this skill" link and the ?skill / ?tab=roles&role highlights. Services mocked;
// the timer test uses fake timers.
vi.mock('../../services/skillVerificationService.js', () => ({
  skillVerificationService: { listSkills: vi.fn(), listRoles: vi.fn(), start: vi.fn(), get: vi.fn(), saveAnswers: vi.fn(), submit: vi.fn() },
}));
vi.mock('../../services/aiService.js', () => ({ aiService: { getConsent: vi.fn(), giveConsent: vi.fn(), withdrawConsent: vi.fn() } }));
vi.mock('../../services/learningPathService.js', () => ({
  learningPathService: { list: vi.fn(), get: vi.fn(), create: vi.fn(), freshness: vi.fn(), setStatus: vi.fn(), remove: vi.fn(),
    regenerate: vi.fn(), vote: vi.fn(), more: vi.fn(), enrich: vi.fn() },
}));
vi.mock('../../services/careerMatchService.js', () => ({ careerMatchService: { getMatches: vi.fn(), getMatch: vi.fn(),
  getTargets: vi.fn(), selectTarget: vi.fn(), removeTarget: vi.fn() } }));
vi.mock('../../services/profileService.js', () => ({ profileService: { getProfile: vi.fn() } }));
vi.mock('../../components/Navbar.jsx', () => ({ default: () => <nav data-testid="navbar" /> }));

const { skillVerificationService: svc } = await import('../../services/skillVerificationService.js');
const { aiService } = await import('../../services/aiService.js');
const { learningPathService } = await import('../../services/learningPathService.js');
const { careerMatchService } = await import('../../services/careerMatchService.js');
const { profileService } = await import('../../services/profileService.js');
const { default: SkillVerificationPage } = await import('./SkillVerificationPage.jsx');
const { default: QuizPage } = await import('./QuizPage.jsx');
const { default: CareerDetails } = await import('../careers/CareerDetails.jsx');
const { default: Step6Review } = await import('../../components/profile/steps/Step6Review.jsx');
const { default: LearningPathPage } = await import('../learning/LearningPathPage.jsx');
const { verifiedMap } = await import('../../components/VerifiedBadge.jsx');

const LIMITS = { role: 2, minutes: 40, maxSkills: 10, timezone: 'Asia/Karachi' };
const role = (title, extra = {}) => ({ professionId: `curated:${title.toLowerCase().replace(/ /g, '-')}`, title, category: 'Web',
  matchScore: 62.4, rank: 1, attemptsLeft: 2, inProgressAttemptId: null, latest: null, ...extra });
const NOW = Date.parse('2026-12-03T10:00:00Z');
const roleAttempt = (extra = {}) => ({
  id: 'r1', mode: 'role', skill: 'Frontend Developer', roleTitle: 'Frontend Developer', professionId: 'curated:frontend-developer',
  status: 'in_progress', startedAt: new Date(NOW).toISOString(), expiresAt: new Date(NOW + 40 * 60000).toISOString(),
  serverTime: new Date(NOW).toISOString(), answers: [],
  skills: [{ skill: 'React', held: true }, { skill: 'Vue', held: false }],
  questions: [
    { id: 'q1', slot: 1, skill: 'React', type: 'mcq', difficulty: 'easy', weight: 1, subtopic: 'general', stem: 'React question?', options: ['A', 'B', 'C', 'D'] },
    { id: 'q2', slot: 2, skill: 'Vue', type: 'mcq', difficulty: 'hard', weight: 3, subtopic: 'Reactivity', stem: 'Vue question?', options: ['A', 'B', 'C', 'D'] },
  ],
  ...extra,
});
const GRADED_ROLE = roleAttempt({
  status: 'graded',
  questions: roleAttempt().questions.map((q, i) => ({ ...q, correctIndex: 0, explanation: `Because ${i}.`,
    result: { earned: i ? 0 : 1, max: q.weight, correct: !i } })),
  answers: [{ questionId: 'q1', choice: 0, text: '' }, { questionId: 'q2', choice: 1, text: '' }],
  result: { earned: 7, total: 12, percent: 58.3, readiness: 58.3, bySkill: [
    { skill: 'React', held: true, earned: 6, total: 6, percent: 100, label: 'strong', questions: 3 },
    { skill: 'Angular', held: true, earned: 1, total: 4, percent: 25, label: 'gap', questions: 2, partialCoverage: true },
    { skill: 'Vue', held: false, earned: 0, total: 2, percent: 0, label: 'gap', questions: 1, partialCoverage: true },
    { skill: 'SQL', held: true, earned: 0, total: 0, percent: null, label: 'not_assessed', questions: 0 },
  ] },
});

beforeEach(() => {
  vi.clearAllMocks();
  aiService.getConsent.mockResolvedValue({ granted: true, currentVersion: 'v', text: 'Notice.' });
  svc.listSkills.mockResolvedValue({ data: [], limits: {} });
  learningPathService.list.mockResolvedValue([]);
  profileService.getProfile.mockResolvedValue({ profile: { verifiedSkills: [] } });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const renderAt = (url, element = <SkillVerificationPage />, path = '/skill-verification') => render(
  <MemoryRouter initialEntries={[url]}>
    <Routes>
      <Route path={path} element={element} />
      <Route path="/skill-verification/quiz/:id" element={<div data-testid="quiz-route" />} />
      <Route path="/learning-paths/:id" element={<div data-testid="path-route" />} />
    </Routes>
  </MemoryRouter>,
);
const openRoles = async (user) => {
  renderAt('/skill-verification');
  await user.click(await screen.findByRole('tab', { name: 'Role Assessment' }));
};

// ── Role Assessment tab ───────────────────────────────────────────────────────
describe('Role Assessment tab', () => {
  test('rows: match %, latest readiness + date, attempts left, Start / Resume / Retake, disabled with reason, the note', async () => {
    const user = userEvent.setup();
    svc.listRoles.mockResolvedValue({ limits: LIMITS, data: [
      role('Frontend Developer'),
      role('Backend Developer', { inProgressAttemptId: 'run1' }),
      role('Data Analyst', { latest: { attemptId: 'a1', readiness: 71.6, gradedAt: '2026-12-01T08:00:00Z', strong: 3, gaps: [] } }),
      role('DevOps Engineer', { attemptsLeft: 0, latest: { attemptId: 'a2', readiness: 40, gradedAt: '2026-12-03T08:00:00Z' } }),
    ] });
    await openRoles(user);
    expect((await screen.findByTestId('role-note')).textContent).toMatch(/doesn't verify individual skills/);
    const rows = screen.getAllByTestId('role-row');
    expect(within(rows[0]).getByTestId('match-score').textContent).toBe('Match 62 %');
    expect(within(rows[2]).getByTestId('readiness').textContent).toBe('Readiness 72 % · 1 Dec 2026');
    expect(within(rows[0]).getByTestId('role-attempts-left').textContent).toBe('Today: 2 assessments left');
    expect(rows.map((r) => within(r).getByRole('button').textContent)).toEqual(['Start', 'Resume', 'Retake', 'Retake']);
    const limited = within(rows[3]).getByRole('button');
    expect(limited.disabled).toBe(true);
    expect(document.getElementById(limited.getAttribute('aria-describedby')).textContent).toMatch(/No role assessments left today.*2 per day/);
    await user.click(within(rows[1]).getByRole('button'));
    expect(await screen.findByTestId('quiz-route')).toBeTruthy(); // Resume
  });

  test('empty, error, and a search with "Show all" when there are many careers', async () => {
    const user = userEvent.setup();
    svc.listRoles.mockResolvedValueOnce({ data: [], limits: LIMITS });
    await openRoles(user);
    const empty = await screen.findByTestId('no-roles');
    expect(empty.textContent).toMatch(/Select a career on Career Matches to unlock its assessment\./);
    expect(within(empty).getByRole('link', { name: 'Go to Career Matches' }).getAttribute('href')).toBe('/career-matches');
    cleanup();
    svc.listRoles.mockRejectedValueOnce(Object.assign(new Error('x'), { status: 503, code: 'MATCHING_UNAVAILABLE' }));
    await openRoles(user);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Career matching is temporarily unavailable/);
    cleanup();
    svc.listRoles.mockResolvedValueOnce({ limits: LIMITS, data: [...Array(30).keys()].map((i) => role(`Role ${i}`)) });
    await openRoles(user);
    expect(await screen.findAllByTestId('role-row')).toHaveLength(25);
    await user.click(screen.getByRole('button', { name: 'Show all 30 careers' }));
    expect(screen.getAllByTestId('role-row')).toHaveLength(30);
    await user.type(screen.getByTestId('role-search'), 'Role 2');
    expect(screen.getAllByTestId('role-row')).toHaveLength(11); // "Role 2" and "Role 20" … "Role 29"
  });

  test('start: "Preparing your assessment…", one request even on double clicks, then the quiz', async () => {
    const user = userEvent.setup();
    let resolve;
    svc.listRoles.mockResolvedValue({ limits: LIMITS, data: [role('Frontend Developer')] });
    svc.start.mockReturnValue(new Promise((r) => { resolve = r; }));
    await openRoles(user);
    await user.dblClick(await screen.findByRole('button', { name: 'Start: Frontend Developer' }));
    expect(screen.getByTestId('preparing-role').textContent).toMatch(/Preparing your assessment for Frontend Developer… this can take up to a minute/);
    expect(svc.start).toHaveBeenCalledTimes(1);
    expect(svc.start).toHaveBeenCalledWith({ mode: 'role', professionId: 'curated:frontend-developer' });
    resolve({ id: 'new-role' });
    expect(await screen.findByTestId('quiz-route')).toBeTruthy();
  });

  test.each([
    [{ status: 404, code: 'ROLE_NOT_MATCHED' }, /no longer in your career matches/],
    [{ status: 403, code: 'ROLE_NOT_SELECTED' }, /Select this career on Career Matches first/],
    [{ status: 502, code: 'ROLE_TOO_FEW_QUESTIONS' }, /not enough questions|could not prepare enough questions.*not counted/],
    [{ status: 503, code: 'EMBEDDINGS_PENDING', retryAfterSeconds: 20 }, /Your skills are still being processed\. Please try again in 20 seconds\./],
    [{ status: 429, code: 'QUIZ_DAILY_LIMIT', message: "You have used today's 2 role assessments for Frontend Developer. The limit resets at 12:00 AM Pakistan time." },
      /used today's 2 role assessments/],
  ])('start error %o → a clear message', async (err, message) => {
    const user = userEvent.setup();
    svc.listRoles.mockResolvedValue({ limits: LIMITS, data: [role('Frontend Developer')] });
    svc.start.mockRejectedValue(Object.assign(new Error(err.message || 'internal'), err));
    await openRoles(user);
    await user.click(await screen.findByRole('button', { name: 'Start: Frontend Developer' }));
    expect((await screen.findByTestId('role-error')).textContent).toMatch(message);
  });
});

// ── role quiz and results ─────────────────────────────────────────────────────
describe('role quiz', () => {
  test('role mode: title, the skill on each question, MCQ only, the 40-minute server-clock timer', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'setInterval', 'clearInterval', 'Date'] });
    vi.setSystemTime(NOW);
    svc.get.mockResolvedValue(roleAttempt());
    renderAt('/skill-verification/quiz/r1', <QuizPage />, '/skill-verification/quiz/:id');
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('Frontend Developer role assessment');
    expect(screen.getByTestId('timer').textContent).toMatch(/40:00/);
    expect(screen.getByTestId('question-skill').textContent).toBe('React');
    expect(screen.queryByText('general')).toBeNull(); // the "general" sub-topic is not shown
    expect(screen.getAllByRole('radio')).toHaveLength(4);
    expect(screen.queryByRole('textbox')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /Next/ }));
    await act(() => vi.advanceTimersByTimeAsync(0));
    expect(screen.getByTestId('question-skill').textContent).toBe('Vue');
    expect(screen.getByText('Reactivity')).toBeTruthy();
  });

  test('results: readiness, per-skill rows (held / missing, labels, not assessed, partial coverage) and the review', async () => {
    svc.get.mockResolvedValue(GRADED_ROLE);
    renderAt('/skill-verification/quiz/r1', <QuizPage />, '/skill-verification/quiz/:id');
    expect((await screen.findByTestId('role-readiness')).textContent).toBe('58 %');
    expect(screen.getByTestId('role-results').textContent).toMatch(/doesn't verify individual skills/);
    const rows = screen.getAllByTestId('role-skill-row');
    expect(rows.map((r) => [within(r).getByTestId('held-chip').textContent, within(r).getByTestId('label-badge').textContent]))
      .toEqual([['In your profile', 'Strong'], ['In your profile', 'Gap'], ['Missing from your profile', 'Gap'], ['In your profile', 'Not assessed']]);
    expect(within(rows[3]).getByTestId('not-assessed-note').textContent).toMatch(/not part of the readiness/);
    expect(within(rows[2]).getByTestId('partial-coverage-note').textContent).toMatch(/Only 1 of 3 questions/);
    expect(screen.getAllByTestId('review-item')[0].textContent).toMatch(/Your answer: A.*Correct answer: A.*Why: Because 0\./);
    expect(screen.queryByTestId('result-level')).toBeNull(); // no level for a role assessment
  });

  test('actions: missing → the role\'s learning path (open or create); held gap / partial → practise; held strong → verify', async () => {
    const user = userEvent.setup();
    svc.get.mockResolvedValue(GRADED_ROLE);
    learningPathService.list.mockResolvedValue([{ id: 'p9', professionId: 'curated:frontend-developer' }]);
    svc.start.mockResolvedValue({ id: 'skill-quiz' });
    renderAt('/skill-verification/quiz/r1', <QuizPage />, '/skill-verification/quiz/:id');
    const rows = await screen.findAllByTestId('role-skill-row');
    // React: held + strong, not verified → Verify; SQL: held, not assessed → Verify
    expect(within(rows[0]).getByRole('link', { name: 'Verify React' }).getAttribute('href')).toBe('/skill-verification?skill=React');
    expect(within(rows[3]).getByRole('link', { name: 'Verify SQL' })).toBeTruthy();
    // Angular: held + gap, no graded full quiz with weak sub-topics → "Take skill quiz" (a full quiz)
    await user.click(within(rows[1]).getByRole('button', { name: 'Take skill quiz: Angular' }));
    expect(svc.start).toHaveBeenCalledWith({ skill: 'Angular', mode: 'full' });
    await waitFor(() => expect(svc.get).toHaveBeenLastCalledWith('skill-quiz')); // the new skill quiz opens
    cleanup();
    // with a graded full Angular quiz that has weak sub-topics → "Practice this skill" (practice mode)
    svc.get.mockResolvedValue(GRADED_ROLE);
    svc.listSkills.mockResolvedValue({ limits: {}, data: [{ skill: 'Angular', skillKey: 'angular',
      lastFull: { attemptId: 'full-angular', percent: 40, weakSubtopics: ['Routing'] } }] });
    renderAt('/skill-verification/quiz/r1', <QuizPage />, '/skill-verification/quiz/:id');
    const withQuiz = await screen.findAllByTestId('role-skill-row');
    await user.click(await within(withQuiz[1]).findByRole('button', { name: 'Practice this skill: Angular' }));
    expect(svc.start).toHaveBeenLastCalledWith({ skill: 'Angular', mode: 'practice', fromAttemptId: 'full-angular' });
    svc.listSkills.mockResolvedValue({ data: [], limits: {} });
    cleanup();
    // Vue: missing → the role's learning path
    renderAt('/skill-verification/quiz/r1', <QuizPage />, '/skill-verification/quiz/:id');
    const again = await screen.findAllByTestId('role-skill-row');
    await user.click(await within(again[2]).findByRole('link', { name: 'Learn Vue: open the learning path' }));
    expect(await screen.findByTestId('path-route')).toBeTruthy();
    cleanup();
    // no path yet → the existing "Generate learning path" dialog; a verified held skill shows its badge instead
    learningPathService.list.mockResolvedValue([]);
    profileService.getProfile.mockResolvedValue({ profile: { verifiedSkills: [{ skill: 'React', skillKey: 'react', level: 'Advanced', score: 90 }] } });
    careerMatchService.getMatch.mockResolvedValue({ profession_id: 'curated:frontend-developer', title: 'Frontend Developer',
      members: [{ profession_id: 'curated:frontend-developer', required: [], optional: [] }] });
    renderAt('/skill-verification/quiz/r1', <QuizPage />, '/skill-verification/quiz/:id');
    const third = await screen.findAllByTestId('role-skill-row');
    expect((await within(third[0]).findByTestId('verified-badge')).textContent).toBe('Verified · Advanced');
    expect(within(third[0]).queryByRole('link', { name: 'Verify React' })).toBeNull();
    await user.click(await within(third[2]).findByRole('button', { name: 'Learn Vue: create a learning path' }));
    expect(careerMatchService.getMatch).toHaveBeenCalledWith('curated:frontend-developer');
    expect(await screen.findByTestId('generate-path-dialog')).toBeTruthy();
  });
});

// ── verified badges, learning-path link, highlights ───────────────────────────
describe('verified badges and links', () => {
  const verified = verifiedMap([{ skill: 'React', skillKey: 'react', level: 'Advanced', score: 91 },
    { skill: 'node js', skillKey: 'node js', level: 'Intermediate', score: 74 }]);

  test('career match details: a level badge next to verified skills (by the requirement or the user\'s spelling)', () => {
    const detail = { profession_id: 'curated:fe', title: 'Frontend Developer', scoring_mode: 'exact',
      sources: [{ profession_id: 'curated:fe', source: 'curated' }], members: [{
      profession_id: 'curated:fe', title: 'Frontend Developer', source: 'curated', score: 50, required_count: 3, matched: 2, related: 0,
      missing: 1, explanation: [], gaps: ['Docker'], optional: [], sources: [],
      required: [
        { name: 'React', key: 'react', status: 'matched', credit: 1, via: { name: 'React', source: 'manual' } },
        { name: 'Node.js', key: 'node.js', status: 'matched', credit: 1, via: { name: 'node js', source: 'cv' } },
        { name: 'Docker', key: 'docker', status: 'missing', credit: 0 },
      ] }] };
    render(<MemoryRouter><CareerDetails detail={detail} verified={verified} /></MemoryRouter>);
    const rows = screen.getAllByTestId('skill-row');
    expect(within(rows[0]).getByTestId('verified-badge').textContent).toBe('Verified · Advanced');
    expect(within(rows[0]).getByTestId('verified-badge').dataset.variant).toBe('advanced');
    expect(within(rows[1]).getByTestId('verified-badge').textContent).toBe('Verified · Intermediate');
    expect(within(rows[2]).queryByTestId('verified-badge')).toBeNull();
  });

  test('profile skills list: badges from the profile\'s verified skills', () => {
    const profile = { personalInfo: {}, skills: { manual: ['React', 'Python'], cv: [], extracted: [] }, experience: [],
      education: [], projects: {}, certifications: [],
      verifiedSkills: [{ skill: 'React', skillKey: 'react', level: 'Advanced', score: 91 }] };
    render(<MemoryRouter><Step6Review profile={profile} /></MemoryRouter>);
    const skills = screen.getAllByTestId('profile-skill');
    expect(skills.map((s) => s.textContent)).toEqual(['ReactVerified · Advanced', 'Python']);
  });

  test('the CV import date is shown in Pakistan time (an AIServices UTC time with an offset, audit H6)', () => {
    const profile = { personalInfo: {}, skills: { manual: [], cv: [], extracted: [] }, experience: [], education: [], projects: {},
      certifications: [], cvData: { uploadDate: '2026-12-04T20:30:00+00:00' } }; // 5 Dec, 01:30 in Pakistan
    render(<MemoryRouter><Step6Review profile={profile} /></MemoryRouter>);
    expect(screen.getByText(/Parsed CV data imported on/).textContent).toContain('imported on 5 Dec 2026');
  });

  test('a completed learning-path module links to its skill quiz', async () => {
    learningPathService.get.mockResolvedValue({ id: 'p1', title: 'Frontend Developer', source: 'curated', more: { count: 0, skills: [] },
      preferences: { cost: 'free', hoursPerWeek: 5 }, enrichment: { status: 'enriched' }, progress: { total: 1, completed: 1, percent: 100 },
      modules: [{ key: 'javascript', skill: 'JavaScript', order: 1, tier: 'essential', status: 'completed', why: 'x', subtopics: [],
        recommendations: [], aiStatus: 'enriched' }] });
    learningPathService.freshness.mockResolvedValue({ available: true, stale: false });
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    const link = await screen.findByTestId('verify-skill-link');
    expect(link.getAttribute('href')).toBe('/skill-verification?skill=JavaScript');
  });

  test('?skill=<name> highlights and focuses that skill; ?tab=roles&role=<id> opens the role tab with that role highlighted', async () => {
    svc.listSkills.mockResolvedValue({ limits: {}, data: [
      { skill: 'Python', skillKey: 'python', source: 'manual', attemptsLeft: { full: 3, practice: 5 } },
      { skill: 'React', skillKey: 'react', source: 'cv', attemptsLeft: { full: 3, practice: 5 } }] });
    renderAt('/skill-verification?skill=react');
    const rows = await screen.findAllByTestId('skill-row');
    expect(rows.map((r) => r.dataset.highlighted)).toEqual([undefined, 'true']);
    expect(document.activeElement).toBe(rows[1]);
    cleanup();
    svc.listRoles.mockResolvedValue({ limits: LIMITS, data: [role('Frontend Developer'), role('Data Analyst')] });
    renderAt('/skill-verification?tab=roles&role=curated%3Adata-analyst');
    const roleRows = await screen.findAllByTestId('role-row');
    expect(screen.getByRole('tab', { name: 'Role Assessment' }).getAttribute('aria-selected')).toBe('true');
    expect(roleRows.map((r) => r.dataset.highlighted)).toEqual([undefined, 'true']);
    expect(document.activeElement).toBe(roleRows[1]);
  });
});


// ── selected careers (Module 7) ───────────────────────────────────────────────
describe('selected careers', () => {
  test('career details: "Select this career" / "Selected ✓ – remove"', async () => {
    const user = userEvent.setup();
    const onToggle = vi.fn().mockResolvedValue();
    const detail = { profession_id: 'curated:fe', title: 'Frontend Developer', scoring_mode: 'exact',
      sources: [{ profession_id: 'curated:fe', source: 'curated' }], members: [{ profession_id: 'curated:fe', title: 'Frontend Developer',
        source: 'curated', explanation: [], gaps: [], required: [], optional: [] }] };
    const { rerender } = render(<MemoryRouter><CareerDetails detail={detail} selected={false} onToggleSelected={onToggle} /></MemoryRouter>);
    expect(screen.getByTestId('select-career').textContent).toMatch(/unlocks its role assessment/);
    await user.click(screen.getByRole('button', { name: 'Select this career' }));
    expect(onToggle).toHaveBeenCalledTimes(1);
    rerender(<MemoryRouter><CareerDetails detail={detail} selected onToggleSelected={onToggle} /></MemoryRouter>);
    expect(screen.getByRole('button', { name: /Selected\. Remove this career/ }).textContent).toBe('Selected ✓ – remove');
  });

  test('the learning path page links to its role assessment', async () => {
    learningPathService.get.mockResolvedValue({ id: 'p1', professionId: 'curated:frontend-developer', title: 'Frontend Developer',
      source: 'curated', more: { count: 0, skills: [] }, preferences: { cost: 'free', hoursPerWeek: 5 }, enrichment: { status: 'enriched' },
      progress: { total: 0, completed: 0, percent: 0 }, modules: [] });
    learningPathService.freshness.mockResolvedValue({ available: true, stale: false });
    renderAt('/learning-paths/p1', <LearningPathPage />, '/learning-paths/:id');
    const link = await screen.findByTestId('role-assessment-link');
    expect(link.textContent).toBe('Take role assessment');
    expect(link.getAttribute('href')).toBe('/skill-verification?tab=roles&role=curated%3Afrontend-developer');
  });
});
