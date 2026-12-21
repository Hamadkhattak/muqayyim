import React, { useEffect, useState, useCallback } from 'react';
import AdminLayout from '../../components/admin/AdminLayout.jsx';
import { adminService } from '../../services/adminService.js';
import toast from 'react-hot-toast';
import {
  Search,
  ChevronLeft,
  ChevronRight,
  RefreshCw,
  Shield,
  UserCheck,
  UserX,
  Trash2,
  AlertCircle,
  Filter,
  Lock,
  Unlock,
  MailCheck,
  MailX,
  Send,
  BadgeCheck,
} from 'lucide-react';
import { cvStatusLabel, cvStatusAdminTitle } from '../../constants/cvStatus.js';
import UserProfileDialog from '../../components/admin/UserProfileDialog.jsx';

const ROLES = ['All', 'JobSeeker', 'Admin'];
const STATUSES = ['All', 'active', 'inactive'];
const VERIFICATION = [
  { value: 'All', label: 'All emails' },
  { value: 'true', label: 'Verified' },
  { value: 'false', label: 'Unverified' },
];

// How an email came to count as verified (verifiedVia).
const VERIFIED_VIA = {
  code: 'Verified with the emailed code',
  legacy: 'Legacy: account from before email verification',
  admin: 'Verified by an admin',
  seed: 'Seed: first admin account',
  reset: 'Verified by a password reset link',
};

// Email verified / not yet. Accounts without the field (not migrated yet) count as verified, like the server.
export function EmailBadge({ user }) {
  if (user.emailVerified === false) {
    return (
      <span
        data-testid="email-badge"
        className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-amber-100 text-amber-700"
        title="Waiting for the user to enter the emailed code"
      >
        <MailX className="w-3 h-3" />
        Unverified
      </span>
    );
  }
  return (
    <span
      data-testid="email-badge"
      className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700"
      title={VERIFIED_VIA[user.verifiedVia] || 'Legacy: account from before email verification (not migrated yet)'}
    >
      <MailCheck className="w-3 h-3" />
      Verified
    </span>
  );
}

const CV_STATUS_COLORS = {
  not_uploaded: 'bg-slate-100 text-slate-600',
  uploaded: 'bg-blue-100 text-blue-700',
  processing: 'bg-amber-100 text-amber-700',
  parsed: 'bg-sky-100 text-sky-700',
  verified: 'bg-emerald-100 text-emerald-700',
  failed: 'bg-red-100 text-red-700',
};

function RoleBadge({ role }) {
  return (
    <span
      className={`inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full ${
        role === 'Admin'
          ? 'bg-indigo-100 text-indigo-700'
          : 'bg-slate-100 text-slate-600'
      }`}
    >
      {role === 'Admin' && <Shield className="w-3 h-3" />}
      {role}
    </span>
  );
}

function StatusDot({ isActive }) {
  return (
    <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${isActive !== false ? 'text-emerald-600' : 'text-red-500'}`}>
      <span className={`w-1.5 h-1.5 rounded-full ${isActive !== false ? 'bg-emerald-500' : 'bg-red-500'}`} />
      {isActive !== false ? 'Active' : 'Inactive'}
    </span>
  );
}

// Temporary login lockout (too many failed attempts) — separate from Inactive.
function LockedBadge({ lockUntil }) {
  const until = lockUntil ? new Date(lockUntil) : null;
  return (
    <span
      className="inline-flex items-center gap-1 text-xs font-medium px-2 py-0.5 rounded-full bg-orange-100 text-orange-700"
      title={until ? `Locked until ${until.toLocaleTimeString()}` : 'Locked'}
    >
      <Lock className="w-3 h-3" />
      Locked
    </span>
  );
}

function UserInitials({ name }) {
  const initials = name
    ? name.split(' ').map((w) => w[0]).join('').toUpperCase().slice(0, 2)
    : '??';
  return (
    <div className="w-8 h-8 rounded-full bg-indigo-100 flex items-center justify-center flex-shrink-0">
      <span className="text-xs font-semibold text-indigo-700">{initials}</span>
    </div>
  );
}

export default function AdminUsersPage() {
  const [users, setUsers] = useState([]);
  const [pagination, setPagination] = useState({ total: 0, page: 1, limit: 15, pages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [actionLoading, setActionLoading] = useState(null); // userId being actioned

  // Filters
  const [search, setSearch] = useState('');
  const [roleFilter, setRoleFilter] = useState('All');
  const [statusFilter, setStatusFilter] = useState('All');
  const [verifiedFilter, setVerifiedFilter] = useState('All');
  const [searchInput, setSearchInput] = useState('');

  const fetchUsers = useCallback(
    async (page = 1) => {
      setLoading(true);
      setError(null);
      try {
        const params = { page, limit: 15 };
        if (search) params.search = search;
        if (roleFilter !== 'All') params.role = roleFilter;
        if (statusFilter !== 'All') params.status = statusFilter;
        if (verifiedFilter !== 'All') params.verified = verifiedFilter;

        const data = await adminService.getUsers(params);
        setUsers(data.data);
        setPagination(data.pagination);
      } catch (err) {
        setError(err?.response?.data?.message || 'Failed to load users');
      } finally {
        setLoading(false);
      }
    },
    [search, roleFilter, statusFilter, verifiedFilter]
  );

  useEffect(() => {
    fetchUsers(1);
  }, [fetchUsers]);

  // Account deletion: data in another service that could not be deleted yet (that service was down).
  const [pendingDeletions, setPendingDeletions] = useState(0);
  const [viewing, setViewing] = useState(null); // user id whose profile is shown (read-only)
  const [retrying, setRetrying] = useState(false);
  const loadPendingDeletions = useCallback(async () => {
    try {
      setPendingDeletions((await adminService.getPendingDeletions())?.count || 0);
    } catch {
      setPendingDeletions(0);
    }
  }, []);
  useEffect(() => { loadPendingDeletions(); }, [loadPendingDeletions]);
  const retryDeletions = async () => {
    setRetrying(true);
    try {
      const r = await adminService.retryPendingDeletions();
      if (r.stillPending) toast.error(`${r.stillPending} deletion(s) still pending — a service is still unreachable`);
      else toast.success('All pending deletions completed');
      setPendingDeletions(r.stillPending);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Retry failed');
    } finally {
      setRetrying(false);
    }
  };

  const handleSearch = (e) => {
    e.preventDefault();
    setSearch(searchInput);
  };

  const handleToggleStatus = async (user) => {
    const next = user.isActive === false ? true : false;
    setActionLoading(user._id);
    try {
      await adminService.toggleUserStatus(user._id, next);
      toast.success(`User ${next ? 'activated' : 'deactivated'}`);
      fetchUsers(pagination.page);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update status');
    } finally {
      setActionLoading(null);
    }
  };

  const handleUnlock = async (user) => {
    if (!window.confirm(`Unlock ${user.email}? They will be able to try signing in again immediately.`)) return;
    setActionLoading(user._id);
    try {
      await adminService.unlockUser(user._id);
      toast.success('User unlocked');
      fetchUsers(pagination.page);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to unlock user');
    } finally {
      setActionLoading(null);
    }
  };

  const handleResendCode = async (user) => {
    if (!window.confirm(`Send a new verification code to ${user.email}?`)) return;
    setActionLoading(user._id);
    try {
      await adminService.resendVerification(user._id);
      toast.success(`Verification code sent to ${user.email}`);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to send the code');
    } finally {
      setActionLoading(null);
    }
  };

  const handleMarkVerified = async (user) => {
    if (!window.confirm(`Mark ${user.email} as verified without a code? Only do this if you know the address is theirs.`)) return;
    setActionLoading(user._id);
    try {
      await adminService.verifyUserEmail(user._id);
      toast.success('Email marked as verified');
      fetchUsers(pagination.page);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to verify the email');
    } finally {
      setActionLoading(null);
    }
  };

  const handleRoleChange = async (user) => {
    const nextRole = user.role === 'Admin' ? 'JobSeeker' : 'Admin';
    if (!window.confirm(`Change ${user.name}'s role to ${nextRole}?`)) return;

    setActionLoading(user._id);
    try {
      await adminService.updateUserRole(user._id, nextRole);
      toast.success(`Role changed to ${nextRole}`);
      fetchUsers(pagination.page);
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to update role');
    } finally {
      setActionLoading(null);
    }
  };

  const handleDelete = async (user) => {
    if (!window.confirm(`Permanently delete ${user.name}? This cannot be undone.`)) return;

    setActionLoading(user._id);
    try {
      const result = await adminService.deleteUser(user._id);
      const failed = Object.entries(result?.cleanup || {}).filter(([, v]) => v !== 'done').map(([k]) => k);
      if (failed.length) toast.error(result.message || `User deleted; still to delete: ${failed.join(', ')}`);
      else toast.success('User deleted');
      fetchUsers(pagination.page);
      loadPendingDeletions();
    } catch (err) {
      toast.error(err?.response?.data?.message || 'Failed to delete user');
    } finally {
      setActionLoading(null);
    }
  };

  return (
    <AdminLayout title="User Management">
      {viewing && <UserProfileDialog userId={viewing} onClose={() => setViewing(null)} />}
      {pendingDeletions > 0 && (
        <div className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-amber-300 bg-amber-50 px-4 py-2.5 text-sm text-amber-900"
          role="status" data-testid="pending-deletions">
          <span>{pendingDeletions} deleted user(s) still have data in another service (it was unreachable).</span>
          <button type="button" onClick={retryDeletions} disabled={retrying}
            className="rounded-lg bg-amber-600 px-3 py-1.5 text-white text-xs font-medium hover:bg-amber-700 disabled:opacity-60">
            {retrying ? 'Retrying…' : 'Retry pending deletions'}
          </button>
        </div>
      )}
      {/* Toolbar */}
      <div className="flex flex-col sm:flex-row gap-3 mb-5">
        {/* Search */}
        <form onSubmit={handleSearch} className="flex gap-2 flex-1">
          <div className="relative flex-1 max-w-xs">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-slate-400 pointer-events-none" />
            <input
              type="text"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search by name or email…"
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500 focus:border-transparent"
            />
          </div>
          <button
            type="submit"
            className="px-3 py-2 bg-indigo-600 text-white text-sm rounded-lg hover:bg-indigo-700 transition-colors"
          >
            Search
          </button>
          {search && (
            <button
              type="button"
              onClick={() => { setSearch(''); setSearchInput(''); }}
              className="px-3 py-2 border border-slate-200 bg-white text-sm text-slate-600 rounded-lg hover:bg-slate-50 transition-colors"
            >
              Clear
            </button>
          )}
        </form>

        {/* Filters */}
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-slate-400" />
          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            className="text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {ROLES.map((r) => <option key={r}>{r}</option>)}
          </select>
          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            className="text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {STATUSES.map((s) => <option key={s}>{s}</option>)}
          </select>
          <select
            value={verifiedFilter}
            onChange={(e) => setVerifiedFilter(e.target.value)}
            aria-label="Email verification"
            className="text-sm border border-slate-200 rounded-lg px-3 py-2 bg-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
          >
            {VERIFICATION.map((v) => <option key={v.value} value={v.value}>{v.label}</option>)}
          </select>
          <button
            onClick={() => fetchUsers(pagination.page)}
            className="p-2 border border-slate-200 bg-white rounded-lg hover:bg-slate-50 text-slate-500 transition-colors"
            title="Refresh"
          >
            <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* Total count */}
      <p className="text-xs text-slate-500 mb-3">
        {pagination.total} user{pagination.total !== 1 ? 's' : ''} found
      </p>

      {error && (
        <div className="mb-4 flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 text-sm px-4 py-3 rounded-lg">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          {error}
        </div>
      )}

      {/* Table */}
      <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50">
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">User</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Role</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">CV Status</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Status</th>
                <th className="text-left px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Joined</th>
                <th className="text-right px-4 py-3 text-xs font-semibold text-slate-500 uppercase tracking-wide">Actions</th>
              </tr>
            </thead>
            <tbody>
              {loading ? (
                [...Array(6)].map((_, i) => (
                  <tr key={i} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-full bg-slate-200 animate-pulse" />
                        <div className="space-y-1.5">
                          <div className="h-3.5 bg-slate-200 rounded w-28 animate-pulse" />
                          <div className="h-3 bg-slate-100 rounded w-40 animate-pulse" />
                        </div>
                      </div>
                    </td>
                    {[...Array(4)].map((_, j) => (
                      <td key={j} className="px-4 py-3">
                        <div className="h-4 bg-slate-100 rounded w-16 animate-pulse" />
                      </td>
                    ))}
                    <td className="px-4 py-3">
                      <div className="h-4 bg-slate-100 rounded w-20 animate-pulse ml-auto" />
                    </td>
                  </tr>
                ))
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={6} className="text-center py-12 text-slate-500 text-sm">
                    No users found.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const busy = actionLoading === u._id;
                  return (
                    <tr key={u._id} className="border-b border-slate-100 last:border-0 hover:bg-slate-50 transition-colors">
                      {/* User */}
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-3">
                          <UserInitials name={u.name} />
                          <div>
                            <p className="font-medium text-slate-800">{u.name}</p>
                            <p className="text-xs text-slate-500">{u.email}</p>
                            <div className="mt-1"><EmailBadge user={u} /></div>
                          </div>
                        </div>
                      </td>

                      {/* Role */}
                      <td className="px-4 py-3">
                        <RoleBadge role={u.role} />
                      </td>

                      {/* CV Status */}
                      <td className="px-4 py-3">
                        <span
                          data-testid="cv-status"
                          title={cvStatusAdminTitle(u.cvStatus)}
                          className={`text-xs font-medium px-2 py-0.5 rounded-full ${CV_STATUS_COLORS[u.cvStatus] || 'bg-slate-100 text-slate-600'}`}
                        >
                          {cvStatusLabel(u.cvStatus, 'admin')}
                        </span>
                      </td>

                      {/* Active */}
                      <td className="px-4 py-3">
                        <div className="flex flex-col items-start gap-1">
                          <StatusDot isActive={u.isActive} />
                          {u.isLocked && <LockedBadge lockUntil={u.lockUntil} />}
                        </div>
                      </td>

                      {/* Joined */}
                      <td className="px-4 py-3 text-xs text-slate-500">
                        {new Date(u.createdAt).toLocaleDateString('en-US', {
                          year: 'numeric', month: 'short', day: 'numeric',
                        })}
                      </td>

                      {/* Actions */}
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-1">
                          {/* FR12.3: read-only profile view */}
                          <button
                            onClick={() => setViewing(u._id)}
                            title="View profile"
                            aria-label={`View profile of ${u.email}`}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-indigo-700 bg-indigo-50 hover:bg-indigo-100 transition-colors"
                          >
                            View
                          </button>
                          {/* Email verification (only while unverified) */}
                          {u.emailVerified === false && (
                            <>
                              <button
                                onClick={() => handleResendCode(u)}
                                disabled={busy}
                                title="Send a new verification code"
                                aria-label={`Resend code to ${u.email}`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-amber-700 bg-amber-50 hover:bg-amber-100 transition-colors disabled:opacity-40"
                              >
                                <Send className="w-3.5 h-3.5" />
                                Resend code
                              </button>
                              <button
                                onClick={() => handleMarkVerified(u)}
                                disabled={busy}
                                title="Mark the email as verified"
                                aria-label={`Mark ${u.email} verified`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-emerald-700 bg-emerald-50 hover:bg-emerald-100 transition-colors disabled:opacity-40"
                              >
                                <BadgeCheck className="w-3.5 h-3.5" />
                                Mark verified
                              </button>
                            </>
                          )}
                          {/* Unlock (only while temporarily locked) */}
                          {u.isLocked && (
                            <button
                              onClick={() => handleUnlock(u)}
                              disabled={busy}
                              title="Unlock account"
                              aria-label={`Unlock ${u.email}`}
                              className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-xs font-semibold text-orange-700 bg-orange-50 hover:bg-orange-100 transition-colors disabled:opacity-40"
                            >
                              <Unlock className="w-3.5 h-3.5" />
                              Unlock
                            </button>
                          )}

                          {/* Toggle active */}
                          <button
                            onClick={() => handleToggleStatus(u)}
                            disabled={busy}
                            title={u.isActive !== false ? 'Deactivate' : 'Activate'}
                            className={`p-1.5 rounded-lg transition-colors ${
                              u.isActive !== false
                                ? 'text-amber-500 hover:bg-amber-50'
                                : 'text-emerald-600 hover:bg-emerald-50'
                            } disabled:opacity-40`}
                          >
                            {u.isActive !== false ? (
                              <UserX className="w-4 h-4" />
                            ) : (
                              <UserCheck className="w-4 h-4" />
                            )}
                          </button>

                          {/* Toggle role */}
                          <button
                            onClick={() => handleRoleChange(u)}
                            disabled={busy}
                            title={u.role === 'Admin' ? 'Demote to JobSeeker' : 'Promote to Admin'}
                            className="p-1.5 rounded-lg text-indigo-500 hover:bg-indigo-50 transition-colors disabled:opacity-40"
                          >
                            <Shield className="w-4 h-4" />
                          </button>

                          {/* Delete */}
                          <button
                            onClick={() => handleDelete(u)}
                            disabled={busy}
                            title="Delete user"
                            className="p-1.5 rounded-lg text-red-400 hover:bg-red-50 transition-colors disabled:opacity-40"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        {/* Pagination */}
        {pagination.pages > 1 && (
          <div className="flex items-center justify-between px-4 py-3 border-t border-slate-200 bg-slate-50">
            <p className="text-xs text-slate-500">
              Page {pagination.page} of {pagination.pages} · {pagination.total} total
            </p>
            <div className="flex items-center gap-1">
              <button
                onClick={() => fetchUsers(pagination.page - 1)}
                disabled={pagination.page <= 1 || loading}
                className="p-1.5 rounded border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 disabled:opacity-40 transition-colors"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <button
                onClick={() => fetchUsers(pagination.page + 1)}
                disabled={pagination.page >= pagination.pages || loading}
                className="p-1.5 rounded border border-slate-200 bg-white text-slate-500 hover:bg-slate-100 disabled:opacity-40 transition-colors"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        )}
      </div>
    </AdminLayout>
  );
}
