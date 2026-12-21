import React from 'react';
import fs from 'fs';
import path from 'path';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Module 10 batch 1: dashboard tiles (interviews, generated CVs, quizzes; "Unavailable" when a service is down),
// health cards for InterviewService and the Gateway, the read-only user profile dialog, and the AI usage page.

vi.mock('../../services/adminService.js', () => ({
  adminService: {
    getSummary: vi.fn(), getLogSummary: vi.fn(), getSystemHealth: vi.fn(),
    getUserById: vi.fn(), getAiUsage: vi.fn(), getLogs: vi.fn(),
  },
}));
vi.mock('../../components/admin/AdminLayout.jsx', () => ({
  default: ({ children, title }) => (<div><h1>{title}</h1>{children}</div>),
}));
vi.mock('../../context/AuthContext.jsx', () => ({ useAuth: () => ({ user: { name: 'Admin Test' } }) }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const { adminService } = await import('../../services/adminService.js');
const { default: AdminDashboardPage } = await import('./AdminDashboardPage.jsx');
const { default: AdminSystemPage } = await import('./AdminSystemPage.jsx');
const { default: AdminAiUsagePage } = await import('./AdminAiUsagePage.jsx');
const { default: UserProfileDialog } = await import('../../components/admin/UserProfileDialog.jsx');

const SUMMARY = { totalUsers: 5, recentRegistrations: 1, uploadedCVs: 3, parsedCVs: 2, githubConnected: 1, cvsGenerated: 4,
  interviewsConducted: 6, interviewsTotal: 9, quizzesTaken: 7, quizzesPassed: 5 };
const tile = (label) => screen.getByText(label).closest('div.bg-white');

beforeEach(() => {
  vi.clearAllMocks();
  adminService.getSystemHealth.mockResolvedValue(null);
  adminService.getLogSummary.mockResolvedValue({ counts: {} });
});
afterEach(cleanup);

describe('dashboard tiles (FR12.1)', () => {
  test('generated CVs, interviews conducted and quizzes passed', async () => {
    adminService.getSummary.mockResolvedValue({ summary: SUMMARY });
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    await screen.findByText('Interviews Conducted');
    expect(tile('CVs Generated').textContent).toContain('4');
    expect(tile('Interviews Conducted').textContent).toContain('6');
    expect(tile('Interviews Conducted').textContent).toContain('completed · 9 started');
    expect(tile('Quizzes Passed').textContent).toContain('of 7 skill quizzes taken');
  });

  test('CV tile: "CVs Read" (ready to review + confirmed) with the confirmed count, shared label and tooltip', async () => {
    adminService.getSummary.mockResolvedValue({ summary: { ...SUMMARY, confirmedCVs: 1 } });
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    await screen.findByText('CVs Read');
    expect(screen.queryByText('CVs Parsed')).toBeNull();
    const confirmed = screen.getByText('1 Confirmed');
    expect(tile('CVs Read').textContent).toContain('2');
    expect(confirmed.title).toBe('User reviewed and saved the data extracted from their CV');
  });

  test('InterviewService down → its tile says "Unavailable" and the rest still loads', async () => {
    adminService.getSummary.mockResolvedValue({ summary: { ...SUMMARY, interviewsConducted: 'unavailable', interviewsTotal: 'unavailable' } });
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    await screen.findByText('Interviews Conducted');
    expect(within(tile('Interviews Conducted')).getByTestId('tile-unavailable').textContent).toBe('Unavailable');
    expect(tile('Total Users').textContent).toContain('5');
  });
});

describe('dashboard Module Status and Quick Actions (live, from the nav config)', () => {
  const healthy = { services: { coreService: { status: 'healthy' }, mongodb: { status: 'healthy' },
    aiService: { status: 'unhealthy' }, interviewService: { status: 'healthy' } } };

  test('the ten modules with live status from the health check and the reason on hover; no Job Board', async () => {
    adminService.getSummary.mockResolvedValue({ summary: SUMMARY });
    adminService.getSystemHealth.mockResolvedValue(healthy);
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    const rows = await screen.findAllByTestId('module-row');
    expect(rows.map((r) => r.textContent.replace(/(Active|Degraded|Unavailable|Unknown)$/, ''))).toEqual(['1. User Management',
      '2. CV Parsing', '3. Profile Builder', '4. CV Generator', '5. Career Matching', '6. Learning Paths', '7. Skill Verification',
      '8. AI Mock Interview', '9. Career Readiness', '10. Admin Panel']);
    expect(rows[1].textContent).toContain('Unavailable');
    expect(within(rows[1]).getByTitle('AI Service unreachable')).toBeTruthy();
    expect(rows[3].textContent).toContain('Degraded');
    expect(rows[7].textContent).toContain('Active');
    expect(screen.queryByText(/Job Board/)).toBeNull();
    // the old hard-coded module list (/system/status) is no longer read by the client
    expect(fs.readFileSync(path.join(process.cwd(), 'src/services/adminService.js'), 'utf8')).not.toContain('/system/status');
  });

  test('health check failed → Unknown, the rest of the dashboard still loads', async () => {
    adminService.getSummary.mockResolvedValue({ summary: SUMMARY });
    adminService.getSystemHealth.mockRejectedValue(new Error('down'));
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    const rows = await screen.findAllByTestId('module-row');
    expect(rows.every((r) => r.textContent.endsWith('Unknown'))).toBe(true);
    expect(tile('Total Users').textContent).toContain('5');
  });

  test('Quick Actions: every admin page from the nav config, no "Soon"', async () => {
    adminService.getSummary.mockResolvedValue({ summary: SUMMARY });
    render(<MemoryRouter><AdminDashboardPage /></MemoryRouter>);
    const actions = await screen.findByTestId('quick-actions');
    const { navItems } = await import('../../components/admin/adminNav.js');
    const labels = within(actions).getAllByRole('button').map((b) => b.textContent);
    expect(labels).toHaveLength(navItems.length - 1);
    for (const name of ['User Management', 'System Health', 'Configuration', 'Interviews', 'AI Usage', 'Professions & Skills', 'Error Logs']) {
      expect(labels.some((l) => l.startsWith(name))).toBe(true);
    }
    expect(screen.queryByText(/Soon|coming soon/i)).toBeNull();
  });
});

test('health shows InterviewService and the Gateway with status and response time (FR12.4)', async () => {
  const svc = (name, status, ms) => ({ name, status, responseTimeMs: ms, modules: [], url: `http://${name}` });
  adminService.getSystemHealth.mockResolvedValue({ status: 'degraded', services: {
    coreService: { status: 'healthy', modules: [], metrics: {} }, aiService: svc('ai', 'healthy', 12),
    interviewService: svc('interview', 'unhealthy', 4000), apiGateway: svc('gateway', 'healthy', 8),
    mongodb: { status: 'healthy', metrics: {} } }, systemResources: {} });
  adminService.getLogs.mockResolvedValue({ data: [] });
  render(<MemoryRouter><AdminSystemPage /></MemoryRouter>);
  expect(await screen.findByText('http://interview')).toBeTruthy();
  expect(screen.getByText('Interview Service')).toBeTruthy();
  expect(screen.getByText('4000 ms')).toBeTruthy();
  expect(screen.getByText('API Gateway')).toBeTruthy();
  expect(screen.getByText('http://interview')).toBeTruthy();
  expect(screen.getByText('http://gateway')).toBeTruthy();
});

describe('read-only user profile (FR12.3)', () => {
  test('skills with verified levels, selected careers, education and experience; no edit controls', async () => {
    adminService.getUserById.mockResolvedValue({ data: { user: { name: 'Ayesha', email: 'a@example.com' }, profile: {
      skills: { manual: ['React'], cv: ['SQL'], extracted: [], learning: [] },
      verifiedSkills: [{ skill: 'React', skillKey: 'react', level: 'Advanced' }],
      targetRoles: [{ professionId: 'curated:web', title: 'Web Developer' }],
      education: [{ institution: 'NUST', degree: 'BS', field: 'Computer Science', startDate: '2019-09', endDate: '2023-06' }],
      experience: [{ title: 'Intern', company: 'Acme', startDate: '2022-06' }] } } });
    const onClose = vi.fn();
    render(<UserProfileDialog userId="u1" onClose={onClose} />);
    const skills = await screen.findByTestId('profile-skills');
    expect(skills.textContent).toMatch(/React · Profile\s*· Verified Advanced/);
    expect(skills.textContent).toContain('SQL · CV');
    expect(screen.getByTestId('profile-careers').textContent).toContain('Web Developer');
    expect(screen.getByTestId('profile-education').textContent).toContain('BS, Computer Science — NUST (2019-09 – 2023-06)');
    expect(screen.getByTestId('profile-experience').textContent).toContain('Intern — Acme (2022-06 – now)');
    const dialog = screen.getByTestId('user-profile-dialog');
    expect(within(dialog).queryAllByRole('textbox')).toHaveLength(0);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(onClose).toHaveBeenCalled();
  });

  test('a user without a profile', async () => {
    adminService.getUserById.mockResolvedValue({ data: { user: { name: 'New' }, profile: null } });
    render(<UserProfileDialog userId="u2" onClose={() => {}} />);
    expect((await screen.findByTestId('no-profile')).textContent).toContain('not created a profile');
  });

  test('the Users page has a View action that opens it', () => {
    const src = fs.readFileSync(path.join(process.cwd(), 'src/pages/admin/AdminUsersPage.jsx'), 'utf8');
    expect(src).toContain('<UserProfileDialog');
    expect(src).toMatch(/View profile of/);
  });
});

describe('AI usage page', () => {
  const profile = (name, today, minute) => ({ service: 'ai', profile: name, enabled: true, keySet: true, model: 'gemini-x',
    today: { requests: today, limit: 400 }, minute: { requests: minute, limit: 12 } });
  const DATA = {
    days: 7,
    ai: { available: true, dailyLimitsEnabled: true, userDailyQuota: 20, userQuotaHitsToday: 3,
      profiles: [profile('default', 120, 4), profile('assessment', 30, 0)],
      usage: [{ feature: 'cv_assist', calls: 5, cached: 1, errors: 0, inputTokens: 100, outputTokens: 50, meanLatencyMs: 900 }] },
    interview: { available: true, dailyLimitsEnabled: true, userDailyQuota: 276, userQuotaHitsToday: 0,
      profiles: [{ ...profile('interview', 262, 9), service: 'interview' }], usage: [] },
  };

  test('per key profile: today and this minute against the limits; quota refusals; features', async () => {
    adminService.getAiUsage.mockResolvedValue(DATA);
    render(<AdminAiUsagePage />);
    const ai = await screen.findByTestId('ai-usage-ai');
    const cards = within(ai).getAllByTestId('key-profile');
    expect(cards.map((c) => c.textContent)).toEqual([expect.stringContaining('default'), expect.stringContaining('assessment')]);
    expect(cards[0].textContent).toContain('120 / 400');
    expect(cards[0].textContent).toContain('4 / 12');
    expect(within(ai).getByTestId('ai-usage-ai-quota').textContent).toContain('refused today: 3');
    expect(within(ai).getByTestId('ai-usage-ai-features').textContent).toContain('cv_assist');
    expect(within(screen.getByTestId('ai-usage-interview')).getByTestId('key-profile').textContent).toContain('262 / 400');
    expect(screen.queryByTestId('limits-off-banner')).toBeNull();
  });

  test('a red banner when the daily limits are off; a down service is shown as unavailable', async () => {
    adminService.getAiUsage.mockResolvedValue({ ...DATA, ai: { ...DATA.ai, dailyLimitsEnabled: false },
      interview: { available: false, dailyLimitsEnabled: null, profiles: [], usage: [] } });
    render(<AdminAiUsagePage />);
    const banner = await screen.findByTestId('limits-off-banner');
    expect(banner.textContent).toContain('AIServices (AI_LIMITS_ENABLED=false)');
    expect(banner.className).toMatch(/bg-red-600/);
    expect(screen.getByTestId('ai-usage-interview-unavailable')).toBeTruthy();
  });

  test('the page and its nav item exist; no key fields are rendered', () => {
    const page = fs.readFileSync(path.join(process.cwd(), 'src/pages/admin/AdminAiUsagePage.jsx'), 'utf8');
    expect(page).not.toMatch(/api_?key|apiKey/i);
    const nav = fs.readFileSync(path.join(process.cwd(), 'src/components/admin/adminNav.js'), 'utf8');
    expect(nav).toContain("to: '/admin/ai-usage'");
    expect(fs.readFileSync(path.join(process.cwd(), 'src/App.jsx'), 'utf8')).toContain('path="/admin/ai-usage"');
  });
});
