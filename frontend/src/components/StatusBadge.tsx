'use client';

import { ProcessingStatus } from '@/types';

const statusConfig: Record<
  ProcessingStatus,
  { label: string; color: string; dotColor: string; isActive: boolean }
> = {
  pending: {
    label: 'Pending',
    color: 'bg-stone-500/15 text-stone-700 border-stone-500/25',
    dotColor: 'bg-stone-500',
    isActive: false,
  },
  uploading: {
    label: 'Uploading',
    color: 'bg-sky-500/15 text-sky-700 border-sky-500/25',
    dotColor: 'bg-sky-500',
    isActive: true,
  },
  downloading: {
    label: 'Downloading',
    color: 'bg-cyan-500/15 text-cyan-700 border-cyan-500/25',
    dotColor: 'bg-cyan-600',
    isActive: true,
  },
  extracting_audio: {
    label: 'Extracting Audio',
    color: 'bg-amber-500/15 text-amber-800 border-amber-500/25',
    dotColor: 'bg-amber-500',
    isActive: true,
  },
  transcribing: {
    label: 'Transcribing',
    color: 'bg-teal-500/15 text-teal-800 border-teal-500/25',
    dotColor: 'bg-teal-600',
    isActive: true,
  },
  analyzing: {
    label: 'Analyzing AI',
    color: 'bg-lime-500/20 text-lime-900 border-lime-600/30',
    dotColor: 'bg-lime-600',
    isActive: true,
  },
  generating_clips: {
    label: 'Generating Clips',
    color: 'bg-emerald-500/15 text-emerald-800 border-emerald-500/25',
    dotColor: 'bg-emerald-600',
    isActive: true,
  },
  rendering: {
    label: 'Rendering',
    color: 'bg-orange-500/15 text-orange-800 border-orange-500/25',
    dotColor: 'bg-orange-500',
    isActive: true,
  },
  completed: {
    label: 'Completed',
    color: 'bg-[#d4fa4a]/35 text-[#223500] border-[#82b512]/40',
    dotColor: 'bg-[#4f8f00]',
    isActive: false,
  },
  failed: {
    label: 'Failed',
    color: 'bg-rose-500/15 text-rose-700 border-rose-500/25',
    dotColor: 'bg-rose-600',
    isActive: false,
  },
};

interface StatusBadgeProps {
  status: ProcessingStatus;
  className?: string;
}

export default function StatusBadge({ status, className = '' }: StatusBadgeProps) {
  const config = statusConfig[status] || statusConfig.pending;

  return (
    <span
      className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-xs font-semibold border ${config.color} ${className}`}
    >
      <span className="relative flex h-2 w-2">
        {config.isActive && (
          <span
            className={`absolute inline-flex h-full w-full animate-ping rounded-full opacity-75 ${config.dotColor}`}
          />
        )}
        <span className={`relative inline-flex h-2 w-2 rounded-full ${config.dotColor}`} />
      </span>
      {config.label}
    </span>
  );
}
