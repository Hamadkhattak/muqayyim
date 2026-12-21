import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';

// App navigation: the side drawer built from config/navigation.js — groups, the admin-only group, the active item,
// collapse to icons kept in localStorage (and storage failures), the mobile drawer (open, Esc, backdrop, route change,
// focus trap), the user menu, and the body classes that shift the content.
const auth = { user: { name: 'Ayesha Raza', email: 'a@example.com', role: 'JobSeeker' }, logout: vi.fn() };
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => auth }));

const { default: Navbar, COLLAPSE_KEY } = await import('./Navbar.jsx');
const { NAV_GROUPS, navFor, isActivePath } = await import('../config/navigation.js');

function GoTo() {
  const navigate = useNavigate();
  return <button type="button" onClick={() => navigate('/career-matches')}>go elsewhere</button>;
}
const renderAt = (path = '/dashboard') => render(
  <MemoryRouter initialEntries={[path]}>
    <Routes><Route path="*" element={<><Navbar /><GoTo /></>} /></Routes>
  </MemoryRouter>,
);
const sidebar = () => screen.getByTestId('sidebar');

beforeEach(() => {
  window.localStorage.clear();
  auth.user = { name: 'Ayesha Raza', email: 'a@example.com', role: 'JobSeeker' };
  vi.restoreAllMocks();
});
afterEach(cleanup);

describe('navigation config', () => {
  test('groups and items; the Admin group only for admins; active on a path and below it', () => {
    expect(NAV_GROUPS.map((g) => g.label)).toEqual([null, 'Profile', 'Career', 'Assessment', 'Admin']);
    expect(navFor('JobSeeker').map((g) => g.id)).toEqual(['home', 'profile', 'career', 'assessment']);
    expect(navFor('Admin').map((g) => g.id)).toContain('admin');
    const paths = NAV_GROUPS.flatMap((g) => g.items.map((i) => i.path));
    for (const p of ['/dashboard', '/profile-builder', '/cv-parsing', '/cv-generator', '/profile', '/career-matches',
      '/learning-paths', '/skill-verification']) expect(paths).toContain(p);
    expect(isActivePath('/learning-paths', '/learning-paths/abc')).toBe(true);
    expect(isActivePath('/profile', '/profile-builder')).toBe(false);
  });
});

describe('desktop sidebar', () => {
  test('groups with labels, the active item marked, no Admin group for a job seeker', () => {
    renderAt('/learning-paths/p1');
    const side = sidebar();
    expect(within(side).getByText('Profile')).toBeTruthy();
    expect(within(side).getByText('Career')).toBeTruthy();
    expect(within(side).getByText('Assessment')).toBeTruthy();
    expect(within(side).queryByTestId('nav-group-admin')).toBeNull();
    const active = within(side).getAllByRole('link').filter((a) => a.getAttribute('aria-current') === 'page');
    expect(active.map((a) => a.textContent)).toEqual(['Learning Paths']);
    expect(document.body.classList.contains('has-sidebar')).toBe(true);
  });

  test('admins see the Admin group', () => {
    auth.user = { ...auth.user, role: 'Admin' };
    renderAt('/admin/users');
    const admin = within(sidebar()).getByTestId('nav-group-admin');
    expect(within(admin).getAllByRole('link').map((a) => a.textContent)).toEqual(['Admin Dashboard', 'User Management',
      'System Health', 'Error Logs', 'Professions & Skills']);
    expect(within(admin).getByRole('link', { name: 'User Management' }).getAttribute('aria-current')).toBe('page');
  });

  test('collapses to icons with tooltips; the state is kept in localStorage and restored', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByTestId('collapse-button'));
    expect(sidebar().dataset.collapsed).toBe('true');
    expect(window.localStorage.getItem(COLLAPSE_KEY)).toBe('true');
    expect(document.body.classList.contains('sidebar-collapsed')).toBe(true);
    const link = within(sidebar()).getByRole('link', { name: 'Career Matches' }); // the label is the accessible name
    expect(link.textContent).toBe('');
    expect(within(sidebar()).getAllByRole('tooltip').map((t) => t.textContent)).toContain('Career Matches');
    expect(screen.getByTestId('collapse-button').getAttribute('aria-label')).toBe('Expand sidebar');
    cleanup();
    renderAt();
    expect(sidebar().dataset.collapsed).toBe('true'); // restored
    await user.click(screen.getByTestId('collapse-button'));
    expect(window.localStorage.getItem(COLLAPSE_KEY)).toBe('false');
    expect(document.body.classList.contains('sidebar-collapsed')).toBe(false);
  });

  test('localStorage failing does not break the navigation', async () => {
    const user = userEvent.setup();
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('denied'); });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('denied'); });
    renderAt();
    expect(sidebar().dataset.collapsed).toBe('false');
    await user.click(screen.getByTestId('collapse-button'));
    expect(sidebar().dataset.collapsed).toBe('true');
  });
});

describe('mobile drawer', () => {
  test('the menu button opens it; Esc closes it and focus returns to the button', async () => {
    const user = userEvent.setup();
    renderAt();
    expect(screen.queryByTestId('mobile-drawer')).toBeNull();
    const button = screen.getByTestId('menu-button');
    await user.click(button);
    const drawer = screen.getByRole('dialog', { name: 'Main navigation' });
    expect(drawer.getAttribute('aria-modal')).toBe('true');
    expect(button.getAttribute('aria-expanded')).toBe('true');
    expect(drawer.contains(document.activeElement)).toBe(true); // focus moved inside
    await user.keyboard('{Escape}');
    expect(screen.queryByTestId('mobile-drawer')).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  test('a backdrop click and a route change close it', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByTestId('menu-button'));
    fireEvent.click(screen.getByTestId('drawer-backdrop'));
    expect(screen.queryByTestId('mobile-drawer')).toBeNull();
    await user.click(screen.getByTestId('menu-button'));
    fireEvent.click(screen.getByText('go elsewhere')); // navigation from anywhere
    expect(screen.queryByTestId('mobile-drawer')).toBeNull();
    await user.click(screen.getByTestId('menu-button'));
    await user.click(within(screen.getByTestId('mobile-drawer')).getByRole('link', { name: 'Skill Verification' }));
    expect(screen.queryByTestId('mobile-drawer')).toBeNull();
  });

  test('focus is trapped inside while open (Tab and Shift+Tab wrap)', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByTestId('menu-button'));
    const drawer = screen.getByTestId('mobile-drawer');
    const items = [...drawer.querySelectorAll('a[href], button:not([disabled])')];
    items.at(-1).focus();
    await user.tab();
    expect(document.activeElement).toBe(items[0]);
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(items.at(-1));
  });
});

describe('top bar', () => {
  test('the user menu signs out', async () => {
    const user = userEvent.setup();
    renderAt();
    await user.click(screen.getByRole('button', { name: /Ayesha Raza/ }));
    await user.click(screen.getByRole('menuitem', { name: /Sign Out/ }));
    expect(auth.logout).toHaveBeenCalledTimes(1);
  });

  test('unmounting removes the layout classes', () => {
    renderAt();
    cleanup();
    expect(document.body.classList.contains('has-sidebar')).toBe(false);
  });
});
