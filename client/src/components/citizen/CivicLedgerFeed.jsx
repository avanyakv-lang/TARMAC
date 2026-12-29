import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { cn } from '../../lib/cn.js';
import { priorityLevels } from '../../i18n/translations.js';
import { GlowButton } from '../ui/GlowButton.jsx';
import { IssueFolder, getIssueStatusLabel } from '../ui/IssueFolder.jsx';

export function CivicLedgerFeed({ clusters, loading, failed, onRetry, t, compact, myReportsByCluster, onDeleteReport, deletingReportId }) {
  const [ward, setWard] = useState('');
  const [priority, setPriority] = useState('');
  const availableWards = [...new Set(clusters.map(({ region_name, ward_name }) => region_name || ward_name).filter(Boolean))].sort();
  const visible = clusters.filter(
    (item) => (!ward || (item.region_name || item.ward_name) === ward || item.neighborhood === ward) && (!priority || item.priority === priority)
  );

  return (
    <section id="citizen-repairs" tabIndex={-1} aria-labelledby="citizen-repairs-title" className="space-y-5">
      <div>
        <p className="eyebrow mb-1.5 text-[#ff4a1c]">01 · ISSUE FOLDERS</p>
        <h2 id="citizen-repairs-title" className="font-display text-[clamp(1.65rem,4vw,2.25rem)] font-normal leading-tight tracking-[-0.02em] text-ink dark:text-[#f2f2f2]">
          {t.ledger}
        </h2>
        <p className="mt-2 font-mono text-xs leading-6 text-slate-600 dark:text-[#8a8a93] sm:text-sm">{t.ledgerCopy}</p>
      </div>

      <div
        className="space-y-2.5 rounded-[18px] border border-slate-200/80 bg-white/80 p-3.5 dark:border-[#26262b] dark:bg-[#141417] sm:p-4"
        aria-label={t.filters}
      >
        <FilterRow
          title={t.ward}
          selected={ward}
          onSelect={setWard}
          options={availableWards.map((name) => [name, t.wards[name] ?? name])}
          t={t}
        />
        <FilterRow
          title={t.priority}
          selected={priority}
          onSelect={setPriority}
          options={priorityLevels.map((level) => [level, t.status[level]])}
          t={t}
        />
      </div>

      {failed && (
        <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-amber-500/35 bg-amber-500/10 p-3 font-mono text-xs font-semibold text-amber-900 dark:text-amber-300">
          <span>{t.feedError}</span>
          <GlowButton variant="secondary" onClick={onRetry}>{t.retry}</GlowButton>
        </div>
      )}
      {loading && !clusters.length && (
        <p role="status" className="rounded-[18px] border border-slate-200 bg-white px-5 py-6 font-mono text-sm font-semibold text-slate-600 dark:border-[#26262b] dark:bg-[#141417] dark:text-[#8a8a93]">
          {t.loading}
        </p>
      )}
      {!loading && !failed && !visible.length && (
        <p role="status" className="rounded-[18px] border border-slate-200 bg-white px-5 py-6 font-mono text-sm font-semibold text-slate-600 dark:border-[#26262b] dark:bg-[#141417] dark:text-[#8a8a93]">
          {t.noRepairs}
        </p>
      )}

      <div className={cn('grid gap-4', compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4')}>
        <AnimatePresence initial={false}>
          {visible.map((cluster) => {
            const myReport = myReportsByCluster?.[cluster.id];
            const canDelete = myReport && cluster.status === 'pending_review' && onDeleteReport;
            return (
              <motion.div
                key={cluster.id}
                layout="position"
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                className="min-w-0"
              >
                <IssueFolder
                  cluster={cluster}
                  from="/citizen"
                  fromLabel="Citizen"
                  wardLabel={t.wards[cluster.ward_name] ?? cluster.ward_name ?? t.unknownWard}
                  priorityLabel={t.status[cluster.priority]}
                  statusLabel={getIssueStatusLabel(cluster, t.steps)}
                  onDelete={canDelete ? () => onDeleteReport(myReport) : undefined}
                  deleting={canDelete && deletingReportId === myReport.id}
                />
              </motion.div>
            );
          })}
        </AnimatePresence>
      </div>

      <a href="https://www.openstreetmap.org/copyright" className="inline-block font-mono text-xs text-slate-600 underline dark:text-[#8a8a93]">
        © OpenStreetMap contributors
      </a>
    </section>
  );
}

function FilterRow({ title, selected, onSelect, options, t }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 px-1 font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-600 dark:text-[#8a8a93]">
        {title}
      </legend>
      <div className="flex flex-wrap gap-1.5">
        {[['', t.all], ...options].map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={value === selected}
            onClick={() => onSelect(value)}
            className={cn(
              'min-h-9 rounded-full px-3 py-1 font-mono text-xs font-semibold transition-colors ring-1 ring-inset',
              value === selected
                ? 'bg-[#ff4a1c] text-[#0b0b0d] ring-[#ff4a1c]'
                : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-100 dark:bg-[#0b0b0d] dark:text-[#8a8a93] dark:ring-[#26262b] dark:hover:text-[#f2f2f2]'
            )}
          >
            {label}
          </button>
        ))}
      </div>
    </fieldset>
  );
}
