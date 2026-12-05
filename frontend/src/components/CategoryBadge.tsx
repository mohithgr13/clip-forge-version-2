'use client';

import { ClipCategory } from '@/types';

const categoryConfig: Record<ClipCategory, { label: string; color: string }> = {
  thrilling: {
    label: 'Thrilling',
    color: 'bg-rose-500/15 text-rose-700 border-rose-500/25',
  },
  funny: {
    label: 'Funny',
    color: 'bg-amber-500/15 text-amber-800 border-amber-500/25',
  },
  emotional: {
    label: 'Emotional',
    color: 'bg-pink-500/15 text-pink-700 border-pink-500/25',
  },
  surprising: {
    label: 'Surprising',
    color: 'bg-orange-500/15 text-orange-800 border-orange-500/25',
  },
  informative: {
    label: 'Informative',
    color: 'bg-sky-500/15 text-sky-800 border-sky-500/25',
  },
  powerful: {
    label: 'Powerful',
    color: 'bg-emerald-500/15 text-emerald-800 border-emerald-500/25',
  },
  hook: {
    label: 'Hook',
    color: 'bg-[#d4fa4a]/40 text-[#233600] border-[#82b512]/35',
  },
};

interface CategoryBadgeProps {
  category: ClipCategory;
  className?: string;
}

export default function CategoryBadge({ category, className = '' }: CategoryBadgeProps) {
  const config = categoryConfig[category] || {
    label: category,
    color: 'bg-stone-500/15 text-stone-700 border-stone-500/25',
  };

  return (
    <span
      className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-semibold border ${config.color} ${className}`}
    >
      {config.label}
    </span>
  );
}
