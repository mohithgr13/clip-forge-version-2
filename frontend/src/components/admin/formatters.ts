export function formatDateTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  return d.toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatShortDate(iso?: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '—';
  return d.toLocaleDateString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function formatRelativeTime(iso?: string | null): string {
  if (!iso) return 'Never';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return 'Never';
  const diffSec = Math.round((Date.now() - d.getTime()) / 1000);
  if (diffSec < 60) return `${Math.max(1, diffSec)}s ago`;
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDays = Math.floor(diffHr / 24);
  if (diffDays < 30) return `${diffDays}d ago`;
  return formatShortDate(iso);
}

export function planBadgeClasses(plan?: string): string {
  const p = (plan || 'free').toLowerCase();
  if (p === 'business') return 'bg-[#12130e] text-[#d4fa4a] border-[#12130e]';
  if (p === 'pro') return 'bg-[#e9f8a6] text-[#355400] border-[#cce667]';
  return 'bg-[#ece7d8] text-[#45473c] border-[#141611]/10';
}

export function statusBadgeClasses(status?: string): string {
  return (status || 'active').toLowerCase() === 'suspended'
    ? 'bg-rose-100 text-rose-800 border-rose-200'
    : 'bg-emerald-100 text-emerald-800 border-emerald-200';
}

export function eventBadgeClasses(eventType?: string): string {
  const t = (eventType || '').toLowerCase();
  if (t === 'register') return 'bg-[#e9f8a6] text-[#355400] border-[#cce667]';
  if (t === 'login') return 'bg-emerald-100 text-emerald-800 border-emerald-200';
  if (t === 'logout') return 'bg-slate-200 text-slate-700 border-slate-300';
  if (t === 'login_blocked' || t === 'unauthorized_admin_attempt') {
    return 'bg-rose-100 text-rose-800 border-rose-200';
  }
  return 'bg-[#ece7d8] text-[#45473c] border-[#141611]/10';
}

export function getInitials(name?: string | null, email?: string | null): string {
  const clean = (name || '').trim();
  if (clean) {
    const parts = clean.split(/\s+/);
    return parts.length >= 2
      ? `${parts[0][0]}${parts[1][0]}`.toUpperCase()
      : clean.slice(0, 2).toUpperCase();
  }
  return (email || 'CF').slice(0, 2).toUpperCase();
}
