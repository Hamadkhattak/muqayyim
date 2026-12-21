import React from 'react';
import fs from 'fs';
import path from 'path';
import { afterEach, beforeAll, describe, expect, test, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';

// The shared interview history chart (Mock Interview page and Career Readiness page).

vi.mock('recharts', async (importOriginal) => {
  const actual = await importOriginal();
  return { ...actual, ResponsiveContainer: ({ children }) => React.cloneElement(children, { width: 640, height: 320 }) };
});
const {
  default: InterviewHistoryChart, HistoryTooltipContent, chartRows, karachiDateTime, pointsFromHistory, pointsFromSessions, trendNote,
} = await import('./InterviewHistoryChart.jsx');

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} };
});
afterEach(cleanup);

const WEB = 'curated:web-developer';
const DATA = 'curated:data-analyst';
const point = (id, completedAt, total, extra = {}) => ({ id, completedAt, roleId: WEB, roleTitle: 'Web Developer', difficulty: 'medium',
  mode: 'text', total, technical: total, communication: total, problemSolving: total, confidence: null, ...extra });
// Two interviews on the SAME day (4 Dec, 09:22 and 11:05 Karachi time) and one on another day.
const POINTS = [
  point('s3', '2026-12-05T05:00:00Z', 52, { roleId: DATA, roleTitle: 'Data Analyst', mode: 'video', confidence: 61 }),
  point('s1', '2026-12-04T04:22:00Z', 36),
  point('s2', '2026-12-04T06:05:00Z', 46, { difficulty: 'hard', mode: 'video', technical: 50, communication: 40, problemSolving: 44, confidence: 58 }),
];

function Where() {
  const loc = useLocation();
  return <div data-testid="where">{loc.pathname}</div>;
}
const renderChart = (props) => render(
  <MemoryRouter initialEntries={['/x']}>
    <Routes>
      <Route path="/x" element={<InterviewHistoryChart points={POINTS} {...props} />} />
      <Route path="*" element={<Where />} />
    </Routes>
  </MemoryRouter>,
);
const dotKeys = () => screen.getAllByTestId('history-dot').map((d) => d.getAttribute('data-key'));

describe('interview history chart', () => {
  test('x keys are sequence numbers, unique even for interviews on the same day, oldest first', () => {
    const rows = chartRows(POINTS);
    expect(rows.map((r) => [r.key, r.id, r.total])).toEqual([['#1', 's1', 36], ['#2', 's2', 46], ['#3', 's3', 52]]);
    expect(new Set(rows.map((r) => r.key)).size).toBe(3);
    renderChart();
    expect(dotKeys()).toEqual(['#1', '#2', '#3']); // one dot per interview, same-day ones included
  });

  test('the tooltip shows the hovered point\'s own values, date AND time in Karachi, career, mode (never a difficulty), N/A', () => {
    const rows = chartRows(POINTS);
    render(<HistoryTooltipContent active payload={[{ payload: rows[1] }]} />);
    const tip = screen.getByTestId('history-tooltip');
    expect(within(tip).getByTestId('tooltip-total').textContent).toBe('46'); // the point at 46, not its same-day neighbour (36)
    expect(tip.textContent).toContain('Interview #2 · 4 Dec 2026, 11:05');
    expect(tip.textContent).toContain('Web Developer · Video'); // the old session's stored 'hard' is not shown
    expect(tip.textContent).not.toMatch(/Hard/);
    expect(tip.textContent).toContain('Technical: 50');
    expect(tip.textContent).toContain('Communication: 40');
    expect(tip.textContent).toContain('Problem-Solving: 44');
    expect(tip.textContent).toContain('Confidence: 58');
    cleanup();
    render(<HistoryTooltipContent active payload={[{ payload: rows[0] }]} />);
    expect(screen.getByTestId('tooltip-total').textContent).toBe('36');
    expect(screen.getByTestId('history-tooltip').textContent).toContain('4 Dec 2026, 09:22');
    expect(screen.getByTestId('history-tooltip').textContent).toContain('Confidence: N/A');
    expect(karachiDateTime('2026-12-04T19:30:00Z')).toBe('5 Dec 2026, 00:30'); // the Karachi day, not UTC
  });

  test('clicking a point opens that interview\'s report', () => {
    renderChart();
    fireEvent.click(screen.getAllByTestId('history-dot')[1]);
    expect(screen.getByTestId('where').textContent).toBe('/interview/report/s2');
  });

  test('dropdown filter: All careers / each career (renumbered within the filter)', () => {
    renderChart({ careerFilter: 'select' });
    const select = screen.getByTestId('history-career-filter');
    expect([...select.options].map((o) => o.textContent)).toEqual(['All careers', 'Data Analyst', 'Web Developer']);
    fireEvent.change(select, { target: { value: WEB } });
    expect(dotKeys()).toEqual(['#1', '#2']);
    fireEvent.change(select, { target: { value: DATA } });
    expect(dotKeys()).toEqual(['#1']);
    expect(screen.queryByTestId('history-note')).toBeNull(); // one point: no trend note
  });

  test('toggle filter: the selected career only by default, "Show all careers" shows every interview', () => {
    renderChart({ careerFilter: 'toggle', roleId: WEB, roleTitle: 'Web Developer' });
    expect(dotKeys()).toEqual(['#1', '#2']);
    fireEvent.click(screen.getByTestId('history-show-all'));
    expect(dotKeys()).toEqual(['#1', '#2', '#3']);
    cleanup();
    renderChart({ careerFilter: 'toggle', roleId: 'curated:other', roleTitle: 'Other' });
    expect(screen.getByTestId('history-chart-empty').textContent).toBe('No completed mock interview for Other yet.');
  });

  test('a dashed average line and the note "Latest x · ±n vs previous"', () => {
    renderChart();
    const ref = document.querySelector('.recharts-reference-line line');
    expect(ref).toBeTruthy();
    expect(ref.getAttribute('stroke-dasharray')).toBe('6 4');
    expect(document.querySelector('svg').textContent).toContain('Avg 45'); // (36 + 46 + 52) / 3
    expect(screen.getByTestId('history-note').textContent).toBe('Latest 52 · +6 vs previous');
    expect(trendNote(chartRows([point('a', '2026-12-01T00:00:00Z', 60), point('b', '2026-12-02T00:00:00Z', 55)])))
      .toBe('Latest 55 · −5 vs previous');
    expect(document.querySelector('.recharts-line-curve').getAttribute('d')).not.toMatch(/C/); // straight (linear) lines
  });

  test('only completed interviews with a total are plotted; history items carry the session id', () => {
    const sessions = [
      { id: 'a', status: 'completed', completedAt: '2026-12-04T04:00:00Z', roleId: WEB, roleTitle: 'Web Developer', difficulty: 'easy',
        mode: 'text', overall: { total: 40, technical: 40, communication: 40, problemSolving: 40, confidence: null } },
      { id: 'b', status: 'abandoned', createdAt: '2026-12-04T05:00:00Z', overall: null },
      { id: 'c', status: 'in_progress', createdAt: '2026-12-04T06:00:00Z' },
      { id: 'd', status: 'completed', completedAt: '2026-12-04T07:00:00Z', overall: { total: null } },
    ];
    expect(pointsFromSessions(sessions).map((p) => p.id)).toEqual(['a']);
    expect(pointsFromSessions(sessions)[0]).not.toHaveProperty('difficulty');
    expect(pointsFromHistory([{ sessionId: 'x', completedAt: '2026-12-04T04:00:00Z', total: 50, technical: 50 }])[0].id).toBe('x');
  });

  test('both pages use the shared chart (no chart of their own)', () => {
    const src = (rel) => fs.readFileSync(path.join(process.cwd(), 'src', rel), 'utf8');
    for (const page of ['pages/interview/InterviewPage.jsx', 'pages/readiness/CareerReadinessPage.jsx']) {
      const s = src(page);
      expect(s, page).toContain("from '../../components/interview/InterviewHistoryChart.jsx'");
      expect(s, page).not.toMatch(/<LineChart/);
    }
  });
});
