import { useId } from 'react';
import { Link } from 'react-router-dom';
import { Trash2, Users } from 'lucide-react';
import { cn } from '../../lib/cn.js';

export const ISSUE_STEPS = ['Reported', 'AI Brief', 'Tender', 'Repair', 'Warranty Paid'];

export function getIssuePhase(cluster) {
  if (!cluster) return 0;
  if (cluster.status === 'closed' || cluster.milestones?.some(({ stage, status }) => stage === 'warranty_20' && status === 'released')) return 4;
  if (['in_progress', 'warranty_hold'].includes(cluster.status)) return 3;
  if (cluster.tender || cluster.status === 'tender_open') return 2;
  if (cluster.ai_brief?.summary) return 1;
  return 0;
}

export function getIssueStatusLabel(cluster, steps = ISSUE_STEPS) {
  return steps[getIssuePhase(cluster)] ?? steps[0];
}

const priorityTones = {
  high: 'border-[#ff4a1c]/40 bg-[#ff4a1c]/12 text-[#ff734d]',
  medium: 'border-amber-500/35 bg-amber-500/10 text-amber-300',
  low: 'border-emerald-500/35 bg-emerald-500/10 text-emerald-300',
};

const priorityLabels = {
  high: 'High',
  medium: 'Medium',
  low: 'Low',
};

/**
 * Glossy 3D black folder icon with chrome top-edge highlight and soft shadow.
 */
export function FolderIcon({ className }) {
  const uid = useId().replace(/:/g, '');
  const backGrad = `folder-back-${uid}`;
  const frontGrad = `folder-front-${uid}`;
  const chromeGrad = `folder-chrome-${uid}`;
  const sheenGrad = `folder-sheen-${uid}`;

  return (
    <svg
      viewBox="0 0 120 96"
      fill="none"
      aria-hidden="true"
      className={cn('h-auto w-full select-none drop-shadow-[0_14px_18px_rgba(0,0,0,0.65)]', className)}
    >
      <defs>
        <linearGradient id={backGrad} x1="10" y1="10" x2="105" y2="86" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2b2b33" />
          <stop offset="55%" stopColor="#16161b" />
          <stop offset="100%" stopColor="#09090b" />
        </linearGradient>
        <linearGradient id={frontGrad} x1="60" y1="24" x2="60" y2="88" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#2d2d35" />
          <stop offset="18%" stopColor="#1a1a20" />
          <stop offset="65%" stopColor="#0e0e12" />
          <stop offset="100%" stopColor="#050507" />
        </linearGradient>
        <linearGradient id={chromeGrad} x1="8" y1="26" x2="112" y2="26" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="rgba(255,255,255,0.12)" />
          <stop offset="22%" stopColor="rgba(255,255,255,0.75)" />
          <stop offset="50%" stopColor="rgba(255,255,255,0.92)" />
          <stop offset="78%" stopColor="rgba(255,255,255,0.55)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0.12)" />
        </linearGradient>
        <linearGradient id={sheenGrad} x1="16" y1="28" x2="72" y2="76" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="rgba(255,255,255,0.11)" />
          <stop offset="100%" stopColor="rgba(255,255,255,0)" />
        </linearGradient>
      </defs>

      {/* Back tab & body */}
      <path
        d="M12 18C12 13.5817 15.5817 10 20 10H43.1716C45.2933 10 47.3281 10.8429 48.8284 12.3431L54.4853 18H100C104.418 18 108 21.5817 108 26V76C108 81.5228 103.523 86 98 86H22C16.4772 86 12 81.5228 12 76V18Z"
        fill={`url(#${backGrad})`}
        stroke="#32323a"
        strokeWidth="1"
      />

      {/* Inner document edge */}
      <rect x="18" y="21" width="84" height="10" rx="2.5" fill="#23232a" stroke="#363640" strokeWidth="0.75" />
      <rect x="24" y="24" width="22" height="2" rx="1" fill="#ff4a1c" fillOpacity="0.85" />

      {/* Front 3D glossy flap */}
      <path
        d="M8 34C8 29.0294 12.0294 25 17 25H103C107.971 25 112 29.0294 112 34L107.6 77.6C107.09 82.37 103.06 86 98.26 86H21.74C16.94 86 12.91 82.37 12.4 77.6L8 34Z"
        fill={`url(#${frontGrad})`}
        stroke="#2a2a32"
        strokeWidth="1"
      />

      {/* Glossy diagonal sheen */}
      <path
        d="M11 33C11 29.6863 13.6863 27 17 27H74L48 84H21.5C17.4 84 13.95 80.9 13.5 76.8L11 33Z"
        fill={`url(#${sheenGrad})`}
      />

      {/* Chrome top-edge highlight */}
      <path
        d="M13 26.2H107"
        stroke={`url(#${chromeGrad})`}
        strokeWidth="1.5"
        strokeLinecap="round"
      />

      {/* Subtle bottom rim */}
      <path
        d="M22 84.5H98"
        stroke="rgba(255,255,255,0.08)"
        strokeWidth="1"
        strokeLinecap="round"
      />
    </svg>
  );
}

/**
 * Clickable issue folder card linking to /issues/:id.
 */
export function IssueFolder({ cluster, from = '/citizen', fromLabel = 'Citizen', wardLabel, priorityLabel, statusLabel, onDelete, deleting = false }) {
  const roadName = cluster.road_name || 'Reported road segment';
  const ward = wardLabel || cluster.ward_name || cluster.region_name || 'Ward unassigned';
  const priority = cluster.priority || 'medium';
  const pLabel = priorityLabel || priorityLabels[priority] || 'Medium';
  const sLabel = statusLabel || getIssueStatusLabel(cluster);
  const count = cluster.report_count ?? cluster.upvote_count ?? 1;

  return (
    <Link
      to={`/issues/${cluster.id}`}
      state={{ from, fromLabel, cluster }}
      data-cluster-id={cluster.id}
      aria-label={`${roadName}, ${ward}, ${pLabel} priority, ${sLabel}, ${count} ${count === 1 ? 'citizen' : 'citizens'} reported`}
      className={cn(
        'group relative flex flex-col rounded-[18px] border border-slate-200/80 bg-white/85 p-4 transition-all duration-200',
        'dark:border-[#26262b] dark:bg-[#141417]',
        'motion-safe:hover:-translate-y-1 hover:border-[#ff4a1c]/60 hover:shadow-[0_12px_30px_rgba(255,74,28,0.18)]',
        'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff4a1c] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0b0b0d]'
      )}
    >
      {/* Top row: issue code + citizen count badge + optional delete */}
      <div className="flex items-center justify-between gap-2">
        <span className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-[#8a8a93]">
          #{String(cluster.id).slice(0, 8)}
        </span>
        <div className="flex items-center gap-1.5">
          {onDelete && (
            <button
              type="button"
              disabled={deleting}
              aria-label={`Delete your complaint for ${roadName}`}
              title="Delete your complaint"
              onClick={(event) => {
                event.preventDefault();
                event.stopPropagation();
                onDelete();
              }}
              className="inline-flex size-6 items-center justify-center rounded-full border border-rose-500/35 bg-rose-500/12 text-rose-400 transition-colors hover:bg-rose-500 hover:text-white disabled:opacity-50"
            >
              <Trash2 size={11} aria-hidden="true" />
            </button>
          )}
          <span
            data-report-count={count}
            className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-100 px-2 py-0.5 font-mono text-[11px] font-semibold text-slate-800 dark:border-[#26262b] dark:bg-[#0b0b0d] dark:text-[#f2f2f2]"
          >
            <Users size={11} className="text-[#ff4a1c]" aria-hidden="true" />
            {count}
          </span>
        </div>
      </div>

      {/* Glossy 3D folder icon */}
      <div className="mx-auto my-4 w-32 transition-transform duration-200 motion-safe:group-hover:-translate-y-1 motion-safe:group-hover:drop-shadow-[0_10px_22px_rgba(255,74,28,0.28)]">
        <FolderIcon />
      </div>

      {/* Metadata under folder */}
      <div className="mt-auto space-y-2 border-t border-slate-200/70 pt-3 dark:border-[#26262b]">
        <h3 className="line-clamp-2 font-mono text-sm font-bold leading-snug text-ink dark:text-[#f2f2f2] group-hover:text-[#ff4a1c] transition-colors">
          {roadName}
        </h3>
        <p className="truncate font-mono text-[11px] uppercase tracking-[0.1em] text-slate-600 dark:text-[#8a8a93]">
          {ward}
        </p>
        <div className="flex flex-wrap items-center justify-between gap-1.5 pt-1">
          <span className={cn('inline-flex items-center rounded-full border px-2 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em]', priorityTones[priority] ?? priorityTones.medium)}>
            {pLabel}
          </span>
          <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.1em] text-slate-700 dark:text-[#f2f2f2]">
            <span className="size-1.5 rounded-full bg-[#ff4a1c]" aria-hidden="true" />
            {sLabel}
          </span>
        </div>
      </div>
    </Link>
  );
}
