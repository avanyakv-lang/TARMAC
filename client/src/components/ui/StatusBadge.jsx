import { cn } from '../../lib/cn.js';

const tones = {
  slate: 'bg-slate-100 text-slate-700 ring-slate-200',
  blue: 'bg-blue-500/[0.10] text-blue-800 ring-blue-500/20 dark:bg-blue-500/[0.15] dark:text-blue-300 dark:ring-blue-400/25',
  indigo: 'bg-indigo-500/[0.12] text-indigo-700 ring-indigo-500/20 dark:bg-indigo-500/[0.15] dark:text-indigo-300 dark:ring-indigo-400/25',
  amber: 'bg-amber-500/[0.14] text-amber-800 ring-amber-500/25 dark:bg-amber-500/[0.15] dark:text-amber-300 dark:ring-amber-400/25',
  emerald: 'bg-emerald-500/[0.12] text-emerald-700 ring-emerald-500/20 dark:bg-emerald-500/[0.15] dark:text-[#6ee7b7] dark:ring-emerald-400/25',
  rose: 'bg-rose-500/[0.12] text-rose-700 ring-rose-500/20 dark:bg-rose-500/[0.15] dark:text-rose-300 dark:ring-rose-400/25',
};

const statuses = {
  pending_review: ['Pending review', 'slate'],
  tender_open: ['Tender open', 'blue'],
  in_progress: ['In progress', 'indigo'],
  warranty_hold: ['Warranty hold', 'amber'],
  closed: ['Closed', 'emerald'],
  sla_escalated: ['SLA escalated', 'rose'],
  high_priority: ['High priority', 'rose'],
  medium_priority: ['Medium priority', 'amber'],
  dig_once: ['Dig-Once conflict', 'rose'],
  monsoon_buffer: ['Monsoon buffer', 'amber'],
  verified: ['Verified', 'emerald'],
  completed: ['Completed', 'emerald'],
  escrow_released: ['Escrow released', 'emerald'],
  agnes_active: ['Agnes AI active', 'indigo'],
};

/** @param {{status: keyof typeof statuses, className?: string}} props */
export function StatusBadge({ status, className }) {
  const [label, tone] = statuses[status] ?? statuses.pending_review;
  const isLive = ['tender_open', 'in_progress', 'sla_escalated', 'agnes_active'].includes(status);

  return (
    <span className={cn('inline-flex w-fit max-w-full items-center gap-2 rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset', tones[tone], className)}>
      <span className="relative flex size-1.5 shrink-0" aria-hidden="true">
        {isLive && <span className="absolute inset-0 rounded-full bg-current opacity-30 motion-safe:animate-ping" />}
        <span className="relative size-full rounded-full bg-current" />
      </span>
      {label}
    </span>
  );
}
