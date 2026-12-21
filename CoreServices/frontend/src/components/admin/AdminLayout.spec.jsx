import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// Admin sidebar: resizable by dragging its edge or with the keyboard, kept between 200 and 400 px,
// remembered in this browser, double-click resets; only the nav list scrolls.

vi.mock('../../context/AuthContext.jsx', () => ({
  useAuth: () => ({ user: { name: 'Admin A', email: 'admin@example.com' }, logout: vi.fn() }),
}));

const { default: AdminLayout } = await import('./AdminLayout.jsx');
const { clampWidth, widthForKey, SIDEBAR_DEFAULT, SIDEBAR_MAX, SIDEBAR_MIN } = await import('./sidebarWidth.js');

const KEY = 'muqayyim.admin.sidebarWidth';
const renderLayout = () => render(<MemoryRouter><AdminLayout title="Dashboard"><p>content</p></AdminLayout></MemoryRouter>);
const sidebar = () => screen.getByTestId('admin-sidebar');
const handle = () => screen.getByTestId('sidebar-resize-handle');

beforeEach(() => window.localStorage.clear());
afterEach(cleanup);

describe('resizable admin sidebar', () => {
  test('starts at the default width; only the nav list scrolls', () => {
    renderLayout();
    expect(sidebar().style.width).toBe(`${SIDEBAR_DEFAULT}px`);
    expect(screen.getByTestId('admin-sidebar-nav').className).toMatch(/overflow-y-auto/);
    expect(handle().getAttribute('aria-valuenow')).toBe(String(SIDEBAR_DEFAULT));
  });

  test('dragging the edge changes the width, within limits, and the width is remembered', () => {
    renderLayout();
    fireEvent.mouseDown(handle());
    fireEvent.mouseMove(document, { clientX: 320 });
    expect(sidebar().style.width).toBe('320px');
    fireEvent.mouseMove(document, { clientX: 900 });
    expect(sidebar().style.width).toBe(`${SIDEBAR_MAX}px`);
    fireEvent.mouseMove(document, { clientX: 50 });
    expect(sidebar().style.width).toBe(`${SIDEBAR_MIN}px`);
    fireEvent.mouseUp(document);
    expect(window.localStorage.getItem(KEY)).toBe(String(SIDEBAR_MIN));
    fireEvent.mouseMove(document, { clientX: 300 }); // drag ended: moving does nothing
    expect(sidebar().style.width).toBe(`${SIDEBAR_MIN}px`);
    cleanup();
    renderLayout();
    expect(sidebar().style.width).toBe(`${SIDEBAR_MIN}px`);
  });

  test('keyboard: arrows, Shift + arrow, Home / End; double-click resets', () => {
    renderLayout();
    fireEvent.keyDown(handle(), { key: 'ArrowRight' });
    expect(sidebar().style.width).toBe(`${SIDEBAR_DEFAULT + 16}px`);
    fireEvent.keyDown(handle(), { key: 'ArrowLeft', shiftKey: true });
    expect(sidebar().style.width).toBe(`${SIDEBAR_DEFAULT + 16 - 64}px`);
    fireEvent.keyDown(handle(), { key: 'End' });
    expect(sidebar().style.width).toBe(`${SIDEBAR_MAX}px`);
    fireEvent.doubleClick(handle());
    expect(sidebar().style.width).toBe(`${SIDEBAR_DEFAULT}px`);
    expect(window.localStorage.getItem(KEY)).toBe(String(SIDEBAR_DEFAULT));
  });

  test('a bad saved value falls back or is clamped', () => {
    window.localStorage.setItem(KEY, 'wide');
    renderLayout();
    expect(sidebar().style.width).toBe(`${SIDEBAR_DEFAULT}px`);
    cleanup();
    window.localStorage.setItem(KEY, '9999');
    renderLayout();
    expect(sidebar().style.width).toBe(`${SIDEBAR_MAX}px`);
  });

  test('helpers', () => {
    expect(clampWidth(250.4)).toBe(250);
    expect(clampWidth(undefined)).toBe(SIDEBAR_DEFAULT);
    expect(widthForKey(300, 'Home')).toBe(SIDEBAR_MIN);
    expect(widthForKey(300, 'Enter')).toBeNull();
  });
});
