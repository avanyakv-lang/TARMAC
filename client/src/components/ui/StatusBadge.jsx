import { cn } from '../../lib/cn.js';

const statuses = {
  pending_review: { label: 'Pending review', tone: 'border-slate-400/20 bg-slate-400/10 text-slate-300' },
  tender_open: { label: 'Tender open', tone: 'border-agnes-cyan/20 bg-agnes-cyan/10 text-cyan-200' },
  in_progress: { label: 'In progress', tone: 'border-agnes-indigo/25 bg-agnes-indigo/15 text-indigo-200' },
  warranty_hold: { label: 'Warranty hold', tone: 'border-traffic-amber/20 bg-traffic-amber/10 text-amber-200' },
  closed: { label: 'Closed', tone: 'border-signal-emerald/20 bg-signal-emerald/10 text-emerald-200' },
  sla_escalated: { label: 'SLA escalated', tone: 'border-hazard-crimson/25 bg-hazard-crimson/10 text-red-200' },
};

/** @param {{status: keyof typeof statuses, className?: string}} props */
export function StatusBadge({ status, className }) {
  const { label, tone } = statuses[status] ?? statuses.pending_review;

  return (
    <span className={cn('inline-flex items-center gap-2 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold', tone, className)}>
      <span className="relative flex size-1.5 shrink-0" aria-hidden="true">
        {status !== 'closed' && <span className="absolute inset-0 rounded-full bg-current opacity-50 motion-safe:animate-ping" />}
        <span className="relative size-full rounded-full bg-current" />
      </span>
      {label}
    </span>
  );
}
