'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  Home,
  Scissors,
  PlaySquare,
  BarChart3,
  CreditCard,
  Settings,
  LogOut,
  ChevronLeft,
  ChevronRight,
  Crown,
  Sparkles,
  ArrowRight,
  Menu,
  X,
  User as UserIcon,
  Play,
  Coins,
  ShieldCheck,
} from 'lucide-react';
import { API_ORIGIN, pingActivity } from '@/lib/api';
import { useAuthStore } from '@/lib/store';

const aiStatusLabels = {
  checking: 'Checking AI setup',
  gemini: 'Gemini configured',
  openai: 'OpenAI configured',
  local: 'Local analysis',
  unavailable: 'AI status unavailable',
};

const baseNavItems = [
  { label: 'Home', href: '/dashboard', icon: Home },
  { label: 'Create Clips', href: '/upload', icon: Scissors },
  { label: 'My Clips', href: '/projects', icon: PlaySquare },
  { label: 'Analytics', href: '/dashboard#analytics', icon: BarChart3 },
  { label: 'Plans', href: '/pricing', icon: CreditCard },
  { label: 'Profile', href: '/profile', icon: UserIcon },
  { label: 'Settings', href: '/settings', icon: Settings },
];

export default function Sidebar() {
  const { user, logout, hydrate } = useAuthStore();
  const [collapsed, setCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [activePath, setActivePath] = useState('');
  const [aiStatus, setAiStatus] = useState<keyof typeof aiStatusLabels>('checking');

  useEffect(() => {
    const controller = new AbortController();
    const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(5000)]);

    async function checkAiStatus() {
      try {
        const response = await fetch(`${API_ORIGIN}/health`, { signal, cache: 'no-store' });
        if (!response.ok) throw new Error('Health check failed');

        const { ai_provider: provider } = await response.json();
        if (provider === 'gemini' || provider === 'openai') {
          setAiStatus(provider);
        } else {
          setAiStatus(provider === null ? 'local' : 'unavailable');
        }
      } catch {
        if (!controller.signal.aborted) setAiStatus('unavailable');
      }
    }

    void checkAiStatus();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    hydrate();
    if (typeof window !== 'undefined') {
      setActivePath(window.location.pathname + window.location.hash);
    }
  }, [hydrate]);

  useEffect(() => {
    if (!user?.id) return;
    let cancelled = false;
    const sendHeartbeat = () => {
      if (cancelled || typeof document === 'undefined' || document.visibilityState !== 'visible') {
        return;
      }
      pingActivity().catch(() => {});
    };
    sendHeartbeat();
    const timer = window.setInterval(sendHeartbeat, 120_000);
    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        sendHeartbeat();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user?.id]);

  const handleLogout = async () => {
    await logout();
  };

  const navItems = user?.role === 'admin'
    ? [...baseNavItems, { label: 'Admin Console', href: '/admin', icon: ShieldCheck }]
    : baseNavItems;

  const plan = (user?.plan || 'free').toLowerCase();
  const credits = user?.credits ?? user?.credits_remaining ?? 0;

  const isNavActive = (href: string) => {
    if (href === '/dashboard#analytics') {
      return activePath === '/dashboard#analytics';
    }
    if (href === '/dashboard') {
      return activePath === '/dashboard' || activePath === '/dashboard#' || activePath === '/';
    }
    return activePath.startsWith(href);
  };

  const aiConfigured = aiStatus === 'gemini' || aiStatus === 'openai';
  const aiStatusLabel = aiStatusLabels[aiStatus];

  const NavContent = ({ isMobile = false }: { isMobile?: boolean }) => (
    <>
      <div
        title={aiStatusLabel}
        className={`mx-3 flex items-center gap-2 rounded-xl border border-white/10 px-3 py-2 text-xs text-white/75 ${collapsed && !isMobile ? 'justify-center' : ''}`}
      >
        <span
          aria-hidden="true"
          className={`h-2 w-2 shrink-0 rounded-full ${aiConfigured ? 'bg-emerald-400' : 'bg-neutral-500'}`}
        />
        <span className={collapsed && !isMobile ? 'sr-only' : undefined}>{aiStatusLabel}</span>
      </div>
      <nav className="flex-1 py-4 px-3 space-y-1.5 overflow-y-auto">
        {navItems.map((item) => {
          const isActive = isNavActive(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => {
                setActivePath(item.href);
                if (isMobile) setMobileOpen(false);
              }}
              className={`flex items-center gap-3 px-3 py-2.5 rounded-2xl text-sm font-medium transition-all duration-200 relative group ${isActive
                ? 'bg-gradient-to-r from-[#d4fa4a] via-[#d4fa4a]/35 to-white/[0.06] text-white shadow-[0_6px_20px_-6px_rgba(212,250,74,0.35)]'
                : 'text-[#9a9c91] hover:text-white hover:bg-white/[0.06]'
                }`}
            >
              <span
                className={`w-7 h-7 rounded-xl flex items-center justify-center flex-shrink-0 transition-colors ${isActive
                  ? 'bg-[#11120e]/20 text-[#11120e]'
                  : 'text-[#8e9085] group-hover:text-white'
                  }`}
              >
                <item.icon className="w-4 h-4" />
              </span>
              {(!collapsed || isMobile) && (
                <span className={isActive ? 'font-semibold text-white' : ''}>{item.label}</span>
              )}

              {collapsed && !isMobile && (
                <div className="absolute left-full ml-3 px-2.5 py-1 bg-[#1b1d15] border border-white/10 text-white text-xs rounded-lg opacity-0 group-hover:opacity-100 pointer-events-none transition-opacity whitespace-nowrap z-50 shadow-xl">
                  {item.label}
                </div>
              )}
            </Link>
          );
        })}
      </nav>

      <div className="p-3.5 space-y-3 flex-shrink-0">
        {(!collapsed || isMobile) && (
          <div className="relative overflow-hidden rounded-2xl bg-[#1b1d15]/95 border border-white/10 p-4">
            <div className="pointer-events-none absolute -right-6 -top-6 h-20 w-20 rounded-full bg-[#d4fa4a]/20 blur-xl" />
            <div className="flex items-center gap-1.5 text-[#d4fa4a] mb-1.5">
              <Sparkles className="w-4 h-4" />
              <span className="text-[11px] font-semibold uppercase tracking-wider text-[#d4fa4a]/90">
                {plan === 'free' ? 'Pro Suite' : `${plan} Active`}
              </span>
            </div>
            <h4 className="text-sm font-bold text-white leading-snug">
              {plan === 'free' ? 'Upgrade to Pro' : 'ClipForge Studio Pro'}
            </h4>
            <p className="text-[11px] text-[#9a9c91] mt-1 leading-relaxed">
              {plan === 'free'
                ? 'Unlock 1080p watermark-free exports & higher limits.'
                : `${credits} credits available in your current cycle.`}
            </p>
            <Link
              href="/pricing"
              onClick={() => isMobile && setMobileOpen(false)}
              className="mt-3 w-full py-2 px-3 rounded-xl cf-lime-btn text-xs font-bold flex items-center justify-center gap-1.5"
            >
              {plan === 'free' ? 'Go Pro' : 'Manage Plan'}
              <ArrowRight className="w-3.5 h-3.5" />
            </Link>
          </div>
        )}

        <div className="pt-2 border-t border-white/10 flex items-center gap-2.5 px-1.5">
          {user ? (
            <>
              {user.avatar_url ? (
                <img
                  src={user.avatar_url}
                  alt={user.full_name || 'User'}
                  className="w-9 h-9 rounded-full object-cover ring-2 ring-[#d4fa4a]/40 flex-shrink-0"
                />
              ) : (
                <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#d4fa4a] to-[#87b818] text-[#11120e] flex items-center justify-center flex-shrink-0 font-bold text-xs">
                  {(user.full_name || user.email || 'U').charAt(0).toUpperCase()}
                </div>
              )}
              {(!collapsed || isMobile) && (
                <div className="flex-1 min-w-0">
                  <p className="text-xs font-semibold text-white truncate">
                    {user.full_name || user.email?.split('@')[0] || 'Creator'}
                  </p>
                  <div className="flex items-center gap-2 text-[10px] text-[#9a9c91]">
                    <span className="capitalize flex items-center gap-0.5">
                      <Crown className="w-2.5 h-2.5 text-[#d4fa4a]" />
                      {plan} Plan
                    </span>
                    <span>·</span>
                    <span className="flex items-center gap-0.5 text-[#d4fa4a]">
                      <Coins className="w-2.5 h-2.5" />
                      {credits}
                    </span>
                  </div>
                </div>
              )}
            </>
          ) : (
            (!collapsed || isMobile) && (
              <Link
                href="/login"
                className="flex-1 text-xs font-semibold text-[#d4fa4a] hover:underline py-1"
              >
                Sign in to account →
              </Link>
            )
          )}

          <button
            onClick={handleLogout}
            title="Logout"
            aria-label="Logout"
            className="p-2 rounded-xl text-[#9a9c91] hover:text-rose-400 hover:bg-rose-500/10 transition-colors flex-shrink-0"
          >
            <LogOut className="w-4 h-4" />
          </button>
        </div>
      </div>
    </>
  );

  return (
    <>
      {/* Mobile Header Trigger */}
      <div className="lg:hidden fixed top-3.5 left-3.5 z-40">
        <button
          onClick={() => setMobileOpen(true)}
          aria-label="Open menu"
          className="p-2.5 rounded-xl bg-[#11120e] border border-white/15 text-white shadow-lg"
        >
          <Menu className="w-5 h-5" />
        </button>
      </div>

      {mobileOpen && (
        <div className="lg:hidden fixed inset-0 z-50 flex">
          <div
            className="fixed inset-0 bg-black/70 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 w-64 max-w-[82vw] bg-[#11120e] text-white h-full flex flex-col border-r border-white/10">
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              <div className="absolute -left-16 bottom-24 h-64 w-64 rounded-full bg-[#d4fa4a]/10 blur-3xl" />
            </div>
            <div className="relative z-10 flex items-center justify-between px-5 py-4 border-b border-white/10">
              <Link href="/dashboard" className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[#d4fa4a] text-[#11120e] flex items-center justify-center shadow-md shadow-[#d4fa4a]/25">
                  <Play className="w-4 h-4 fill-current ml-0.5" />
                </div>
                <div>
                  <span className="text-base font-extrabold text-white tracking-tight block leading-none">
                    ClipForge
                  </span>
                  <span className="text-[10px] text-[#9a9c91]">Clip. Automate. Grow.</span>
                </div>
              </Link>
              <button
                onClick={() => setMobileOpen(false)}
                className="p-1.5 rounded-lg text-[#9a9c91] hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <div className="relative z-10 flex-1 flex flex-col min-h-0">
              <NavContent isMobile />
            </div>
          </aside>
        </div>
      )}

      {/* Desktop Obsidian Sidebar */}
      <aside
        className={`hidden lg:flex flex-col relative bg-[#11120e] text-white h-screen sticky top-0 transition-all duration-300 flex-shrink-0 overflow-hidden ${collapsed ? 'w-[84px]' : 'w-64'
          }`}
      >
        {/* Subtle organic olive-lime sidebar glow matching reference */}
        <div className="pointer-events-none absolute inset-0">
          <div className="absolute -left-12 top-16 h-48 w-48 rounded-full bg-[#d4fa4a]/10 blur-3xl" />
          <div className="absolute -left-16 bottom-28 h-64 w-64 rounded-full bg-[#a8cc26]/12 blur-3xl" />
        </div>

        <div className="relative z-10 flex items-center gap-2.5 px-5 pt-6 pb-4 flex-shrink-0">
          <Link href="/dashboard" className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-xl bg-[#d4fa4a] text-[#11120e] flex items-center justify-center flex-shrink-0 shadow-md shadow-[#d4fa4a]/25">
              <Play className="w-4 h-4 fill-current ml-0.5" />
            </div>
            {!collapsed && (
              <div className="min-w-0">
                <span className="text-lg font-extrabold text-white tracking-tight block leading-none">
                  ClipForge
                </span>
                <span className="text-[10px] text-[#8f9286] tracking-wide">
                  Clip. Automate. Grow.
                </span>
              </div>
            )}
          </Link>
          <button
            onClick={() => setCollapsed(!collapsed)}
            aria-label={collapsed ? 'Expand sidebar' : 'Collapse sidebar'}
            className={`ml-auto p-1.5 rounded-lg text-[#8f9286] hover:text-white hover:bg-white/10 transition-colors ${collapsed ? 'mx-auto ml-0' : ''
              }`}
          >
            {collapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
          </button>
        </div>

        <div className="relative z-10 flex-1 flex flex-col min-h-0">
          <NavContent />
        </div>
      </aside>
    </>
  );
}
