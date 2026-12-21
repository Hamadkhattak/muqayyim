import React from 'react';
import fs from 'fs';
import path from 'path';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

// App shell layout: the top bar is sticky in the normal layout (it takes its own --topbar-height), so page content
// always starts below it; no page compensates with its own top padding. jsdom has no layout engine, so this checks
// the structure (bar before the content, sticky not fixed, one CSS variable) and scans the routed pages' source.
const auth = { user: { name: 'Test User', email: 't@example.com', role: 'JobSeeker' }, logout: vi.fn() };
vi.mock('../context/AuthContext.jsx', () => ({ useAuth: () => auth }));
vi.mock('../services/readinessService.js', () => ({ readinessService: { getReadiness: vi.fn(() => new Promise(() => {})) } }));

const { default: CareerReadinessPage } = await import('../pages/readiness/CareerReadinessPage.jsx');

const SRC = path.join(process.cwd(), 'src');
const read = (rel) => fs.readFileSync(path.join(SRC, rel), 'utf8');

afterEach(cleanup);

describe('app shell layout', () => {
  test('a page renders the sticky top bar first and its content below it (not under a fixed bar)', () => {
    render(<MemoryRouter><CareerReadinessPage /></MemoryRouter>);
    const bar = screen.getByTestId('top-bar');
    const main = document.querySelector('main');
    expect(bar.className).toMatch(/\bsticky\b/);
    expect(bar.className).toMatch(/\btop-0\b/);
    expect(bar.className).not.toMatch(/\bfixed\b/);
    expect(bar.className).toContain('h-[var(--topbar-height)]');
    // In document order the bar comes first and the content is not inside it.
    expect(bar.compareDocumentPosition(main) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(bar.contains(main)).toBe(false);
    expect(main.className).not.toMatch(/\bpt-(16|20|24)\b/);
  });

  test('one CSS variable for the bar height', () => {
    const css = read('index.css');
    expect(css).toMatch(/--topbar-height:\s*4rem/);
    expect(read('components/Navbar.jsx')).not.toMatch(/fixed top-0 right-0 left-0/);
  });

  test('no routed page compensates for the bar with its own top padding or a hard-coded offset', () => {
    const app = read('App.jsx');
    const pages = [...app.matchAll(/import \w+ from '\.\/(pages\/[^']+\.jsx)'/g)].map((m) => m[1]);
    expect(pages.length).toBeGreaterThan(20);
    const withNavbar = ['pages/interview/InterviewShell.jsx'];
    for (const page of [...pages, ...withNavbar]) {
      const source = read(page);
      if (!source.includes('<Navbar')) continue; // auth pages and the admin layout have no top bar
      expect(source, page).not.toMatch(/<main className="[^"]*\bpt-(16|20|24)\b/);
      expect(source, page).not.toMatch(/calc\(100vh - 4rem\)/);
      expect(source, page).not.toMatch(/\btop-(16|20)\b/);
    }
  });
});
