'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import {
  Activity,
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  Clock,
  Film,
  KeyRound,
  Lock,
  RefreshCw,
  Scissors,
  ShieldAlert,
  ShieldCheck,
  TrendingUp,
  UserCheck,
  UserPlus,
  Users,
} from 'lucide-react';
import Sidebar from '@/components/Sidebar';
import {
  getAdminActivity,
  getAdminAnalytics,
  getAdminAuditLogs,
  getAdminOverview,
  getAdminPerformance,
  type AdminAnalyticsResponse,
  type AdminAuditLogItem,
  type AdminOverviewResponse,
  type AdminPerformanceResponse,
  type AuthActivityEvent,
} from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import {
  DailyTrendChart,
  KpiMetricCard,
  MonthlyActiveChart,
  PlanBreakdownCard,
} from './AdminCharts';
import AdminPerformancePanel from './AdminPerformancePanel';
import AdminUserDirectory from './AdminUserDirectory';
import {
  eventBadgeClasses,
  formatDateTime,
  formatRelativeTime,
  getInitials,
  planBadgeClasses,
} from './formatters';

export type AdminTabKey = 'overview' | 'users' | 'performance' | 'security';

function formatAuditDetails(details: AdminAuditLogItem['details']): string {
  if (!details) return '—';
  if (typeof details === 'string') return details;
  try {
    return JSON.stringify(details);
  } catch {
    return String(details);
  }
}

export default function AdminConsole({
  initialTab = 'overview',
}: {
  initialTab?: AdminTabKey;
}) {
  const router = useRouter();
  const { hydrate, user } = useAuthStore();

  const [tab, setTab] = useState<AdminTabKey>(initialTab);
  const [days, setDays] = useState<number>(30);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [accessDenied, setAccessDenied] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [overview, setOverview] = useState<AdminOverviewResponse | null>(null);
  const [analytics, setAnalytics] = useState<AdminAnalyticsResponse | null>(null);
  const [performance, setPerformance] = useState<AdminPerformanceResponse | null>(null);
  const [activityEvents, setActivityEvents] = useState<AuthActivityEvent[]>([]);
  const [auditLogs, setAuditLogs] = useState<AdminAuditLogItem[]>([]);
  const [selectedUserId, setSelectedUserId] = useState<string | null>(null);

  const fetchAdminData = useCallback(
    async (windowDays: number, isManualRefresh = false) => {
      if (isManualRefresh) {
        setRefreshing(true);
      } else {
        setLoading(true);
      }
      setErrorMsg(null);

      try {
        const [ov, an, perf, act, aud] = await Promise.all([
          getAdminOverview(),
          getAdminAnalytics(windowDays),
          getAdminPerformance(30),
          getAdminActivity(60),
          getAdminAuditLogs(60),
        ]);
        setOverview(ov);
        setAnalytics(an);
        setPerformance(perf);
        setActivityEvents(act.events);
        setAuditLogs(aud.logs);
        setAccessDenied(false);
      } catch (err: unknown) {
        const status = (err as { response?: { status?: number } })?.response?.status;
        if (status === 401) {
          localStorage.removeItem('clipforge_token');
          router.replace('/login');
          return;
        }
        if (status === 403) {
          setAccessDenied(true);
          return;
        }
        const msg =
          (err as { response?: { data?: { detail?: string } } })?.response?.data?.detail ||
          'Failed to load admin telemetry';
        setErrorMsg(msg);
      } finally {
        setLoading(false);
        setRefreshing(false);
      }
    },
    [router]
  );

  useEffect(() => {
    let active = true;
    const boot = async () => {
      await hydrate();
      if (!active) return;
      const token =
        typeof window !== 'undefined' ? localStorage.getItem('clipforge_token') : null;
      if (!token) {
        router.replace('/login');
        return;
      }
      await fetchAdminData(days, false);
    };
    boot();
    return () => {
      active = false;
    };
  }, [hydrate, router, fetchAdminData, days]);

  const kpis = overview?.kpis || analytics?.kpis;

  if (loading && !kpis && !accessDenied) {
    return (
      <div className="cf-app-shell">
        <Sidebar />
        <main className="cf-main-canvas p-6 lg:p-10 flex items-center justify-center">
          <div className="cf-card rounded-3xl px-8 py-10 text-center max-w-md">
            <ShieldCheck className="w-10 h-10 text-[#141611] mx-auto mb-3 animate-pulse" />
            <h2 className="text-lg font-bold text-[#141611]">
              Verifying Administrator Session
            </h2>
            <p className="text-xs text-[#6c6f60] mt-1">
              Checking backend role authorization and loading live telemetry...
            </p>
          </div>
        </main>
      </div>
    );
  }

  if (accessDenied) {
    return (
      <div className="cf-app-shell">
        <Sidebar />
        <main className="cf-main-canvas p-6 lg:p-10 flex items-center justify-center">
          <div className="cf-dark-card text-white rounded-3xl p-8 max-w-lg w-full text-center space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-rose-500/15 border border-rose-400/30 text-rose-300 flex items-center justify-center mx-auto">
              <Lock className="w-7 h-7" />
            </div>
            <h1 className="text-2xl font-bold">403 — Administrator Access Required</h1>
            <p className="text-sm text-[#c4c6b6]">
              Your account ({user?.email || 'authenticated user'}) does not have administrator
              privileges. Access to platform analytics, user governance, and audit logs is
              enforced on the server and unauthorized attempts are logged.
            </p>
            <div className="pt-2">
              <Link
                href="/dashboard"
                className="cf-lime-btn inline-flex items-center gap-2 px-5 py-2.5 rounded-2xl text-sm font-bold"
              >
                <ArrowLeft className="w-4 h-4" /> Return to Dashboard
              </Link>
            </div>
          </div>
        </main>
      </div>
    );
  }

  return (
    <div className="cf-app-shell">
      <Sidebar />

      <main className="cf-main-canvas p-4 sm:p-6 lg:p-8 overflow-x-hidden">
        <div className="max-w-7xl mx-auto space-y-6">
          {/* Executive Hero Header */}
          <div className="cf-dark-card text-white rounded-3xl p-6 sm:p-7">
            <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
              <div>
                <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#d4fa4a]/15 border border-[#d4fa4a]/30 text-[#d4fa4a] text-xs font-semibold mb-3">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Authorized Admin Console · Real-Time SQLite Telemetry
                </div>
                <h1 className="text-2xl sm:text-3xl font-bold tracking-tight">
                  ClipForge Platform Analytics & User Governance
                </h1>
                <p className="text-xs sm:text-sm text-[#b8baa9] mt-1.5 flex flex-wrap items-center gap-2">
                  <span className="inline-flex items-center gap-1.5 text-[#d4fa4a] font-medium">
                    <span className="w-2 h-2 rounded-full bg-[#d4fa4a] animate-pulse" />
                    Active User Definition:
                  </span>
                  <span>
                    {kpis?.active_definition ||
                      'Users with an unrevoked session active within the last 5 minutes'}
                  </span>
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {kpis?.generated_at ? (
                  <span className="text-xs text-[#9ea091] px-3 py-2 rounded-2xl bg-white/5 border border-white/10">
                    Updated {formatRelativeTime(kpis.generated_at)}
                  </span>
                ) : null}
                <button
                  type="button"
                  onClick={() => fetchAdminData(days, true)}
                  disabled={refreshing}
                  className="cf-lime-btn inline-flex items-center gap-2 px-4 py-2.5 rounded-2xl text-xs font-bold disabled:opacity-60"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${refreshing ? 'animate-spin' : ''}`} />
                  Refresh Telemetry
                </button>
              </div>
            </div>

            {/* Navigation Tabs */}
            <div className="mt-6 pt-5 border-t border-white/10 flex flex-wrap items-center justify-between gap-3">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setTab('overview')}
                  className={`px-4 py-2 rounded-2xl text-xs font-bold transition-colors ${
                    tab === 'overview'
                      ? 'bg-[#d4fa4a] text-[#11120e]'
                      : 'bg-white/5 text-[#c8cab9] hover:bg-white/10'
                  }`}
                >
                  Overview & Visual Analytics
                </button>
                <button
                  type="button"
                  onClick={() => setTab('users')}
                  className={`px-4 py-2 rounded-2xl text-xs font-bold transition-colors ${
                    tab === 'users'
                      ? 'bg-[#d4fa4a] text-[#11120e]'
                      : 'bg-white/5 text-[#c8cab9] hover:bg-white/10'
                  }`}
                >
                  User Management ({kpis?.total_users ?? 0})
                </button>
                <button
                  type="button"
                  onClick={() => setTab('performance')}
                  className={`px-4 py-2 rounded-2xl text-xs font-bold transition-colors ${
                    tab === 'performance'
                      ? 'bg-[#d4fa4a] text-[#11120e]'
                      : 'bg-white/5 text-[#c8cab9] hover:bg-white/10'
                  }`}
                >
                  Engine Performance
                </button>
                <button
                  type="button"
                  onClick={() => setTab('security')}
                  className={`px-4 py-2 rounded-2xl text-xs font-bold transition-colors ${
                    tab === 'security'
                      ? 'bg-[#d4fa4a] text-[#11120e]'
                      : 'bg-white/5 text-[#c8cab9] hover:bg-white/10'
                  }`}
                >
                  Activity & Audit Log
                </button>
              </div>

              <Link
                href={tab === 'users' ? '/admin' : '/admin/users'}
                className="text-xs text-[#b8baa9] hover:text-[#d4fa4a] underline underline-offset-4"
              >
                {tab === 'users' ? 'Direct link: /admin' : 'Direct link: /admin/users'}
              </Link>
            </div>
          </div>

          {errorMsg ? (
            <div className="rounded-2xl bg-rose-100 border border-rose-200 text-rose-800 px-4 py-3 text-sm font-medium">
              {errorMsg}
            </div>
          ) : null}

          {/* TAB 1: OVERVIEW & ANALYTICS */}
          {tab === 'overview' && kpis ? (
            <div className="space-y-6">
              {/* Primary 8 User & Session KPIs */}
              <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                <KpiMetricCard
                  label="Currently Active Users"
                  value={kpis.currently_active_users}
                  sublabel={`${kpis.active_sessions_count} active unrevoked session(s)`}
                  icon={Activity}
                  highlight
                  badge={`Live · ${kpis.active_window_minutes}m window`}
                />
                <KpiMetricCard
                  label="Total Registered Users"
                  value={kpis.total_users}
                  sublabel={`${kpis.admin_users} admin · ${kpis.suspended_users} suspended`}
                  icon={Users}
                />
                <KpiMetricCard
                  label="Users Who Logged In"
                  value={kpis.logged_in_users}
                  sublabel={`${kpis.total_logins} total recorded logins`}
                  icon={UserCheck}
                />
                <KpiMetricCard
                  label="Users Active Today"
                  value={kpis.active_today}
                  sublabel="Unique users with session or media activity today"
                  icon={Clock}
                />

                <KpiMetricCard
                  label="Active Last 7 Days"
                  value={kpis.active_7d}
                  sublabel="Rolling 7-day active user reach"
                  icon={CalendarDays}
                />
                <KpiMetricCard
                  label="Active Last 30 Days"
                  value={kpis.active_30d}
                  sublabel="Rolling 30-day active user base"
                  icon={CalendarDays}
                />
                <KpiMetricCard
                  label="New Registrations Today"
                  value={kpis.registrations_today}
                  sublabel="Accounts created since midnight local time"
                  icon={UserPlus}
                />
                <KpiMetricCard
                  label="New Registrations This Month"
                  value={kpis.registrations_this_month}
                  sublabel="Accounts created this calendar month"
                  icon={UserPlus}
                />
              </section>

              {/* SaaS Growth & Output Metrics */}
              <section className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <KpiMetricCard
                  label="User Growth (30d)"
                  value={`${kpis.user_growth_pct >= 0 ? '+' : ''}${kpis.user_growth_pct}%`}
                  sublabel={`${kpis.registrations_last_30d} new (last 30d) vs ${kpis.registrations_prev_30d} (prior 30d)`}
                  icon={TrendingUp}
                  badge={kpis.user_growth_pct >= 0 ? 'Growing' : 'Declining'}
                />
                <KpiMetricCard
                  label="Total Videos Processed"
                  value={kpis.total_videos_processed}
                  sublabel={`${kpis.completed_videos} completed processing jobs`}
                  icon={Film}
                />
                <KpiMetricCard
                  label="Total Clips Generated"
                  value={kpis.total_clips_generated}
                  sublabel="Persisted AI clips in database"
                  icon={Scissors}
                />
              </section>

              {/* Time-Series Analytics Charts */}
              {analytics ? (
                <section className="grid grid-cols-1 lg:grid-cols-5 gap-5">
                  <div className="lg:col-span-3">
                    <DailyTrendChart
                      data={analytics.daily_series}
                      days={days}
                      onDaysChange={(d) => setDays(d)}
                    />
                  </div>
                  <div className="lg:col-span-2">
                    <MonthlyActiveChart data={analytics.monthly_series} />
                  </div>
                </section>
              ) : null}

              {/* Plan Breakdown, Most Active Users & Live Telemetry */}
              {analytics ? (
                <section className="grid grid-cols-1 lg:grid-cols-3 gap-5">
                  <div className="space-y-5">
                    <PlanBreakdownCard
                      breakdown={analytics.plan_breakdown}
                      totalUsers={kpis.total_users}
                    />

                    <div className="cf-card rounded-3xl p-6">
                      <div className="flex items-center justify-between mb-4">
                        <h3 className="text-base font-bold text-[#141611]">
                          Latest Auth Events
                        </h3>
                        <button
                          type="button"
                          onClick={() => setTab('security')}
                          className="text-xs font-semibold text-[#555849] hover:text-[#141611] underline"
                        >
                          View All
                        </button>
                      </div>
                      <div className="space-y-2.5">
                        {activityEvents.slice(0, 5).map((ev) => (
                          <div
                            key={ev.id}
                            className="cf-subcard rounded-2xl px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <div className="min-w-0 flex items-center gap-2">
                              <span
                                className={`px-2 py-0.5 rounded-full border text-[10px] font-bold uppercase ${eventBadgeClasses(
                                  ev.event_type
                                )}`}
                              >
                                {ev.event_type}
                              </span>
                              <span className="truncate font-medium text-[#141611]">
                                {ev.email || ev.user_id || 'Unknown'}
                              </span>
                            </div>
                            <span className="text-[#6c6f60] whitespace-nowrap">
                              {formatRelativeTime(ev.created_at)}
                            </span>
                          </div>
                        ))}
                        {activityEvents.length === 0 ? (
                          <p className="text-xs text-[#6c6f60]">
                            No recent login/logout telemetry yet.
                          </p>
                        ) : null}
                      </div>
                    </div>
                  </div>

                  {/* Most Active Users Table */}
                  <div className="lg:col-span-2 cf-card rounded-3xl p-6">
                    <div className="flex items-center justify-between gap-4 mb-4">
                      <div>
                        <h3 className="text-lg font-bold text-[#141611]">
                          Most Active Users
                        </h3>
                        <p className="text-xs text-[#6c6f60]">
                          Ranked by real clips generated, videos processed, and total logins
                        </p>
                      </div>
                      <button
                        type="button"
                        onClick={() => setTab('users')}
                        className="px-3.5 py-2 rounded-2xl bg-[#141611] text-[#d4fa4a] text-xs font-bold hover:opacity-90"
                      >
                        Manage All Users
                      </button>
                    </div>

                    <div className="overflow-x-auto">
                      <table className="w-full text-left text-sm">
                        <thead>
                          <tr className="border-b border-[#141611]/10 text-[11px] font-bold uppercase tracking-wider text-[#5f6253]">
                            <th className="py-2.5 pr-3">User</th>
                            <th className="py-2.5 px-2">Plan</th>
                            <th className="py-2.5 px-2 text-center">Videos</th>
                            <th className="py-2.5 px-2 text-center">Clips</th>
                            <th className="py-2.5 px-2 text-center">Logins</th>
                            <th className="py-2.5 pl-2 text-right">Last Active</th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-[#141611]/8">
                          {analytics.most_active_users.map((u, idx) => (
                            <tr
                              key={u.id}
                              onClick={() => {
                                setSelectedUserId(u.id);
                                setTab('users');
                              }}
                              className="hover:bg-[#f4f0e4]/70 cursor-pointer transition-colors"
                            >
                              <td className="py-3 pr-3">
                                <div className="flex items-center gap-2.5">
                                  <span className="text-xs font-bold text-[#6c6f60] w-4">
                                    #{idx + 1}
                                  </span>
                                  <div className="relative w-8 h-8 rounded-full bg-[#141611] text-[#d4fa4a] text-xs font-bold flex items-center justify-center flex-shrink-0">
                                    {getInitials(u.full_name, u.email)}
                                    {u.is_currently_active ? (
                                      <span className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 rounded-full bg-emerald-400 border-2 border-[#fcfaf5]" />
                                    ) : null}
                                  </div>
                                  <div className="min-w-0">
                                    <div className="font-semibold text-[#141611] truncate">
                                      {u.full_name || 'Unnamed User'}
                                    </div>
                                    <div className="text-xs text-[#6c6f60] truncate">
                                      {u.email}
                                    </div>
                                  </div>
                                </div>
                              </td>
                              <td className="py-3 px-2">
                                <span
                                  className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full border capitalize ${planBadgeClasses(
                                    u.plan
                                  )}`}
                                >
                                  {u.plan}
                                </span>
                              </td>
                              <td className="py-3 px-2 text-center font-semibold">
                                {u.videos_count}
                              </td>
                              <td className="py-3 px-2 text-center font-semibold">
                                {u.clips_count}
                              </td>
                              <td className="py-3 px-2 text-center font-semibold">
                                {u.login_count}
                              </td>
                              <td className="py-3 pl-2 text-right text-xs text-[#555849] whitespace-nowrap">
                                {formatRelativeTime(u.last_active_at)}
                              </td>
                            </tr>
                          ))}
                          {analytics.most_active_users.length === 0 ? (
                            <tr>
                              <td colSpan={6} className="py-8 text-center text-xs text-[#6c6f60]">
                                No user records found yet.
                              </td>
                            </tr>
                          ) : null}
                        </tbody>
                      </table>
                    </div>
                  </div>
                </section>
              ) : null}
            </div>
          ) : null}

          {/* TAB 2: USER MANAGEMENT */}
          {tab === 'users' ? (
            <AdminUserDirectory
              selectedUserId={selectedUserId}
              onSelectUserId={setSelectedUserId}
              onDataMutated={() => fetchAdminData(days, true)}
            />
          ) : null}

          {/* TAB 3: PERFORMANCE METRICS */}
          {tab === 'performance' ? <AdminPerformancePanel data={performance} /> : null}

          {/* TAB 3: AUTH ACTIVITY & ADMIN AUDIT LOG */}
          {tab === 'security' ? (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <div className="cf-card rounded-3xl p-6">
                <div className="flex items-center gap-2.5 mb-4">
                  <div className="w-9 h-9 rounded-2xl bg-[#ebe6d7] flex items-center justify-center text-[#141611]">
                    <KeyRound className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#141611]">
                      Real User Authentication Activity
                    </h3>
                    <p className="text-xs text-[#6c6f60]">
                      Registrations, logins, logouts, heartbeats, and blocked logins
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                  {activityEvents.length === 0 ? (
                    <div className="cf-subcard rounded-2xl p-6 text-center text-xs text-[#6c6f60]">
                      No authentication events recorded yet.
                    </div>
                  ) : (
                    activityEvents.map((ev) => (
                      <div
                        key={ev.id}
                        className="cf-subcard rounded-2xl p-3.5 flex items-start justify-between gap-3 text-xs"
                      >
                        <div className="min-w-0 space-y-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              className={`px-2 py-0.5 rounded-full border font-bold uppercase text-[10px] ${eventBadgeClasses(
                                ev.event_type
                              )}`}
                            >
                              {ev.event_type}
                            </span>
                            <span className="font-semibold text-[#141611] truncate">
                              {ev.email || ev.user_id || 'Unknown User'}
                            </span>
                          </div>
                          <div className="text-[#5f6253] truncate">
                            IP: {ev.ip_address || '—'}
                            {ev.details ? ` · ${ev.details}` : ''}
                          </div>
                        </div>
                        <span className="text-[#6c6f60] whitespace-nowrap">
                          {formatDateTime(ev.created_at)}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              </div>

              <div className="cf-card rounded-3xl p-6">
                <div className="flex items-center gap-2.5 mb-4">
                  <div className="w-9 h-9 rounded-2xl bg-[#141611] flex items-center justify-center text-[#d4fa4a]">
                    <ShieldAlert className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-lg font-bold text-[#141611]">
                      Admin Security Audit Log
                    </h3>
                    <p className="text-xs text-[#6c6f60]">
                      Immutable record of governance actions and blocked unauthorized attempts
                    </p>
                  </div>
                </div>

                <div className="space-y-2.5 max-h-[540px] overflow-y-auto pr-1">
                  {auditLogs.length === 0 ? (
                    <div className="cf-subcard rounded-2xl p-6 text-center text-xs text-[#6c6f60] flex flex-col items-center gap-2">
                      <CheckCircle2 className="w-5 h-5 text-emerald-700" />
                      <span>
                        No admin mutations or unauthorized attempts logged yet.
                      </span>
                    </div>
                  ) : (
                    auditLogs.map((log) => (
                      <div
                        key={log.id}
                        className="cf-subcard rounded-2xl p-3.5 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-full border font-bold uppercase text-[10px] ${eventBadgeClasses(
                              log.action
                            )}`}
                          >
                            {log.action}
                          </span>
                          <span className="text-[#6c6f60] whitespace-nowrap">
                            {formatDateTime(log.created_at)}
                          </span>
                        </div>
                        <div className="text-[#141611]">
                          <strong>Actor:</strong> {log.admin_email || log.admin_user_id || '—'}
                          {log.target_email ? (
                            <>
                              {' '}
                              · <strong>Target:</strong> {log.target_email}
                            </>
                          ) : null}
                        </div>
                        <div className="font-mono text-[11px] bg-white/80 rounded-xl px-2.5 py-1.5 text-[#45473c] overflow-x-auto">
                          {formatAuditDetails(log.details)}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </div>
          ) : null}
        </div>
      </main>
    </div>
  );
}
