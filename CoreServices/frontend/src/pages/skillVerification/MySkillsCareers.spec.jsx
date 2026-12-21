import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// Module 7/9: My Skills tab — "Required for" / "Optional for" badges from the selected careers, the career filter
// (required, then optional, then the rest), the "Missing for this career" box with Learn, and the note when career
// matching is unavailable. Mocked skillVerificationService.
vi.mock('../../services/skillVerificationService.js', () => ({
  skillVerificationService: { listSkills: vi.fn(), listRoles: vi.fn(), start: vi.fn(), get: vi.fn(), saveAnswers: vi.fn(), submit: vi.fn() },
}));
vi.mock('../../services/profileService.js', () => ({ profileService: { addSkill: vi.fn() } }));
const { skillVerificationService: svc } = await import('../../services/skillVerificationService.js');
const { profileService } = await import('../../services/profileService.js');
const { default: MySkillsTab, orderForCareer } = await import('./MySkillsTab.jsx');

const FE = 'curated:frontend-developer';
const BE = 'curated:backend-developer';
const fe = (kind) => ({ professionId: FE, title: 'Frontend Developer', kind });
const be = (kind) => ({ professionId: BE, title: 'Backend Developer', kind });
const row = (skill, neededFor) => ({ skill, skillKey: skill.toLowerCase(), source: 'manual', verified: null, lastFull: null,
  attemptsLeft: { full: 3, practice: 5 }, inProgressAttemptId: null, gradingAttemptId: null, ...(neededFor ? { neededFor } : {}) });
const LIMITS = { full: 3, practice: 5, minutes: 30, timezone: 'Asia/Karachi' };
const ROWS = [row('Excel', []), row('Docker', [fe('optional')]), row('Python', [fe('required'), be('optional')]), row('Angular', [fe('required')])];
const CAREERS = [
  { professionId: FE, title: 'Frontend Developer', missingRequired: ['Vue / Svelte', 'CSS'], learningPathId: 'p1' },
  { professionId: BE, title: 'Backend Developer', missingRequired: ['Go'], learningPathId: null },
];

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}</div>;
}
const renderTab = () => render(
  <MemoryRouter initialEntries={['/skill-verification']}>
    <Routes>
      <Route path="/skill-verification" element={<MySkillsTab />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>,
);
const names = () => screen.getAllByTestId('skill-row').map((r) => r.querySelector('.font-medium').textContent);

beforeEach(() => {
  vi.clearAllMocks();
  svc.listSkills.mockResolvedValue({ data: ROWS, limits: LIMITS, matching: 'ok', careers: CAREERS });
});
afterEach(() => cleanup());

describe('My Skills — careers', () => {
  test('each skill shows "Required for" and the lighter "Optional for" badges', async () => {
    renderTab();
    await screen.findAllByTestId('skill-row');
    const python = screen.getAllByTestId('skill-row')[2];
    expect(within(python).getByTestId('required-for').textContent).toBe('Required for: Frontend Developer');
    expect(within(python).getByTestId('optional-for').textContent).toBe('Optional for: Backend Developer');
    expect(within(python).getByTestId('optional-for').getAttribute('data-variant')).toBe('neutral');
    expect(within(screen.getAllByTestId('skill-row')[0]).queryByTestId('required-for')).toBeNull(); // Excel: none
    expect(screen.queryByTestId('missing-box')).toBeNull(); // All skills
    expect(screen.queryByTestId('matching-unavailable')).toBeNull();
  });

  test('choosing a career: its required skills first, then optional, then the rest; the missing box with Learn', async () => {
    renderTab();
    await screen.findAllByTestId('skill-row');
    expect(names()).toEqual(['Excel', 'Docker', 'Python', 'Angular']);
    const filter = screen.getByTestId('career-filter');
    expect([...filter.options].map((o) => o.textContent)).toEqual(['All skills', 'Frontend Developer', 'Backend Developer']);
    fireEvent.change(filter, { target: { value: FE } });
    // Sections: required (not yet verified), optional; Excel only inside the collapsed "Other skills".
    expect(names()).toEqual(['Python', 'Angular', 'Docker']);
    const box = screen.getByTestId('missing-box');
    expect(within(box).getAllByTestId('missing-skill').map((li) => li.textContent.replace('Learn', '').trim())).toEqual(['Vue / Svelte', 'CSS']);
    fireEvent.click(within(box).getByRole('button', { name: 'Learn CSS' }));
    expect(screen.getByTestId('where').textContent).toBe('/learning-paths/p1');
  });

  test('a career without a learning path: Learn goes to Career Matches to create one', async () => {
    renderTab();
    await screen.findAllByTestId('skill-row');
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: BE } });
    expect(names()).toEqual(['Python']); // only Python is (optionally) needed; the rest is collapsed
    fireEvent.click(within(screen.getByTestId('missing-box')).getByRole('button', { name: 'Learn Go' }));
    expect(screen.getByTestId('where').textContent).toBe('/career-matches');
  });

  test('matching unavailable → a note; skills shown without career badges or the missing box', async () => {
    svc.listSkills.mockResolvedValue({ data: ROWS.map(({ neededFor, ...r }) => r), limits: LIMITS, matching: 'unavailable',
      careers: CAREERS.map((c) => ({ ...c, missingRequired: null })) });
    renderTab();
    await screen.findAllByTestId('skill-row');
    expect(screen.getByTestId('matching-unavailable').textContent).toMatch(/Career matching is unavailable right now/);
    expect(screen.queryByTestId('required-for')).toBeNull();
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: FE } });
    expect(screen.queryByTestId('missing-box')).toBeNull();
    expect(names()).toEqual(['Excel', 'Docker', 'Python', 'Angular']);
  });

  test('no selected careers (older responses too) → no filter, no note', async () => {
    svc.listSkills.mockResolvedValue({ data: [row('React')], limits: LIMITS });
    renderTab();
    await screen.findAllByTestId('skill-row');
    expect(screen.queryByTestId('career-filter')).toBeNull();
    expect(screen.queryByTestId('matching-unavailable')).toBeNull();
  });

  test('orderForCareer keeps the original order within each group', () => {
    expect(orderForCareer(ROWS, FE).map((r) => r.skill)).toEqual(['Python', 'Angular', 'Docker', 'Excel']);
    expect(orderForCareer(ROWS, '')).toBe(ROWS);
  });
});

describe('My Skills — role-assessment results', () => {
  const role = (label, earned, total) => ({ label, earned, total, percent: Math.round((100 * earned) / total), roleTitle: 'Frontend Developer',
    professionId: FE, gradedAt: '2026-12-03T10:00:00Z', attemptId: 'a1' });

  test('an outlined role badge with its note on a secondary line, after the Verified badge', async () => {
    svc.listSkills.mockResolvedValue({ limits: LIMITS, matching: 'ok', careers: [], data: [
      { ...row('Python', []), verified: { level: 'Advanced', score: 90, verifiedAt: '2026-12-01', attemptId: 'v1' }, roleAssessment: role('strong', 3, 3) },
      { ...row('Docker', []), roleAssessment: role('gap', 0, 3) },
      row('Excel', []),
    ] });
    renderTab();
    const [python, docker, excel] = await screen.findAllByTestId('skill-row');
    expect(within(python).getByTestId('role-badge').textContent).toBe('Role assessment: Strong (3/3)');
    expect(within(python).getByTestId('role-note').textContent).toBe('from Frontend Developer assessment, 3 Dec');
    // Verified first; the role result is a separate, outlined (not filled) badge.
    const level = within(python).getByTestId('level-badge');
    expect(level.compareDocumentPosition(within(python).getByTestId('role-badge')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(python).getByTestId('role-badge').className).toMatch(/(^| )border( |$)/);
    expect(within(python).getByTestId('role-badge').className).toMatch(/bg-white/);
    expect(within(docker).getByTestId('role-badge').textContent).toBe('Role assessment: Gap (0/3)');
    expect(within(docker).queryByTestId('level-badge')).toBeNull(); // never verified by a role assessment
    expect(within(excel).queryByTestId('role-result')).toBeNull();
  });

  test('strong in a role assessment but not verified → "Verify for a full badge"; partial / gap keep "Verify"', async () => {
    svc.listSkills.mockResolvedValue({ limits: LIMITS, matching: 'ok', careers: [], data: [
      { ...row('Python', []), roleAssessment: role('strong', 3, 3) },
      { ...row('Docker', []), roleAssessment: role('partial', 2, 3) },
      { ...row('SQL', []), verified: { level: 'Intermediate', score: 75, verifiedAt: '2026-12-01', attemptId: 'v2' }, roleAssessment: role('strong', 3, 3) },
    ] });
    renderTab();
    await screen.findAllByTestId('skill-row');
    expect(screen.getByRole('button', { name: 'Verify for a full badge: Python' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Verify: Docker' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Try again: SQL' })).toBeTruthy(); // already verified: unchanged
  });

  test('no missing skills → green success state; missing skills → warning state', async () => {
    svc.listSkills.mockResolvedValue({ data: ROWS, limits: LIMITS, matching: 'ok',
      careers: [{ ...CAREERS[0], missingRequired: [] }, CAREERS[1]] });
    renderTab();
    await screen.findAllByTestId('skill-row');
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: FE } });
    const box = screen.getByTestId('missing-box');
    expect(box.getAttribute('data-state')).toBe('none');
    expect(box.className).toMatch(/emerald/);
    expect(within(box).getByTestId('no-missing').textContent).toContain('✓ No missing skills for this career');
    expect(within(box).queryByTestId('missing-skill')).toBeNull();
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: BE } });
    const warn = screen.getByTestId('missing-box');
    expect(warn.getAttribute('data-state')).toBe('missing');
    expect(warn.className).toMatch(/rose/);
    expect(warn.textContent).toContain('Missing for this career');
  });
});

describe('My Skills — career sections', () => {
  const verified = (level = 'Advanced', score = 90) => ({ level, score, verifiedAt: '2026-12-01', attemptId: 'v' });
  const req = (name, status = 'matched', options = [name], via = status === 'matched' ? options[0] : null) => ({ name, options, status, via });
  const roleOf = (...bySkill) => ({ attemptId: 'a1', gradedAt: '2026-12-03T10:00:00Z', bySkill });
  const DATA_ROWS = [
    { ...row('Python', [fe('required')]), verified: verified() },
    row('Linux', [fe('required')]), // held, required, not verified, no role result
    row('Git', [fe('required')]), // strong in the FE role assessment → proven
    row('Bash', [fe('required')]), // partial in the FE role assessment → stays "not yet verified" with a note
    { ...row('React', [fe('required')]), verified: verified('Intermediate', 75) },
    row('Angular', [fe('required')]), // the other option of the satisfied React / Angular group
    row('Docker', [fe('optional')]),
    row('Excel', [be('required')]), // needed by another career only
    row('Photoshop', []),
  ];
  const FE_CAREER = { professionId: FE, title: 'Frontend Developer', learningPathId: null, missingRequired: ['Vue / Svelte', 'CSS'],
    requirements: [req('Python'), req('Linux'), req('Git'), req('Bash'),
      req('React / Angular', 'matched', ['React', 'Angular'], 'React'),
      req('Vue / Svelte', 'missing', ['Vue', 'Svelte']), req('CSS', 'missing')],
    roleAssessment: roleOf({ skill: 'Git', label: 'strong', earned: 3, total: 3, percent: 100 },
      { skill: 'Bash', label: 'partial', earned: 2, total: 3, percent: 67 }) };
  const load = (careers, rows = DATA_ROWS) => svc.listSkills.mockResolvedValue({ data: rows, limits: LIMITS, matching: 'ok', careers });
  const choose = async (id = FE) => {
    renderTab();
    await screen.findAllByTestId('skill-row');
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: id } });
  };
  const sectionNames = (testId) => within(screen.getByTestId(testId)).queryAllByTestId('skill-row')
    .map((r) => r.querySelector('.font-medium').textContent);

  test('status line counts requirements; sections in order; only the career\'s skills outside the collapsed section', async () => {
    load([FE_CAREER]);
    await choose();
    expect(screen.getByTestId('career-status').textContent)
      .toBe('Frontend Developer: 7 required — ✅ 2 verified · 🔷 1 proven in role assessment · 🟡 2 not yet verified · 🔴 2 missing');
    const order = [...screen.getByTestId('career-sections').querySelectorAll('[data-testid$="-section"], [data-testid="missing-box"]')]
      .map((e) => e.getAttribute('data-testid'));
    expect(order).toEqual(['missing-box', 'unverified-section', 'proven-section', 'verified-section', 'optional-section']);
    expect(names()).toEqual(['Linux', 'Bash', 'Git', 'Python', 'React', 'Docker']); // Excel, Photoshop collapsed; Angular a note
  });

  test('strong role result → "Proven in role assessment" (not "Not yet verified"), never a Verified badge', async () => {
    load([FE_CAREER]);
    await choose();
    expect(sectionNames('proven-section')).toEqual(['Git']);
    expect(sectionNames('unverified-section')).not.toContain('Git');
    const proven = screen.getByTestId('proven-section');
    expect(proven.getAttribute('data-tone')).toBe('teal');
    expect(within(proven).getByTestId('career-role-note').textContent).toBe('Strong (3/3) in Frontend Developer assessment, 3 Dec');
    expect(within(proven).getByRole('button', { name: 'Verify for a full badge: Git' })).toBeTruthy();
    expect(within(proven).queryByTestId('level-badge')).toBeNull();
  });

  test('partial role result stays "Not yet verified" with a note; held skill with no result too (Linux)', async () => {
    load([FE_CAREER]);
    await choose();
    expect(sectionNames('unverified-section')).toEqual(['Linux', 'Bash']);
    const bash = within(screen.getByTestId('unverified-section')).getAllByTestId('skill-row')[1];
    expect(within(bash).getByTestId('career-role-note').textContent).toBe('Partial (2/3) in Frontend Developer assessment, 3 Dec');
    expect(within(bash).getByRole('button', { name: 'Verify: Bash' })).toBeTruthy();
  });

  test('any-of group: React verified + Angular held → one verified requirement, Angular only an alternative note', async () => {
    load([FE_CAREER]);
    await choose();
    expect(sectionNames('verified-section')).toEqual(['Python', 'React']);
    const react = within(screen.getByTestId('verified-section')).getAllByTestId('skill-row')[1];
    expect(within(react).getByTestId('requirement-note').textContent).toBe('for React / Angular');
    expect(within(react).getByTestId('alternatives-note').textContent).toBe('Also held (alternative): Angular');
    expect(names()).not.toContain('Angular'); // not a separate to-do anywhere
    fireEvent.click(screen.getByTestId('other-toggle'));
    expect(sectionNames('other-section')).toEqual(['Excel', 'Photoshop']);
  });

  test('any-of group with no option held → missing shows the group ("Vue / Svelte"), counted once', async () => {
    load([FE_CAREER]);
    await choose();
    const missing = within(screen.getByTestId('missing-box')).getAllByTestId('missing-skill').map((li) => li.textContent.replace('Learn', '').trim());
    expect(missing).toEqual(['Vue / Svelte', 'CSS']);
    expect(within(screen.getByTestId('missing-box')).getByRole('button', { name: 'Learn Vue / Svelte' })).toBeTruthy();
  });

  test('"Other skills" is collapsed by default and expands / collapses', async () => {
    load([FE_CAREER]);
    await choose();
    const toggle = screen.getByTestId('other-toggle');
    expect(toggle.getAttribute('aria-expanded')).toBe('false');
    expect(toggle.textContent).toContain('Other skills (not needed for this career) (2)');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-expanded')).toBe('true');
    fireEvent.click(toggle);
    expect(screen.queryByTestId('other-section')).toBeNull();
  });

  test('both green empty states: no missing skills and all required skills verified', async () => {
    load([{ professionId: FE, title: 'Frontend Developer', learningPathId: null, missingRequired: [], roleAssessment: null,
      requirements: [req('Python'), req('Linux')] }],
    [{ ...row('Python', [fe('required')]), verified: verified() }, { ...row('Linux', [fe('required')]), verified: verified('Intermediate', 75) }]);
    await choose();
    expect(screen.getByTestId('career-status').textContent)
      .toContain('2 required — ✅ 2 verified · 🔷 0 proven in role assessment · 🟡 0 not yet verified · 🔴 0 missing');
    expect(screen.getByTestId('no-missing').textContent).toContain('✓ No missing skills for this career');
    expect(screen.getByTestId('all-verified').textContent).toContain('✓ All required skills verified');
    expect(screen.getByTestId('unverified-section').getAttribute('data-tone')).toBe('green');
    expect(screen.queryByTestId('proven-section')).toBeNull();
  });

  test('"All skills" keeps the single list; matching unavailable shows the note and no sections', async () => {
    load([FE_CAREER]);
    renderTab();
    await screen.findAllByTestId('skill-row');
    expect(screen.queryByTestId('career-sections')).toBeNull();
    expect(names()).toHaveLength(9);
    cleanup();
    svc.listSkills.mockResolvedValue({ data: DATA_ROWS.map(({ neededFor, ...r }) => r), limits: LIMITS, matching: 'unavailable',
      careers: [{ professionId: FE, title: 'Frontend Developer', missingRequired: null, requirements: null, learningPathId: null }] });
    await choose();
    expect(screen.getByTestId('matching-unavailable')).toBeTruthy();
    expect(screen.queryByTestId('career-sections')).toBeNull();
    expect(names()).toHaveLength(9);
  });
});

describe('My Skills — held skills only', () => {
  const req = (name, status = 'matched', options = [name], via = status === 'matched' ? options[0] : null) => ({ name, options, status, via });
  const career = { professionId: FE, title: 'Frontend Developer', learningPathId: null, missingRequired: ['Docker'],
    requirements: [req('Python'), req('Docker', 'missing')],
    roleAssessment: { attemptId: 'a1', gradedAt: '2026-12-03T10:00:00Z',
      bySkill: [{ skill: 'Docker', label: 'strong', earned: 3, total: 3, percent: 100 }, { skill: 'Python', label: 'strong', earned: 3, total: 3, percent: 100 }] } };
  const before = [row('Python', [fe('required')])]; // Docker was removed from the profile
  const after = [row('Python', [fe('required')]), row('Docker', [fe('required')])];

  test('a removed skill with a strong result stays Missing with a note and "Add to my skills"; held + strong → Proven', async () => {
    svc.listSkills.mockResolvedValue({ data: before, limits: LIMITS, matching: 'ok', careers: [career] });
    renderTab();
    await screen.findAllByTestId('skill-row');
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: FE } });
    const box = screen.getByTestId('missing-box');
    expect(within(box).getByTestId('missing-note').textContent)
      .toBe('not in your profile, but you scored Strong (3/3) in the Frontend Developer assessment');
    expect(within(screen.getByTestId('proven-section')).getAllByTestId('skill-row').map((r) => r.querySelector('.font-medium').textContent))
      .toEqual(['Python']); // held + strong
    expect(screen.getByTestId('career-status').textContent).toContain('🔷 1 proven in role assessment · 🟡 0 not yet verified · 🔴 1 missing');
  });

  test('"Add to my skills" adds the skill only on click, reloads, and it moves to Proven', async () => {
    svc.listSkills.mockResolvedValueOnce({ data: before, limits: LIMITS, matching: 'ok', careers: [career] })
      .mockResolvedValue({ data: after, limits: LIMITS, matching: 'ok',
        careers: [{ ...career, missingRequired: [], requirements: [req('Python'), req('Docker')] }] });
    profileService.addSkill.mockResolvedValue({ added: true, skill: 'Docker' });
    renderTab();
    await screen.findAllByTestId('skill-row');
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: FE } });
    expect(profileService.addSkill).not.toHaveBeenCalled();
    fireEvent.click(within(screen.getByTestId('missing-box')).getByRole('button', { name: 'Add Docker to my skills' }));
    await waitFor(() => expect(svc.listSkills).toHaveBeenCalledTimes(2));
    expect(profileService.addSkill).toHaveBeenCalledWith('Docker');
    await waitFor(() => expect(within(screen.getByTestId('proven-section')).getAllByTestId('skill-row')
      .map((r) => r.querySelector('.font-medium').textContent)).toEqual(['Python', 'Docker']));
    expect(screen.getByTestId('no-missing')).toBeTruthy();
    expect(screen.queryAllByTestId('level-badge')).toHaveLength(0); // never verified by this
  });
});

describe('My Skills — requirement statuses from the server (shared rule, audit batch 2)', () => {
  const r = (name, status, primary, extra = {}) => ({ name, key: name.toLowerCase(), kind: 'required', options: [name], status, primary,
    alternatives: [], verified: null, role: null, relatedOnly: false, relatedVia: null, strongNotHeld: null, note: null, action: null, ...extra });
  const career = { professionId: FE, title: 'Full-Stack Developer', learningPathId: null, missingRequired: ['Docker', 'SQL'],
    counts: { verified: 1, proven: 0, held: 1, missing: 2 }, roleAssessment: null,
    requirements: [
      r('React / Angular / Vue.js', 'verified', 'Angular', { options: ['React', 'Angular', 'Vue.js'], verified: { level: 'Intermediate', score: 78 },
        note: 'also Strong in React (3/3) in the Full-Stack Developer assessment — not in your profile' }),
      r('HTML', 'held', 'HTML'),
      r('Docker', 'missing', null),
      r('SQL', 'missing', null, { relatedOnly: true, relatedVia: 'MySQL', note: 'you have MySQL, which is related but does not count for this requirement' }),
    ] };
  const rowsData = [
    { ...row('Angular', [fe('required')]), verified: { level: 'Intermediate', score: 78, verifiedAt: '2026-12-01', attemptId: 'v' } },
    row('HTML', [fe('required')]), row('MySQL', []),
  ];

  test('the React case: group verified by Angular, no React to-do; related-only SQL is missing with its hint and Learn', async () => {
    svc.listSkills.mockResolvedValue({ data: rowsData, limits: LIMITS, matching: 'ok', careers: [career] });
    renderTab();
    await screen.findAllByTestId('skill-row');
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: FE } });
    expect(screen.getByTestId('career-status').textContent)
      .toBe('Full-Stack Developer: 4 required — ✅ 1 verified · 🔷 0 proven in role assessment · 🟡 1 not yet verified · 🔴 2 missing');
    const missing = within(screen.getByTestId('missing-box')).getAllByTestId('missing-skill');
    expect(missing.map((li) => li.firstChild.firstChild.textContent)).toEqual(['Docker', 'SQL']);
    expect(missing[1].textContent).toContain('you have MySQL, which is related but does not count');
    expect(within(missing[1]).getByRole('button', { name: 'Learn SQL' })).toBeTruthy();
    expect(screen.getByTestId('missing-box').textContent).not.toMatch(/React/);
    const verifiedSection = screen.getByTestId('verified-section');
    expect(within(verifiedSection).getByTestId('requirement-note').textContent).toBe('for React / Angular / Vue.js');
    expect(within(verifiedSection).getByTestId('career-role-note').textContent).toMatch(/also Strong in React/);
  });
});

describe('My Skills — needs practice (weak in the role assessment)', () => {
  test('a held skill with a partial role result is under "Needs practice" with its quiz button, not a strength', async () => {
    const req = (name, status, primary, extra = {}) => ({ name, key: name.toLowerCase(), kind: 'required', options: [name], status, primary,
      alternatives: [], verified: null, role: null, relatedOnly: false, relatedVia: null, strongNotHeld: null, note: null, action: null, ...extra });
    svc.listSkills.mockResolvedValue({ data: [row('SQL', [fe('required')]), row('HTML', [fe('required')])], limits: LIMITS, matching: 'ok',
      careers: [{ professionId: FE, title: 'Web Developer', learningPathId: null, missingRequired: [], roleAssessment: null,
        counts: { verified: 0, proven: 0, held: 1, practice: 1, missing: 0 },
        requirements: [req('SQL', 'practice', 'SQL', { role: { label: 'partial', earned: 2, total: 3 },
          note: 'Needs practice (2/3 in Web Developer assessment)', action: { label: 'Verify', skill: 'SQL' } }), req('HTML', 'held', 'HTML')] }] });
    renderTab();
    await screen.findAllByTestId('skill-row');
    fireEvent.change(screen.getByTestId('career-filter'), { target: { value: FE } });
    expect(screen.getByTestId('career-status').textContent).toContain('🟡 1 not yet verified · 🟠 1 needs practice · 🔴 0 missing');
    const practice = screen.getByTestId('practice-section');
    expect(within(practice).getByTestId('career-role-note').textContent).toBe('Needs practice (2/3 in Web Developer assessment)');
    expect(within(practice).getByRole('button', { name: 'Verify: SQL' })).toBeTruthy();
    expect(within(screen.getByTestId('unverified-section')).queryByText('SQL')).toBeNull();
  });
});
