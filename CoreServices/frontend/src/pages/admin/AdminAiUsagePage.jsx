import React, { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, Cpu, RefreshCw } from 'lucide-react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { adminService } from '../../services/adminService.js';

// Module 10: AI usage per key profile — AIServices (default, assessment) and InterviewService (interview): today's
// requests vs the daily limit, this minute vs the per-minute limit, user-quota refusals today, and per-feature usage.
// A red banner when the daily limits are switched off (AI_LIMITS_ENABLED / INTERVIEW_LIMITS_ENABLED = false).
// The API never returns any key, and this page never shows one.

const SERVICES = [['ai', 'AIServices', 'AI_LIMITS_ENABLED'], ['interview', 'InterviewService', 'INTERVIEW_LIMITS_ENABLED']];
const n = (v) => (typeof v === 'number' ? v.toLocaleString('en-GB') : '—');

function UsageBar({ used, limit, label }) {
  const pct = typeof used === 'number' && limit ? Math.min(100, Math.round((100 * used) / limit)) : 0;
  const tone = pct >= 90 ? 'bg-red-500' : pct >= 70 ? 'bg-amber-500' : 'bg-indigo-500';
  return (
    <div className="space-y-1">
      <div className="flex justify-between text-xs text-slate-600"><span>{label}</span><span>{n(used)} / {n(limit)}</span></div>
      <div className="h-2 rounded-full bg-slate-100 overflow-hidden" role="progressbar" aria-label={label} aria-valuenow={pct}
        aria-valuemin={0} aria-valuemax={100}>
        <div className={`h-full ${tone}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function AdminAiUsagePage() {
  const [state, setState] = useState({ kind: 'loading' });

  const load = useCallback(async () => {
    setState((s) => (s.kind === 'ready' ? s : { kind: 'loading' }));
    try {
      setState({ kind: 'ready', data: await adminService.getAiUsage(7) });
    } catch (err) {
      setState({ kind: 'error', message: err?.response?.data?.message || 'Could not load AI usage.' });
    }
  }, []);
  useEffect(() => { load(); }, [load]);

  const data = state.data;
  const off = data ? SERVICES.filter(([key]) => data[key]?.dailyLimitsEnabled === false) : [];

  return (
    <AdminLayout title="AI Usage">
      <div className="flex items-center justify-between mb-5">
        <p className="text-sm text-slate-500">Requests per Gemini key profile. Daily counters reset at the US Pacific midnight (Google&apos;s reset).</p>
        <button type="button" onClick={load} className="flex items-center gap-2 text-sm text-slate-500 border border-slate-200 bg-white px-3 py-2 rounded-lg">
          <RefreshCw className="w-4 h-4" /> Refresh
        </button>
      </div>

      {off.length > 0 && (
        <div className="mb-5 rounded-lg border border-red-300 bg-red-600 text-white px-4 py-3 text-sm font-medium flex items-start gap-2"
          role="alert" data-testid="limits-off-banner">
          <AlertTriangle className="w-5 h-5 shrink-0" />
          <span>
            Daily AI limits are OFF in {off.map(([, name, flag]) => `${name} (${flag}=false)`).join(' and ')} — development only.
            Users are not limited per day; set it back to true (or remove it) before a demo or production.
          </span>
        </div>
      )}

      {state.kind === 'loading' && <p className="text-sm text-slate-500" role="status">Loading…</p>}
      {state.kind === 'error' && <p className="text-sm text-red-700" role="alert">{state.message}</p>}

      {state.kind === 'ready' && (
        <div className="space-y-6">
          {SERVICES.map(([key, name]) => {
            const svc = data[key];
            return (
              <section key={key} className="bg-white rounded-xl border border-slate-200 p-5 space-y-4" data-testid={`ai-usage-${key}`}>
                <h2 className="font-semibold text-slate-800 flex items-center gap-2"><Cpu className="w-4 h-4 text-slate-500" /> {name}</h2>
                {!svc?.available ? (
                  <p className="text-sm text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-3 py-2" data-testid={`ai-usage-${key}-unavailable`}>
                    {name} is unavailable right now; its usage cannot be shown.
                  </p>
                ) : (
                  <>
                    <div className="grid md:grid-cols-2 gap-4">
                      {svc.profiles.map((p) => (
                        <div key={p.profile} className="border border-slate-200 rounded-lg p-4 space-y-3" data-testid="key-profile">
                          <div className="flex items-center justify-between">
                            <span className="font-medium text-slate-800">{p.profile}</span>
                            <span className={`text-xs rounded-full px-2 py-0.5 ${p.enabled ? 'bg-emerald-50 text-emerald-700' : 'bg-slate-100 text-slate-500'}`}>
                              {p.enabled ? 'enabled' : p.keySet ? 'off' : 'no key set'}
                            </span>
                          </div>
                          <UsageBar label="Today" used={p.today.requests} limit={p.today.limit} />
                          <UsageBar label="This minute" used={p.minute.requests} limit={p.minute.limit} />
                          {p.model && <p className="text-xs text-slate-400">Model: {p.model}</p>}
                        </div>
                      ))}
                    </div>
                    <p className="text-xs text-slate-500" data-testid={`ai-usage-${key}-quota`}>
                      Per-user daily quota: {n(svc.userDailyQuota)} calls (resets at 12:00 AM Pakistan time) ·
                      refused today: {n(svc.userQuotaHitsToday)}
                    </p>
                    {svc.usage.length > 0 && (
                      <table className="w-full text-sm" data-testid={`ai-usage-${key}-features`}>
                        <thead><tr className="text-left text-xs text-slate-500 border-b">
                          <th className="py-1.5">Feature (last {data.days} days)</th><th>Calls</th><th>Cached</th><th>Errors</th><th>Tokens in / out</th><th>Mean latency</th>
                        </tr></thead>
                        <tbody>
                          {svc.usage.map((u) => (
                            <tr key={u.feature} className="border-b border-slate-100">
                              <td className="py-1.5 text-slate-700">{u.feature}</td><td>{n(u.calls)}</td><td>{n(u.cached)}</td>
                              <td>{n(u.errors)}</td><td>{n(u.inputTokens)} / {n(u.outputTokens)}</td><td>{n(u.meanLatencyMs)} ms</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    )}
                  </>
                )}
              </section>
            );
          })}
        </div>
      )}
    </AdminLayout>
  );
}
