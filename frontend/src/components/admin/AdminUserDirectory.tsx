'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  Search,
  RefreshCw,
  Shield,
  Ban,
  CheckCircle2,
  KeyRound,
  Plus,
  X,
  ArrowUpDown,
  Eye,
  Film,
  Scissors,
  Coins,
  LogOut,
} from 'lucide-react';
import {
  getAdminUsers,
  getAdminUserDetail,
  updateAdminUser,
  revokeAdminUserSessions,
  type AdminUserDetailResponse,
  type AdminUserRecord,
} from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import {
  eventBadgeClasses,
  formatDateTime,
  formatRelativeTime,
  formatShortDate,
  getInitials,
  planBadgeClasses,
  statusBadgeClasses,
} from './formatters';

export default function AdminUserDirectory({
  selectedUserId,
  onSelectUserId,
  onDataMutated,
}: {
  selectedUserId?: string | null;
  onSelectUserId?: (userId: string | null) => void;
  onDataMutated?: () => void;
}) {
  const { user: currentUser } = useAuthStore();
  const [users, setUsers] = useState<AdminUserRecord[]>([]);
  const [total, setTotal] = useState(0);
  const [summary, setSummary] = useState({
    active: 0,
    suspended: 0,
    currently_active: 0,
    admins: 0,
  });
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [planFilter, setPlanFilter] = useState('all');
  const [roleFilter, setRoleFilter] = useState('all');
  const [sortBy, setSortBy] = useState('created_at');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  const [localSelectedId, setLocalSelectedId] = useState<string | null>(null);
  const activeDetailId = selectedUserId !== undefined ? selectedUserId : localSelectedId;
  const setActiveDetailId = (id: string | null) => {
    setLocalSelectedId(id);
    if (onSelectUserId) onSelectUserId(id);
  };

  const [detail, setDetail] = useState<AdminUserDetailResponse | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [savingUserId, setSavingUserId] = useState<string | null>(null);
  const [creditInput, setCreditInput] = useState('50');

  const loadUsers = useCallback(async () => {
    setLoading(true);
    setErrorMsg(null);
    try {
      const res = await getAdminUsers({
        search: search.trim() || undefined,
        status: statusFilter,
        plan: planFilter,
        role: roleFilter,
        sort_by: sortBy,
        sort_dir: sortDir,
        limit: 200,
      });
      setUsers(res.users);
      setTotal(res.total);
      setSummary(res.summary);
    } catch (err: unknown) {
      const detailText =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Failed to load users';
      setErrorMsg(detailText);
    } finally {
      setLoading(false);
    }
  }, [search, statusFilter, planFilter, roleFilter, sortBy, sortDir]);

  useEffect(() => {
    const t = window.setTimeout(() => {
      loadUsers();
    }, 180);
    return () => window.clearTimeout(t);
  }, [loadUsers]);

  const loadDetail = useCallback(async (uid: string) => {
    setDetailLoading(true);
    try {
      const res = await getAdminUserDetail(uid);
      setDetail(res);
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Unable to load user telemetry';
      setErrorMsg(msg);
    } finally {
      setDetailLoading(false);
    }
  }, []);

  useEffect(() => {
    if (activeDetailId) {
      loadDetail(activeDetailId);
    } else {
      setDetail(null);
    }
  }, [activeDetailId, loadDetail]);

  const handleSortHeader = (col: string) => {
    if (sortBy === col) {
      setSortDir((prev) => (prev === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortBy(col);
      setSortDir('desc');
    }
  };

  const applyMutation = async (
    targetId: string,
    payload: Parameters<typeof updateAdminUser>[1],
    successLabel: string
  ) => {
    setSavingUserId(targetId);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      await updateAdminUser(targetId, payload);
      setActionMsg(successLabel);
      await loadUsers();
      if (activeDetailId === targetId) {
        await loadDetail(targetId);
      }
      if (onDataMutated) onDataMutated();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Action failed';
      setErrorMsg(msg);
    } finally {
      setSavingUserId(null);
    }
  };

  const handleRevokeSessions = async (targetId: string) => {
    setSavingUserId(targetId);
    setErrorMsg(null);
    setActionMsg(null);
    try {
      const res = await revokeAdminUserSessions(targetId);
      setActionMsg(res.message);
      await loadUsers();
      if (activeDetailId === targetId) {
        await loadDetail(targetId);
      }
      if (onDataMutated) onDataMutated();
    } catch (err: unknown) {
      const msg =
        (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
        'Failed to revoke sessions';
      setErrorMsg(msg);
    } finally {
      setSavingUserId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Filter & Summary Bar */}
      <div className="cf-card rounded-3xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
            <span className="px-3 py-1.5 rounded-full bg-[#141611] text-[#d4fa4a]">
              {total} Shown
            </span>
            <span className="px-3 py-1.5 rounded-full bg-emerald-100 text-emerald-800">
              {summary.active} Active
            </span>
            <span className="px-3 py-1.5 rounded-full bg-rose-100 text-rose-800">
              {summary.suspended} Suspended
            </span>
            <span className="px-3 py-1.5 rounded-full bg-[#e9f8a6] text-[#355400]">
              {summary.currently_active} Online Now (5m)
            </span>
            <span className="px-3 py-1.5 rounded-full bg-[#ece7d8] text-[#45473c]">
              {summary.admins} Admin{summary.admins === 1 ? '' : 's'}
            </span>
          </div>

          <button
            type="button"
            onClick={loadUsers}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-2xl bg-[#ece7d8] hover:bg-[#e2dcc9] text-xs font-semibold text-[#141611] transition-colors self-start lg:self-auto"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh List
          </button>
        </div>

        <div className="mt-4 grid grid-cols-1 md:grid-cols-2 xl:grid-cols-6 gap-3">
          <div className="xl:col-span-2 relative">
            <Search className="w-4 h-4 text-[#6c6f60] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search user name or email..."
              className="w-full pl-10 pr-4 py-2.5 rounded-2xl bg-[#f4f0e4] border border-[#141611]/12 text-sm text-[#141611] placeholder:text-[#7c7f6f] focus:outline-none focus:ring-2 focus:ring-[#a6dc24]"
            />
          </div>

          <select
            value={statusFilter}
            onChange={(e) => setStatusFilter(e.target.value)}
            aria-label="Filter by status"
            className="px-3.5 py-2.5 rounded-2xl bg-[#f4f0e4] border border-[#141611]/12 text-sm text-[#141611] focus:outline-none focus:ring-2 focus:ring-[#a6dc24]"
          >
            <option value="all">All Statuses</option>
            <option value="active">Active</option>
            <option value="suspended">Suspended</option>
          </select>

          <select
            value={planFilter}
            onChange={(e) => setPlanFilter(e.target.value)}
            aria-label="Filter by plan"
            className="px-3.5 py-2.5 rounded-2xl bg-[#f4f0e4] border border-[#141611]/12 text-sm text-[#141611] focus:outline-none focus:ring-2 focus:ring-[#a6dc24]"
          >
            <option value="all">All Plans</option>
            <option value="free">Free</option>
            <option value="pro">Pro</option>
            <option value="business">Business</option>
          </select>

          <select
            value={roleFilter}
            onChange={(e) => setRoleFilter(e.target.value)}
            aria-label="Filter by role"
            className="px-3.5 py-2.5 rounded-2xl bg-[#f4f0e4] border border-[#141611]/12 text-sm text-[#141611] focus:outline-none focus:ring-2 focus:ring-[#a6dc24]"
          >
            <option value="all">All Roles</option>
            <option value="admin">Admins</option>
            <option value="user">Users</option>
          </select>

          <div className="flex items-center gap-2">
            <select
              value={sortBy}
              onChange={(e) => setSortBy(e.target.value)}
              aria-label="Sort field"
              className="flex-1 px-3 py-2.5 rounded-2xl bg-[#f4f0e4] border border-[#141611]/12 text-sm text-[#141611] focus:outline-none focus:ring-2 focus:ring-[#a6dc24]"
            >
              <option value="created_at">Sort: Registered</option>
              <option value="last_login_at">Sort: Last Login</option>
              <option value="last_active_at">Sort: Last Active</option>
              <option value="login_count">Sort: Login Count</option>
              <option value="full_name">Sort: Name</option>
              <option value="email">Sort: Email</option>
              <option value="plan">Sort: Plan</option>
              <option value="status">Sort: Status</option>
              <option value="clips_count">Sort: Clips</option>
            </select>
            <button
              type="button"
              onClick={() => setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'))}
              title={`Direction: ${sortDir.toUpperCase()}`}
              className="px-3 py-2.5 rounded-2xl bg-[#f4f0e4] border border-[#141611]/12 text-xs font-bold text-[#141611] hover:bg-[#e8e3d3]"
            >
              {sortDir === 'desc' ? 'DESC' : 'ASC'}
            </button>
          </div>
        </div>

        {errorMsg ? (
          <div className="mt-3 px-4 py-2.5 rounded-2xl bg-rose-100 border border-rose-200 text-rose-800 text-xs font-medium">
            {errorMsg}
          </div>
        ) : null}
        {actionMsg ? (
          <div className="mt-3 px-4 py-2.5 rounded-2xl bg-[#e9f8a6] border border-[#cce667] text-[#355400] text-xs font-medium flex items-center justify-between">
            <span>{actionMsg}</span>
            <button
              type="button"
              onClick={() => setActionMsg(null)}
              className="text-[#355400] hover:opacity-75"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        ) : null}
      </div>

      {/* User Management Table */}
      <div className="cf-card rounded-3xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#141611]/10 bg-[#f1ede1]/70 text-[11px] font-bold uppercase tracking-wider text-[#5f6253]">
                <th className="py-3.5 px-4">
                  <button
                    type="button"
                    onClick={() => handleSortHeader('full_name')}
                    className="inline-flex items-center gap-1 hover:text-[#141611]"
                  >
                    User <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-3">
                  <button
                    type="button"
                    onClick={() => handleSortHeader('created_at')}
                    className="inline-flex items-center gap-1 hover:text-[#141611]"
                  >
                    Registered <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-3">
                  <button
                    type="button"
                    onClick={() => handleSortHeader('last_login_at')}
                    className="inline-flex items-center gap-1 hover:text-[#141611]"
                  >
                    Last Login <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-3 text-center">
                  <button
                    type="button"
                    onClick={() => handleSortHeader('login_count')}
                    className="inline-flex items-center gap-1 hover:text-[#141611]"
                  >
                    Logins <ArrowUpDown className="w-3 h-3" />
                  </button>
                </th>
                <th className="py-3.5 px-3">Status</th>
                <th className="py-3.5 px-3">Plan & Role</th>
                <th className="py-3.5 px-3">Usage</th>
                <th className="py-3.5 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#141611]/8 text-sm">
              {loading && users.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#6c6f60]">
                    Loading registered users...
                  </td>
                </tr>
              ) : users.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-12 text-center text-[#6c6f60]">
                    No users matched your current search or filter criteria.
                  </td>
                </tr>
              ) : (
                users.map((u) => {
                  const isSelf = currentUser?.id === u.id;
                  const busy = savingUserId === u.id;
                  return (
                    <tr
                      key={u.id}
                      className="hover:bg-[#f4f0e4]/70 transition-colors"
                    >
                      <td className="py-3.5 px-4">
                        <div className="flex items-center gap-3">
                          <div className="relative flex-shrink-0 w-9 h-9 rounded-full bg-[#141611] text-[#d4fa4a] font-bold text-xs flex items-center justify-center">
                            {getInitials(u.full_name, u.email)}
                            {u.is_currently_active ? (
                              <span
                                title="Currently active (within last 5 min)"
                                className="absolute -bottom-0.5 -right-0.5 w-3 h-3 rounded-full bg-emerald-400 border-2 border-[#fcfaf5]"
                              />
                            ) : null}
                          </div>
                          <div className="min-w-0">
                            <div className="font-semibold text-[#141611] truncate flex items-center gap-1.5">
                              <span>{u.full_name || 'Unnamed User'}</span>
                              {isSelf ? (
                                <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-[#141611] text-[#d4fa4a]">
                                  YOU
                                </span>
                              ) : null}
                            </div>
                            <div className="text-xs text-[#6c6f60] truncate">
                              {u.email}
                            </div>
                          </div>
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-xs text-[#45473c] whitespace-nowrap">
                        <div>{formatShortDate(u.created_at)}</div>
                        <div className="text-[11px] text-[#7c7f6f]">
                          {formatRelativeTime(u.created_at)}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-xs text-[#45473c] whitespace-nowrap">
                        <div>{formatDateTime(u.last_login_at)}</div>
                        <div className="text-[11px] text-[#7c7f6f]">
                          Active {formatRelativeTime(u.last_active_at)}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-center">
                        <span className="inline-flex items-center justify-center min-w-[2rem] px-2 py-0.5 rounded-xl bg-[#ece7d8] text-xs font-bold text-[#141611]">
                          {u.login_count}
                        </span>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border capitalize ${statusBadgeClasses(
                              u.status
                            )}`}
                          >
                            {u.status}
                          </span>
                          {u.is_currently_active ? (
                            <span className="text-[10px] font-semibold text-emerald-700">
                              Online ({u.active_sessions} session
                              {u.active_sessions === 1 ? '' : 's'})
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 whitespace-nowrap">
                        <div className="flex items-center gap-1.5">
                          <span
                            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border capitalize ${planBadgeClasses(
                              u.plan
                            )}`}
                          >
                            {u.plan}
                          </span>
                          {u.role === 'admin' ? (
                            <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-200 inline-flex items-center gap-1">
                              <Shield className="w-2.5 h-2.5" /> Admin
                            </span>
                          ) : null}
                        </div>
                      </td>

                      <td className="py-3.5 px-3 text-xs text-[#45473c] whitespace-nowrap">
                        <div className="flex items-center gap-2.5">
                          <span title="Videos processed" className="inline-flex items-center gap-1">
                            <Film className="w-3 h-3 text-[#6c6f60]" /> {u.videos_count}
                          </span>
                          <span title="Clips generated" className="inline-flex items-center gap-1">
                            <Scissors className="w-3 h-3 text-[#6c6f60]" /> {u.clips_count}
                          </span>
                          <span title="Credits" className="inline-flex items-center gap-1">
                            <Coins className="w-3 h-3 text-[#6c6f60]" /> {u.credits}
                          </span>
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setActiveDetailId(u.id)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-[#ece7d8] hover:bg-[#ded8c6] text-xs font-semibold text-[#141611] transition-colors"
                          >
                            <Eye className="w-3.5 h-3.5" /> Inspect
                          </button>
                          {!isSelf ? (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() =>
                                applyMutation(
                                  u.id,
                                  {
                                    status:
                                      u.status === 'suspended' ? 'active' : 'suspended',
                                  },
                                  `${u.email} ${
                                    u.status === 'suspended' ? 'reactivated' : 'suspended'
                                  }`
                                )
                              }
                              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors disabled:opacity-50 ${
                                u.status === 'suspended'
                                  ? 'bg-emerald-100 hover:bg-emerald-200 text-emerald-800'
                                  : 'bg-rose-100 hover:bg-rose-200 text-rose-800'
                              }`}
                            >
                              {u.status === 'suspended' ? (
                                <>
                                  <CheckCircle2 className="w-3.5 h-3.5" /> Activate
                                </>
                              ) : (
                                <>
                                  <Ban className="w-3.5 h-3.5" /> Suspend
                                </>
                              )}
                            </button>
                          ) : null}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* User Inspector & Control Drawer */}
      {activeDetailId ? (
        <div className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex justify-end">
          <div className="w-full max-w-xl bg-[#faf7ef] h-full overflow-y-auto shadow-2xl border-l border-[#141611]/15 p-6 flex flex-col gap-5">
            <div className="flex items-start justify-between gap-4 border-b border-[#141611]/10 pb-4">
              <div>
                <h3 className="text-lg font-bold text-[#141611]">
                  User Telemetry & Controls
                </h3>
                <p className="text-xs text-[#6c6f60]">
                  Audit-logged admin management · Sensitive credentials never exposed
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActiveDetailId(null)}
                className="p-2 rounded-xl bg-[#ece7d8] hover:bg-[#e1dcc9] text-[#141611]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {detailLoading || !detail ? (
              <div className="py-12 text-center text-sm text-[#6c6f60]">
                Loading user activity record...
              </div>
            ) : (
              <>
                <div className="cf-dark-card text-white rounded-3xl p-5">
                  <div className="flex items-center gap-3.5">
                    <div className="w-12 h-12 rounded-full bg-[#d4fa4a] text-[#11120e] font-bold flex items-center justify-center">
                      {getInitials(detail.user.full_name, detail.user.email)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="font-bold text-base truncate">
                        {detail.user.full_name || 'Unnamed User'}
                      </div>
                      <div className="text-xs text-[#b8baa9] truncate">
                        {detail.user.email}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-semibold px-2.5 py-1 rounded-full border capitalize ${statusBadgeClasses(
                        detail.user.status
                      )}`}
                    >
                      {detail.user.status}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-3 mt-4 pt-4 border-t border-white/10 text-xs">
                    <div>
                      <div className="text-[#9ea091]">Logins</div>
                      <div className="font-bold text-base text-white">
                        {detail.user.login_count}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#9ea091]">Videos / Clips</div>
                      <div className="font-bold text-base text-white">
                        {detail.user.videos_count} / {detail.user.clips_count}
                      </div>
                    </div>
                    <div>
                      <div className="text-[#9ea091]">Credits</div>
                      <div className="font-bold text-base text-[#d4fa4a]">
                        {detail.user.credits}
                      </div>
                    </div>
                  </div>
                </div>

                {/* Admin Controls */}
                <div className="cf-subcard rounded-3xl p-4 space-y-4">
                  <div className="text-xs font-bold uppercase tracking-wider text-[#5f6253]">
                    Account Governance
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold text-[#45473c] mb-1">
                        Subscription Plan
                      </label>
                      <select
                        value={detail.user.plan}
                        disabled={savingUserId === detail.user.id}
                        onChange={(e) =>
                          applyMutation(
                            detail.user.id,
                            { plan: e.target.value },
                            `Updated ${detail.user.email} plan to ${e.target.value}`
                          )
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#141611]/12 text-sm font-medium text-[#141611]"
                      >
                        <option value="free">Free</option>
                        <option value="pro">Pro</option>
                        <option value="business">Business</option>
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-[#45473c] mb-1">
                        Platform Role
                      </label>
                      <select
                        value={detail.user.role}
                        disabled={
                          savingUserId === detail.user.id ||
                          currentUser?.id === detail.user.id
                        }
                        onChange={(e) =>
                          applyMutation(
                            detail.user.id,
                            { role: e.target.value as 'user' | 'admin' },
                            `Updated ${detail.user.email} role to ${e.target.value}`
                          )
                        }
                        className="w-full px-3 py-2 rounded-xl bg-white border border-[#141611]/12 text-sm font-medium text-[#141611] disabled:opacity-60"
                      >
                        <option value="user">User</option>
                        <option value="admin">Admin</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-xs font-semibold text-[#45473c] mb-1">
                      Grant Credits (+/-)
                    </label>
                    <div className="flex items-center gap-2">
                      <input
                        type="number"
                        value={creditInput}
                        onChange={(e) => setCreditInput(e.target.value)}
                        className="w-28 px-3 py-2 rounded-xl bg-white border border-[#141611]/12 text-sm text-[#141611]"
                      />
                      <button
                        type="button"
                        disabled={savingUserId === detail.user.id}
                        onClick={() => {
                          const delta = parseInt(creditInput, 10);
                          if (!Number.isNaN(delta) && delta !== 0) {
                            applyMutation(
                              detail.user.id,
                              { credits_delta: delta },
                              `Adjusted ${detail.user.email} credits by ${delta}`
                            );
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-[#141611] text-[#d4fa4a] text-xs font-semibold hover:opacity-90"
                      >
                        <Plus className="w-3.5 h-3.5" /> Apply Credits
                      </button>

                      {currentUser?.id !== detail.user.id ? (
                        <button
                          type="button"
                          disabled={savingUserId === detail.user.id}
                          onClick={() => handleRevokeSessions(detail.user.id)}
                          className="ml-auto inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-100 hover:bg-rose-200 text-rose-800 text-xs font-semibold"
                        >
                          <LogOut className="w-3.5 h-3.5" /> Revoke Sessions
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>

                {/* Auth Event Timeline */}
                <div>
                  <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-[#5f6253] mb-2.5">
                    <KeyRound className="w-3.5 h-3.5" /> Authentication & Session Events
                  </div>
                  <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
                    {detail.events.length === 0 ? (
                      <div className="cf-subcard rounded-2xl p-4 text-xs text-[#6c6f60]">
                        No real auth events logged since tracking was enabled.
                      </div>
                    ) : (
                      detail.events.map((ev) => (
                        <div
                          key={ev.id}
                          className="cf-subcard rounded-2xl p-3 flex items-center justify-between gap-3 text-xs"
                        >
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-2 py-0.5 rounded-full border font-semibold uppercase text-[10px] ${eventBadgeClasses(
                                ev.event_type
                              )}`}
                            >
                              {ev.event_type}
                            </span>
                            <span className="text-[#45473c] truncate">
                              {ev.details || ev.ip_address || 'Session activity'}
                            </span>
                          </div>
                          <span className="text-[#6c6f60] whitespace-nowrap">
                            {formatDateTime(ev.created_at)}
                          </span>
                        </div>
                      ))
                    )}
                  </div>
                </div>

                {/* Credit Ledger */}
                {detail.credit_transactions.length > 0 ? (
                  <div>
                    <div className="text-xs font-bold uppercase tracking-wider text-[#5f6253] mb-2.5">
                      Recent Credit Transactions
                    </div>
                    <div className="space-y-1.5">
                      {detail.credit_transactions.slice(0, 6).map((tx) => (
                        <div
                          key={tx.id}
                          className="cf-subcard rounded-xl px-3 py-2 flex items-center justify-between text-xs"
                        >
                          <span className="text-[#45473c] truncate">
                            {tx.description}
                          </span>
                          <span
                            className={`font-bold ${
                              tx.amount >= 0 ? 'text-emerald-700' : 'text-rose-700'
                            }`}
                          >
                            {tx.amount >= 0 ? `+${tx.amount}` : tx.amount}
                          </span>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : null}
              </>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
