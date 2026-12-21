import React, { useEffect, useState } from 'react';
import { cvStatusLabel, cvStatusAdminTitle } from '../../constants/cvStatus.js';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext.jsx';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { adminService } from '../../services/adminService.js';
import { quickActions } from '../../components/admin/adminNav.js';
import { moduleStatuses } from './moduleStatus.js';
import {
  Users,
  FileText,
  CheckCircle,
  Github,
  RefreshCw,
  Activity,
  ArrowRight,
  AlertCircle,
  AlertTriangle,
  FilePlus2,
  Mic,
  ShieldCheck,
} from 'lucide-react';


function StatCard({ icon: Icon, label, value, color, sub, subTitle }) {
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 flex items-start gap-4">
      <div className={`w-11 h-11 rounded-lg flex items-center justify-center flex-shrink-0 ${color}`}>
        <Icon className="w-5 h-5 text-white" />
      </div>
      <div>
        <p className="text-2xl font-bold text-slate-800">
          {value === 'unavailable' ? <span className="text-base font-semibold text-amber-700" data-testid="tile-unavailable">Unavailable</span>
            : value ?? '—'}
        </p>
        <p className="text-sm text-slate-500 mt-0.5">{label}</p>
        {sub && <p className="text-xs text-slate-400 mt-1" title={subTitle}>{sub}</p>}
      </div>
    </div>
  );
}

// Errors in the last 24 hours across all services (links to Error Logs).
function ErrorSummaryCard({ data, failed, onOpen }) {
  const totals = data?.totals;
  const chips = [
    { key: 'critical', label: 'Critical', cls: 'bg-red-600 text-white' },
    { key: 'error', label: 'Errors', cls: 'bg-red-100 text-red-700' },
    { key: 'warning', label: 'Warnings', cls: 'bg-amber-100 text-amber-800' },
  ];
  return (
    <div className="bg-white rounded-xl border border-slate-200 p-5 mb-7" data-testid="error-summary-card">
      <div className="flex items-center justify-between flex-wrap gap-3">
        <div className="flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-slate-500" />
          <h3 className="font-semibold text-slate-800 text-sm">Errors in the last 24 hours</h3>
        </div>
        <button type="button" onClick={onOpen} className="flex items-center gap-1 text-sm font-medium text-indigo-600 hover:text-indigo-700">
          View error logs <ArrowRight className="w-4 h-4" />
        </button>
      </div>
      {failed ? (
        <p className="text-sm text-slate-400 mt-3">Error summary is unavailable right now.</p>
      ) : !totals ? (
        <div className="h-8 mt-3 bg-slate-100 rounded animate-pulse" />
      ) : (
        <div className="flex flex-wrap gap-3 mt-3">
          {chips.map(({ key, label, cls }) => (
            <span key={key} className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm font-semibold ${cls}`}>
              {totals[key]} {label}
            </span>
          ))}
        </div>
      )}
      {data?.partial && (
        <p className="text-xs text-amber-700 mt-3 flex items-center gap-1.5">
          <AlertCircle className="w-3.5 h-3.5" /> {data.notice || 'Some services could not be reached; counts are partial.'}
        </p>
      )}
    </div>
  );
}

const BADGES = {
  active: { text: 'Active', cls: 'bg-emerald-50 text-emerald-700', dot: 'bg-emerald-500' },
  degraded: { text: 'Degraded', cls: 'bg-amber-50 text-amber-800', dot: 'bg-amber-500' },
  unavailable: { text: 'Unavailable', cls: 'bg-red-50 text-red-700', dot: 'bg-red-500' },
  unknown: { text: 'Unknown', cls: 'bg-slate-100 text-slate-500', dot: 'bg-slate-400' },
};

// One module of the ten, with its live status from the health check; the reason shows on hover (and to screen readers).
function ModuleBadge({ module: m }) {
  const b = BADGES[m.status] || BADGES.unknown;
  return (
    <div className="flex items-center justify-between py-2 border-b border-slate-100 last:border-0" data-testid="module-row">
      <span className="text-sm text-slate-700">{m.n}. {m.name}</span>
      <span title={m.reason} aria-label={`${m.name}: ${b.text} — ${m.reason}`}
        className={`inline-flex items-center gap-1.5 text-xs font-medium px-2 py-0.5 rounded-full cursor-help ${b.cls}`}>
        <span className={`w-1.5 h-1.5 rounded-full ${b.dot}`} />
        {b.text}
      </span>
    </div>
  );
}

export default function AdminDashboardPage() {
  const { user } = useAuth();
  const navigate = useNavigate();

  const [summary, setSummary] = useState(null);
  const [health, setHealth] = useState({ loading: true, data: null });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [errorSummary, setErrorSummary] = useState(null);
  const [errorSummaryFailed, setErrorSummaryFailed] = useState(false);

  const greet = () => {
    const h = new Date().getHours();
    if (h < 12) return 'Good morning';
    if (h < 18) return 'Good afternoon';
    return 'Good evening';
  };

  const load = async (isRefresh = false) => {
    if (isRefresh) setRefreshing(true);
    else setLoading(true);
    setError(null);

    // Loaded separately so a log-summary problem never blocks the dashboard.
    setErrorSummaryFailed(false);
    adminService
      .getLogSummary()
      .then((data) => setErrorSummary(data))
      .catch(() => setErrorSummaryFailed(true));

    // Module status from the live health check, loaded separately (service pings can be slow; never blocks the page).
    adminService
      .getSystemHealth()
      .then((data) => setHealth({ loading: false, data }))
      .catch(() => setHealth({ loading: false, data: null }));

    try {
      const summaryData = await adminService.getSummary();
      setSummary(summaryData.summary);
    } catch (err) {
      setError(err?.response?.data?.message || 'Failed to load dashboard data');
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <AdminLayout title="Dashboard">
      {/* Welcome */}
      <div className="flex items-center justify-between mb-7">
        <div>
          <h2 className="text-xl font-semibold text-slate-800">
            {greet()}, {user?.name?.split(' ')[0]} 👋
          </h2>
          <p className="text-sm text-slate-500 mt-1">Here's what's happening in the system today.</p>
        </div>
        <button
          onClick={() => load(true)}
          disabled={refreshing}
          className="flex items-center gap-2 text-sm text-slate-500 hover:text-slate-700 border border-slate-200 bg-white px-3 py-2 rounded-lg transition-colors"
        >
          <RefreshCw className={`w-4 h-4 ${refreshing ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {error && (
        <div className="mb-6 flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          {error}
        </div>
      )}

      {/* KPI cards */}
      {loading ? (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-7">
          {[...Array(4)].map((_, i) => (
            <div key={i} className="bg-white rounded-xl border border-slate-200 p-5 h-24 animate-pulse">
              <div className="flex gap-4">
                <div className="w-11 h-11 bg-slate-200 rounded-lg" />
                <div className="flex-1 space-y-2 pt-1">
                  <div className="h-5 bg-slate-200 rounded w-12" />
                  <div className="h-3 bg-slate-100 rounded w-24" />
                </div>
              </div>
            </div>
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-2 xl:grid-cols-4 gap-4 mb-7">
          <StatCard
            icon={Users}
            label="Total Users"
            value={summary?.totalUsers}
            color="bg-indigo-600"
            sub={`${summary?.recentRegistrations ?? 0} new this month`}
          />
          <StatCard
            icon={FileText}
            label="CVs Uploaded"
            value={summary?.uploadedCVs}
            color="bg-violet-600"
          />
          {/* Read successfully (ready to review + confirmed); the confirmed part uses the shared CV status label. */}
          <StatCard
            icon={CheckCircle}
            label="CVs Read"
            value={summary?.parsedCVs}
            color="bg-emerald-600"
            sub={typeof summary?.confirmedCVs === 'number' ? `${summary.confirmedCVs} ${cvStatusLabel('verified', 'admin')}` : undefined}
            subTitle={cvStatusAdminTitle('verified')}
          />
          <StatCard
            icon={Github}
            label="GitHub Connected"
            value={summary?.githubConnected}
            color="bg-slate-700"
          />
          {/* FR12.1: generated CVs (Module 4), mock interviews (Module 8), skill quizzes (Module 7) */}
          <StatCard
            icon={FilePlus2}
            label="CVs Generated"
            value={summary?.cvsGenerated}
            color="bg-sky-600"
          />
          <StatCard
            icon={Mic}
            label="Interviews Conducted"
            value={summary?.interviewsConducted}
            color="bg-rose-600"
            sub={typeof summary?.interviewsTotal === 'number' ? `completed · ${summary.interviewsTotal} started` : undefined}
          />
          <StatCard
            icon={ShieldCheck}
            label="Quizzes Passed"
            value={summary?.quizzesPassed}
            color="bg-teal-600"
            sub={typeof summary?.quizzesTaken === 'number' ? `of ${summary.quizzesTaken} skill quizzes taken` : undefined}
          />
        </div>
      )}

      <ErrorSummaryCard data={errorSummary} failed={errorSummaryFailed} onOpen={() => navigate('/admin/logs')} />

      {/* Bottom section */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Module status */}
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <div className="flex items-center gap-2 mb-4">
            <Activity className="w-4 h-4 text-slate-500" />
            <h3 className="font-semibold text-slate-800 text-sm">Module Status</h3>
          </div>
          {!health.loading ? (
            moduleStatuses(health.data).map((m) => <ModuleBadge key={m.n} module={m} />)
          ) : (
            <div className="space-y-2">
              {[...Array(5)].map((_, i) => (
                <div key={i} className="h-7 bg-slate-100 rounded animate-pulse" />
              ))}
            </div>
          )}
        </div>

        {/* Quick actions */}
        <div className="bg-white rounded-xl border border-slate-200 p-5">
          <h3 className="font-semibold text-slate-800 text-sm mb-4">Quick Actions</h3>
          <div className="space-y-3" data-testid="quick-actions">
            {quickActions().map(({ label, to, icon: Icon, description }) => (
              <button
                key={to}
                type="button"
                onClick={() => navigate(to)}
                className="w-full flex items-center justify-between p-3 rounded-lg border border-slate-200 hover:border-indigo-300 hover:bg-indigo-50 transition-colors group"
              >
                <div className="flex items-center gap-3">
                  <div className="w-8 h-8 bg-indigo-100 rounded-lg flex items-center justify-center">
                    <Icon className="w-4 h-4 text-indigo-600" />
                  </div>
                  <div className="text-left">
                    <p className="text-sm font-medium text-slate-700">{label}</p>
                    <p className="text-xs text-slate-500">{description}</p>
                  </div>
                </div>
                <ArrowRight className="w-4 h-4 text-slate-400 group-hover:text-indigo-600 transition-colors" />
              </button>
            ))}
          </div>
        </div>
      </div>
    </AdminLayout>
  );
}
