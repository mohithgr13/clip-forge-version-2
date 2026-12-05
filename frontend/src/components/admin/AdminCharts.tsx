'use client';

import { useState } from 'react';
import type { ElementType } from 'react';
import type {
  AdminDailyPoint,
  AdminMonthlyPoint,
  AdminPlanBreakdownItem,
} from '@/lib/api';

export function KpiMetricCard({
  label,
  value,
  sublabel,
  icon: Icon,
  highlight = false,
  badge,
}: {
  label: string;
  value: string | number;
  sublabel: string;
  icon: ElementType;
  highlight?: boolean;
  badge?: string;
}) {
  return (
    <div
      className={`rounded-3xl p-5 transition-all duration-200 ${
        highlight
          ? 'cf-dark-card text-white'
          : 'cf-card text-[#141611] hover:shadow-md'
      }`}
    >
      <div className="flex items-start justify-between gap-3">
        <div
          className={`w-10 h-10 rounded-2xl flex items-center justify-center ${
            highlight
              ? 'bg-[#d4fa4a]/15 text-[#d4fa4a] border border-[#d4fa4a]/30'
              : 'bg-[#ebe6d7] text-[#141611] border border-[#141611]/10'
          }`}
        >
          <Icon className="w-5 h-5" />
        </div>
        {badge ? (
          <span
            className={`text-[11px] font-semibold px-2.5 py-0.5 rounded-full ${
              highlight
                ? 'bg-[#d4fa4a] text-[#11120e]'
                : 'bg-[#e9f8a6] text-[#355400]'
            }`}
          >
            {badge}
          </span>
        ) : null}
      </div>

      <div className="mt-4">
        <div
          className={`text-xs font-medium uppercase tracking-wider ${
            highlight ? 'text-[#b8baa9]' : 'text-[#5f6253]'
          }`}
        >
          {label}
        </div>
        <div className="mt-1.5 text-3xl font-bold tracking-tight">
          {value}
        </div>
        <div
          className={`mt-1 text-xs ${
            highlight ? 'text-[#9ea091]' : 'text-[#6c6f60]'
          }`}
        >
          {sublabel}
        </div>
      </div>
    </div>
  );
}

type DailyMetricKey = 'active_users' | 'registrations' | 'logins';

const DAILY_SERIES_META: Record<
  DailyMetricKey,
  { label: string; color: string; barBg: string; pillBg: string }
> = {
  active_users: {
    label: 'Daily Active Users',
    color: '#6ea800',
    barBg: 'bg-[#9fd81f]',
    pillBg: 'bg-[#e9f8a6] text-[#355400]',
  },
  registrations: {
    label: 'Daily Registrations',
    color: '#141611',
    barBg: 'bg-[#141611]',
    pillBg: 'bg-[#ece7d8] text-[#141611]',
  },
  logins: {
    label: 'Login Activity',
    color: '#3f7d20',
    barBg: 'bg-[#5c9e31]',
    pillBg: 'bg-emerald-100 text-emerald-800',
  },
};

export function DailyTrendChart({
  data,
  days,
  onDaysChange,
}: {
  data: AdminDailyPoint[];
  days: number;
  onDaysChange: (nextDays: number) => void;
}) {
  const [metric, setMetric] = useState<DailyMetricKey>('active_users');
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);

  const meta = DAILY_SERIES_META[metric];
  const values = data.map((d) => d[metric]);
  const maxVal = Math.max(...values, 1);
  const totalSum = values.reduce((acc, v) => acc + v, 0);
  const peakVal = Math.max(...values, 0);
  const hoveredPoint = hoveredIdx !== null ? data[hoveredIdx] : null;

  return (
    <div className="cf-card rounded-3xl p-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2.5">
            <h3 className="text-lg font-bold text-[#141611]">
              {meta.label}
            </h3>
            <span className={`text-xs font-semibold px-2.5 py-0.5 rounded-full ${meta.pillBg}`}>
              {totalSum} total ({days}d)
            </span>
          </div>
          <p className="text-xs text-[#6c6f60] mt-1">
            Real persisted timestamps from SQLite · Peak day: {peakVal}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-2xl bg-[#ede8d9] p-1 border border-[#141611]/10">
            {(Object.keys(DAILY_SERIES_META) as DailyMetricKey[]).map((key) => (
              <button
                key={key}
                type="button"
                onClick={() => setMetric(key)}
                className={`px-3 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  metric === key
                    ? 'bg-[#141611] text-[#d4fa4a]'
                    : 'text-[#555849] hover:text-[#141611]'
                }`}
              >
                {key === 'active_users'
                  ? 'DAU'
                  : key === 'registrations'
                  ? 'Registrations'
                  : 'Logins'}
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-2xl bg-[#ede8d9] p-1 border border-[#141611]/10">
            {[14, 30].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => onDaysChange(d)}
                className={`px-2.5 py-1.5 rounded-xl text-xs font-semibold transition-colors ${
                  days === d
                    ? 'bg-white text-[#141611] shadow-xs'
                    : 'text-[#555849] hover:text-[#141611]'
                }`}
              >
                {d}d
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Interactive Bar Chart grounded in actual DB day counts */}
      <div className="mt-6">
        <div className="h-52 flex items-end gap-1 sm:gap-1.5 px-2 pt-6 pb-2 rounded-2xl bg-[#f4f0e4] border border-[#141611]/8 relative">
          {hoveredPoint ? (
            <div className="absolute top-2.5 right-3 bg-[#12130e] text-white text-xs px-3 py-1.5 rounded-xl shadow-lg flex items-center gap-3 z-10">
              <span className="font-semibold text-[#d4fa4a]">{hoveredPoint.label}</span>
              <span>DAU: {hoveredPoint.active_users}</span>
              <span>Reg: {hoveredPoint.registrations}</span>
              <span>Logins: {hoveredPoint.logins}</span>
            </div>
          ) : null}

          {data.length === 0 ? (
            <div className="w-full h-full flex items-center justify-center text-sm text-[#6c6f60]">
              No activity recorded in this window yet.
            </div>
          ) : (
            data.map((point, idx) => {
              const val = point[metric];
              const pct = val > 0 ? Math.max(8, Math.round((val / maxVal) * 100)) : 2;
              const isHovered = hoveredIdx === idx;
              return (
                <div
                  key={point.date}
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  className="flex-1 h-full flex flex-col items-center justify-end group cursor-pointer"
                  title={`${point.label}: ${val}`}
                >
                  <div className="w-full flex-1 flex items-end justify-center">
                    <div
                      className={`w-full max-w-[18px] rounded-t-md transition-all duration-200 ${
                        val > 0 ? meta.barBg : 'bg-[#141611]/10'
                      } ${isHovered ? 'ring-2 ring-[#d4fa4a] brightness-110' : ''}`}
                      style={{ height: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })
          )}
        </div>

        {data.length > 0 ? (
          <div className="mt-2 flex items-center justify-between text-[11px] font-medium text-[#6c6f60] px-1">
            <span>{data[0]?.label}</span>
            <span>{data[Math.floor(data.length / 2)]?.label}</span>
            <span>{data[data.length - 1]?.label}</span>
          </div>
        ) : null}
      </div>
    </div>
  );
}

export function MonthlyActiveChart({
  data,
}: {
  data: AdminMonthlyPoint[];
}) {
  const maxMau = Math.max(...data.map((m) => m.active_users), 1);

  return (
    <div className="cf-card rounded-3xl p-6 flex flex-col justify-between">
      <div>
        <h3 className="text-lg font-bold text-[#141611]">
          Monthly Active Users (MAU)
        </h3>
        <p className="text-xs text-[#6c6f60] mt-1">
          Last 6 calendar months · Active users, signups, logins & output
        </p>
      </div>

      <div className="mt-5 space-y-3">
        {data.map((m) => {
          const widthPct = m.active_users > 0 ? Math.max(8, Math.round((m.active_users / maxMau) * 100)) : 0;
          return (
            <div key={m.month} className="cf-subcard rounded-2xl p-3">
              <div className="flex items-center justify-between text-xs mb-1.5">
                <span className="font-semibold text-[#141611]">{m.label}</span>
                <div className="flex items-center gap-3 text-[#555849]">
                  <span>
                    <strong className="text-[#141611]">{m.active_users}</strong> MAU
                  </span>
                  <span>
                    <strong className="text-[#141611]">{m.registrations}</strong> new
                  </span>
                  <span>
                    <strong className="text-[#141611]">{m.logins}</strong> logins
                  </span>
                  <span className="hidden sm:inline">
                    <strong className="text-[#141611]">{m.clips}</strong> clips
                  </span>
                </div>
              </div>
              <div className="h-2 w-full rounded-full bg-[#e4dfcf] overflow-hidden">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-[#a6dc24] to-[#d4fa4a] transition-all duration-300"
                  style={{ width: `${widthPct}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function PlanBreakdownCard({
  breakdown,
  totalUsers,
}: {
  breakdown: AdminPlanBreakdownItem[];
  totalUsers: number;
}) {
  const denom = Math.max(totalUsers, 1);
  return (
    <div className="cf-card rounded-3xl p-6">
      <h3 className="text-lg font-bold text-[#141611]">Subscription Mix</h3>
      <p className="text-xs text-[#6c6f60] mt-1">
        Distribution across plans from live user records
      </p>

      <div className="mt-5 space-y-3.5">
        {breakdown.map((item) => {
          const pct = Math.round((item.count / denom) * 100);
          return (
            <div key={item.plan}>
              <div className="flex items-center justify-between text-xs font-semibold mb-1.5">
                <span className="capitalize text-[#141611]">{item.plan} Plan</span>
                <span className="text-[#5f6253]">
                  {item.count} user{item.count === 1 ? '' : 's'} ({pct}%)
                </span>
              </div>
              <div className="h-2.5 w-full rounded-full bg-[#e9e4d5] overflow-hidden">
                <div
                  className={`h-full rounded-full ${
                    item.plan === 'business'
                      ? 'bg-[#141611]'
                      : item.plan === 'pro'
                      ? 'bg-[#8ec816]'
                      : 'bg-[#b7b3a2]'
                  }`}
                  style={{ width: `${Math.max(item.count > 0 ? 6 : 0, pct)}%` }}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
