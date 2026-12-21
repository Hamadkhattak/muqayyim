import React, { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from 'recharts';

// Interview history chart (Module 8 Mock Interview page, Module 9 Career Readiness page): completed interviews only,
// oldest first. The x-axis is the interview's sequence number (#1, #2, …): a unique key per interview, so two
// interviews on the same day are two points and the tooltip always belongs to the point under the cursor (the date
// is shown in the tooltip, never used as the category). Clicking a point opens that interview's report.

export const CATEGORIES = [
  { key: 'technical', label: 'Technical', colour: '#0284c7' },
  { key: 'communication', label: 'Communication', colour: '#059669' },
  { key: 'problemSolving', label: 'Problem-Solving', colour: '#d97706' },
  { key: 'confidence', label: 'Confidence', colour: '#db2777' },
];
const MODES = { text: 'Text', video: 'Video' };

const karachiFormat = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Karachi', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
});
/** "4 Dec 2026, 09:22" in Asia/Karachi time. */
export const karachiDateTime = (value) => {
  const d = value ? new Date(value) : null;
  return d && !Number.isNaN(d.getTime()) ? karachiFormat.format(d) : '';
};

const num = (v) => (typeof v === 'number' && Number.isFinite(v) ? v : null);

/** Mock Interview page: the session list → points (completed with a total only). */
export const pointsFromSessions = (sessions) => (sessions || [])
  .filter((s) => s.status === 'completed' && num(s.overall?.total) !== null)
  .map((s) => ({ id: s.id, completedAt: s.completedAt || s.createdAt, roleId: s.roleId, roleTitle: s.roleTitle,
    mode: s.mode, total: s.overall.total, technical: num(s.overall.technical),
    communication: num(s.overall.communication), problemSolving: num(s.overall.problemSolving),
    confidence: num(s.overall.confidence) }));

/** Career Readiness page: the interview summary history (completed only) → points. */
export const pointsFromHistory = (history) => (history || [])
  .filter((h) => num(h.total) !== null)
  .map((h) => ({ id: h.sessionId, completedAt: h.completedAt, roleId: h.roleId, roleTitle: h.roleTitle,
    mode: h.mode, total: h.total, technical: num(h.technical),
    communication: num(h.communication), problemSolving: num(h.problemSolving), confidence: num(h.confidence) }));

/** Chart rows, oldest first, each with a unique x key "#n". */
export const chartRows = (points) => [...points]
  .sort((a, b) => Date.parse(a.completedAt) - Date.parse(b.completedAt))
  .map((p, i) => ({ ...p, seq: i + 1, key: `#${i + 1}` }));

export const averageOf = (rows) => (rows.length ? rows.reduce((sum, r) => sum + r.total, 0) / rows.length : null);

/** "Latest 52 · +4 vs previous" (only with 2 or more points). */
export const trendNote = (rows) => {
  if (rows.length < 2) return null;
  const latest = rows[rows.length - 1].total;
  const diff = Math.round(latest - rows[rows.length - 2].total);
  return `Latest ${Math.round(latest)} · ${diff > 0 ? '+' : diff < 0 ? '−' : '±'}${Math.abs(diff)} vs previous`;
};

const scoreText = (v) => (v === null || v === undefined ? 'N/A' : String(Math.round(v)));

/** The tooltip of one interview (exported for tests: recharts only renders it on hover). */
export function HistoryTooltipContent({ active, payload }) {
  const p = active && payload?.length ? payload[0].payload : null;
  if (!p) return null;
  return (
    <div className="rounded-lg border border-slate-200 bg-white p-3 text-xs shadow-md space-y-1" data-testid="history-tooltip">
      <p className="font-semibold text-slate-900">Interview {p.key} · {karachiDateTime(p.completedAt)}</p>
      <p className="text-slate-600">
        {p.roleTitle || 'Interview'}
        {p.mode ? ` · ${MODES[p.mode] || p.mode}` : ''}
      </p>
      <p className="text-slate-900">Overall: <strong data-testid="tooltip-total">{scoreText(p.total)}</strong></p>
      <ul className="text-slate-600">
        {CATEGORIES.map((c) => <li key={c.key}>{c.label}: {scoreText(p[c.key])}</li>)}
      </ul>
      {p.id && <p className="text-indigo-600">Click to open the report</p>}
    </div>
  );
}

/**
 * props: points (pointsFromSessions / pointsFromHistory), careerFilter: 'select' (dropdown: All careers / each
 * career) | 'toggle' (the given roleId only, with "Show all careers") | 'none', roleId (for 'toggle'),
 * categoryToggles (lines for the four categories), height.
 */
export default function InterviewHistoryChart({ points, careerFilter = 'none', roleId = null, roleTitle = '', categoryToggles = false,
  height = 256 }) {
  const navigate = useNavigate();
  const [career, setCareer] = useState(''); // select: '' = all careers
  const [showAll, setShowAll] = useState(false); // toggle
  const [shown, setShown] = useState(() => new Set());

  const careers = useMemo(() => {
    const seen = new Map();
    for (const p of points) if (p.roleId && !seen.has(p.roleId)) seen.set(p.roleId, p.roleTitle || p.roleId);
    return [...seen].map(([id, title]) => ({ id, title }));
  }, [points]);

  const filtered = careerFilter === 'select' && career ? points.filter((p) => p.roleId === career)
    : careerFilter === 'toggle' && !showAll ? points.filter((p) => p.roleId === roleId)
      : points;
  const rows = chartRows(filtered);
  const average = averageOf(rows);
  const note = trendNote(rows);
  const open = (row) => { if (row?.id) navigate(`/interview/report/${row.id}`); };
  const toggle = (key) => setShown((s) => { const next = new Set(s); next.has(key) ? next.delete(key) : next.add(key); return next; });

  const renderDot = (props, colour) => {
    const { cx, cy, payload, index } = props;
    if (typeof cx !== 'number' || typeof cy !== 'number') return null;
    return (
      <circle key={`${payload.key}-${index}`} cx={cx} cy={cy} r={4} fill={colour} stroke="#fff" strokeWidth={1.5}
        style={{ cursor: payload.id ? 'pointer' : 'default' }} data-testid="history-dot" data-key={payload.key}
        role={payload.id ? 'link' : undefined} aria-label={`Interview ${payload.key}, overall ${payload.total}: open the report`}
        onClick={() => open(payload)} />
    );
  };

  return (
    <div className="space-y-3" data-testid="interview-history-chart">
      <div className="flex flex-wrap items-center gap-4 text-sm">
        {careerFilter === 'select' && careers.length > 0 && (
          <label className="flex items-center gap-2 text-slate-700">
            Career
            <select value={career} onChange={(e) => setCareer(e.target.value)} className="input-field py-1 text-sm w-auto"
              data-testid="history-career-filter">
              <option value="">All careers</option>
              {careers.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}
            </select>
          </label>
        )}
        {careerFilter === 'toggle' && (
          <label className="inline-flex items-center gap-2 text-slate-700">
            <input type="checkbox" checked={showAll} onChange={(e) => setShowAll(e.target.checked)} data-testid="history-show-all" />
            Show all careers
          </label>
        )}
        {categoryToggles && (
          <fieldset className="flex flex-wrap gap-3 text-xs">
            <legend className="sr-only">Show categories</legend>
            {CATEGORIES.map((c) => (
              <label key={c.key} className="inline-flex items-center gap-1">
                <input type="checkbox" checked={shown.has(c.key)} onChange={() => toggle(c.key)} /> {c.label}
              </label>
            ))}
          </fieldset>
        )}
      </div>
      {!rows.length ? (
        <p className="text-sm text-slate-500" data-testid="history-chart-empty">
          {careerFilter === 'toggle' ? `No completed mock interview for ${roleTitle || 'this career'} yet.` : 'No completed interviews for this career yet.'}
        </p>
      ) : (
        <>
          <div style={{ height }} data-testid="history-chart-plot">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={rows} margin={{ top: 8, right: 16, bottom: 0, left: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                <XAxis dataKey="key" type="category" allowDuplicatedCategory={false} tick={{ fontSize: 11 }} />
                <YAxis domain={[0, 100]} tick={{ fontSize: 11 }}
                  label={{ value: 'Score', angle: -90, position: 'insideLeft', style: { fontSize: 11, fill: '#64748b' } }} />
                <Tooltip content={<HistoryTooltipContent />} />
                {(categoryToggles && shown.size > 0) && <Legend />}
                {average !== null && (
                  <ReferenceLine y={average} stroke="#94a3b8" strokeDasharray="6 4" ifOverflow="extendDomain"
                    label={{ value: `Avg ${Math.round(average)}`, position: 'right', fontSize: 10, fill: '#64748b' }} />
                )}
                <Line type="linear" dataKey="total" name="Overall" stroke="#4f46e5" strokeWidth={2} isAnimationActive={false}
                  dot={(props) => renderDot(props, '#4f46e5')} activeDot={(props) => renderDot({ ...props, index: 'active' }, '#4338ca')} />
                {CATEGORIES.filter((c) => shown.has(c.key)).map((c) => (
                  <Line key={c.key} type="linear" dataKey={c.key} name={c.label} stroke={c.colour} isAnimationActive={false}
                    connectNulls dot={{ r: 3 }} />
                ))}
              </LineChart>
            </ResponsiveContainer>
          </div>
          {note && <p className="text-xs text-slate-500" data-testid="history-note">{note}</p>}
        </>
      )}
    </div>
  );
}
