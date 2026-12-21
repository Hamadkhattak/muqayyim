import React from 'react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// Module 9: the Dashboard's "Career readiness" card with a mocked readinessService.

vi.mock('../../services/readinessService.js', () => ({ readinessService: { getReadiness: vi.fn() } }));
const { readinessService } = await import('../../services/readinessService.js');
const { default: ReadinessCard } = await import('./ReadinessCard.jsx');

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}{loc.search}</div>;
}
const renderCard = () => render(
  <MemoryRouter initialEntries={['/dashboard']}>
    <Routes>
      <Route path="/dashboard" element={<><ReadinessCard /><div data-testid="other-card">Other card</div></>} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>,
);
const READY = {
  roles: [{ professionId: 'a', title: 'Data Analyst', readiness: 53, level: 'Developing' },
    { professionId: 'w', title: 'Web Developer', readiness: 58, level: 'Developing' }],
  closest: 'w', selectedRoleId: 'w',
  recommendations: [{ type: 'learn_skill', title: 'Learn Docker', reason: 'r', action: { label: 'Open learning path', path: '/learning-paths/p1' } }],
};

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe('Dashboard readiness card', () => {
  test('loading, then the closest career with %, level and the top next step', async () => {
    readinessService.getReadiness.mockResolvedValue(READY);
    renderCard();
    expect(screen.getByTestId('readiness-card-loading')).toBeTruthy();
    const card = await screen.findByTestId('readiness-card-ready');
    expect(card.textContent).toContain('Closest career');
    expect(card.textContent).toContain('Web Developer');
    expect(card.textContent).toContain('58%');
    expect(card.textContent).toContain('Developing');
    expect(card.textContent).toContain('Next step: Learn Docker');
    expect(within(screen.getByTestId('readiness-card')).getByRole('link', { name: /View readiness dashboard/ }).getAttribute('href'))
      .toBe('/career-readiness');
    fireEvent.click(within(card).getByRole('button', { name: /Open learning path/ }));
    expect(screen.getByTestId('where').textContent).toBe('/learning-paths/p1');
  });

  test('no selected careers → a link to Career Matches', async () => {
    readinessService.getReadiness.mockResolvedValue({ roles: [], closest: null, selectedRoleId: null, recommendations: [] });
    renderCard();
    const empty = await screen.findByTestId('readiness-card-empty');
    expect(within(empty).getByRole('link', { name: 'Open career matches' }).getAttribute('href')).toBe('/career-matches');
  });

  test('readiness null → "Can\'t calculate right now"', async () => {
    readinessService.getReadiness.mockResolvedValue({ ...READY, closest: null,
      roles: READY.roles.map((r) => ({ ...r, readiness: null, level: null })), recommendations: [] });
    renderCard();
    const card = await screen.findByTestId('readiness-card-ready');
    expect(card.textContent).toContain("Can't calculate right now");
    expect(card.textContent).toContain('Your career');
  });

  test('an error stays inside the card (other cards unaffected); Try again reloads', async () => {
    readinessService.getReadiness.mockRejectedValueOnce(new Error('down')).mockResolvedValueOnce(READY);
    renderCard();
    const error = await screen.findByTestId('readiness-card-error');
    expect(screen.getByTestId('other-card').textContent).toBe('Other card');
    fireEvent.click(within(error).getByRole('button', { name: /Try again/ }));
    expect(await screen.findByTestId('readiness-card-ready')).toBeTruthy();
    expect(readinessService.getReadiness).toHaveBeenCalledTimes(2);
  });
});
