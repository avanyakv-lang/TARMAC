import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUpRight, ChevronDown, SlidersHorizontal } from 'lucide-react';
import { Link } from 'react-router-dom';
import { priorityLevels, wardNames } from '../../i18n/translations.js';
import { cn } from '../../lib/cn.js';
import { DigitalFolderIcon } from './DigitalFolderIcon.jsx';
import { GlowButton } from '../ui/GlowButton.jsx';

const priorityAccents = {
  high: '#ff4d2e',
  medium: '#f59e0b',
  low: '#10b981',
};

function getPhase(cluster) {
  return cluster.milestones?.some(({ stage, status }) => stage === 'warranty_20' && status === 'released') ? 4
    : ['in_progress', 'warranty_hold', 'closed'].includes(cluster.status) ? 3
      : cluster.tender ? 2 : cluster.ai_brief?.summary ? 1 : 0;
}

function fileCode(id) {
  const raw = String(id ?? '').replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  return (raw.slice(-4) || '0001').padStart(4, '0');
}

export function CivicLedgerFeed({ clusters, loading, failed, onRetry, t }) {
  const [ward, setWard] = useState('');
  const [priority, setPriority] = useState('');
  const [filtersOpen, setFiltersOpen] = useState(false);
  const availableWards = [...new Set([...wardNames, ...clusters.map(({ ward_name }) => ward_name).filter(Boolean)])];
  const visible = clusters.filter((item) => (!ward || item.ward_name === ward || item.neighborhood === ward) && (!priority || item.priority === priority));
  const activeFilterCount = (ward ? 1 : 0) + (priority ? 1 : 0);

  return (
    <section id="citizen-repairs" tabIndex={-1} aria-labelledby="citizen-repairs-title" className="space-y-4">
      <div className="flex items-end justify-between gap-2">
        <div>
          <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.18em] text-zinc-400">
            <span className="signal-dot mr-2 align-middle" aria-hidden="true" />
            Digital Issue Archive
          </p>
          <h2 id="citizen-repairs-title" className="font-dot mt-1 text-2xl font-bold uppercase leading-none tracking-[0.04em] text-ink">
            {t.ledger}
          </h2>
          <p className="mt-2 font-mono text-[11px] leading-5 text-slate-600">{t.ledgerCopy}</p>
        </div>
        <span className="font-dot shrink-0 rounded-full border border-white/10 bg-[#141417] px-2.5 py-1 text-sm font-bold text-white">
          {String(visible.length).padStart(2, '0')}
        </span>
      </div>

      <div className="hardware-tile overflow-hidden" aria-label={t.filters}>
        <button
          type="button"
          aria-expanded={filtersOpen}
          onClick={() => setFiltersOpen((open) => !open)}
          className="flex min-h-11 w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left font-mono text-[10px] font-bold uppercase tracking-[0.16em] text-zinc-200 transition hover:bg-white/[0.04]"
        >
          <span className="flex items-center gap-2">
            <SlidersHorizontal size={13} className="text-[#ff4d2e]" aria-hidden="true" />
            {t.filters}
            {activeFilterCount > 0 && (
              <span className="rounded-full bg-[#ff4d2e] px-1.5 py-0.5 text-[9px] text-white">
                {activeFilterCount}
              </span>
            )}
          </span>
          <span className="flex items-center gap-2 text-zinc-400">
            <span className="max-w-36 truncate text-[9px]">
              {ward || t.all} · {priority ? t.status[priority] : t.all}
            </span>
            <ChevronDown size={14} className={cn('transition-transform duration-200', filtersOpen && 'rotate-180')} aria-hidden="true" />
          </span>
        </button>
        <AnimatePresence initial={false}>
          {filtersOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="overflow-hidden border-t border-white/[0.06]"
            >
              <div className="space-y-3 p-3.5">
                <FilterRow title={t.ward} selected={ward} onSelect={setWard} options={availableWards.map((name) => [name, t.wards[name] ?? name])} t={t} />
                <div className="border-t border-white/[0.06] pt-2.5">
                  <FilterRow title={t.priority} selected={priority} onSelect={setPriority} options={priorityLevels.map((level) => [level, t.status[level]])} t={t} />
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {failed && (
        <div role="status" className="hardware-tile flex flex-wrap items-center justify-between gap-2 border-[#ff4d2e]/40 p-3 text-xs font-mono text-zinc-200">
          <span>{t.feedError}</span>
          <GlowButton variant="secondary" onClick={onRetry}>{t.retry}</GlowButton>
        </div>
      )}
      {loading && !clusters.length && (
        <p role="status" className="hardware-tile px-5 py-6 text-center font-mono text-xs uppercase tracking-widest text-zinc-400">
          {t.loading}
        </p>
      )}
      {!loading && !failed && !visible.length && (
        <p role="status" className="hardware-tile px-5 py-6 text-center font-mono text-xs uppercase tracking-widest text-zinc-400">
          {t.noRepairs}
        </p>
      )}

      <div className="grid grid-cols-2 gap-3">
        <AnimatePresence initial={false}>
          {visible.map((cluster, index) => (
            <motion.div
              key={cluster.id}
              layout="position"
              initial={{ opacity: 0, y: 10 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96 }}
              transition={{ duration: 0.22 }}
              className="min-w-0"
            >
              <IssueFolderTile cluster={cluster} index={index} t={t} />
            </motion.div>
          ))}
        </AnimatePresence>
      </div>
      <a href="https://www.openstreetmap.org/copyright" className="inline-block font-mono text-[10px] uppercase tracking-wider text-slate-600 underline">© OpenStreetMap contributors</a>
    </section>
  );
}

function FilterRow({ title, selected, onSelect, options, t }) {
  return (
    <fieldset className="min-w-0">
      <legend className="mb-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-400">{title}</legend>
      <div className="flex flex-wrap gap-1.5">
        {[['', t.all], ...options].map(([value, label]) => {
          const active = value === selected;
          return (
            <button
              key={value}
              type="button"
              aria-pressed={active}
              onClick={() => onSelect(value)}
              className={cn(
                'inline-flex min-h-8 items-center gap-1.5 rounded-full border px-2.5 py-1 font-mono text-[10px] font-semibold uppercase tracking-wide transition-colors',
                active
                  ? 'border-[#ff4d2e]/60 bg-[#ff4d2e]/15 text-white'
                  : 'border-white/10 bg-white/[0.04] text-zinc-300 hover:border-white/25 hover:text-white',
              )}
            >
              {active && <span className="size-1.5 rounded-full bg-[#ff4d2e]" aria-hidden="true" />}
              {label}
            </button>
          );
        })}
      </div>
    </fieldset>
  );
}

function IssueFolderTile({ cluster, index, t }) {
  const accent = cluster.corridor_escalated || cluster.report_count >= 5 ? priorityAccents.high : (priorityAccents[cluster.priority] ?? priorityAccents.medium);
  const ward = t.wards[cluster.ward_name] ?? cluster.ward_name ?? t.unknownWard;
  const phase = getPhase(cluster);
  const idx = String(index + 1).padStart(2, '0');
  const code = fileCode(cluster.id);

  return (
    <Link
      to={`/citizen/issue/${encodeURIComponent(cluster.id)}`}
      data-cluster-id={cluster.id}
      aria-label={`Open file ${code}: ${cluster.road_name || t.unnamedRoad}, ${ward}`}
      className="hardware-tile group flex h-full flex-col justify-between p-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#ff4d2e] active:scale-[0.98]"
    >
      {/* Top hardware index row */}
      <div className="flex items-center justify-between gap-1.5 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-zinc-400">
        <span className="flex items-center gap-1.5">
          <span className="text-zinc-300">{idx}</span>
          <span className="size-1.5 rounded-full" style={{ backgroundColor: accent, boxShadow: `0 0 8px ${accent}` }} aria-hidden="true" />
        </span>
        <span className="truncate text-[9px] text-zinc-500">F-{code}</span>
      </div>

      {/* Centered 3D metallic digital folder */}
      <div className="relative my-2 flex flex-col items-center justify-center">
        <DigitalFolderIcon accent={accent} showDot />
        <span
          data-report-count={cluster.report_count}
          className="font-dot absolute -bottom-1 right-1 rounded-full border border-white/15 bg-[#0b0b0e] px-2 py-0.5 text-[11px] font-bold leading-none text-white shadow-md"
        >
          {String(cluster.report_count ?? 1).padStart(2, '0')}
        </span>
      </div>

      {/* File title, ward & dot-matrix progress */}
      <div className="mt-2 space-y-2">
        <div>
          <h3 className="line-clamp-2 font-mono text-[11px] font-bold uppercase leading-tight tracking-[0.03em] text-zinc-100">
            {cluster.road_name || t.unnamedRoad}
          </h3>
          <p className="mt-0.5 truncate font-mono text-[9px] uppercase tracking-[0.12em] text-zinc-500">
            {ward}
          </p>
        </div>

        {/* 5-node dot-matrix lifecycle bar */}
        <div className="flex items-center justify-between border-t border-white/[0.06] pt-2">
          <span className="flex items-center gap-1" aria-label={`Phase ${phase + 1} of 5`}>
            {[0, 1, 2, 3, 4].map((dot) => (
              <span
                key={dot}
                className={cn(
                  'size-1.5 rounded-full transition-colors',
                  dot < phase ? 'bg-emerald-400' : dot === phase ? 'bg-[#ff4d2e]' : 'bg-white/15',
                )}
              />
            ))}
          </span>
          <span className="inline-flex items-center gap-0.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-zinc-300 transition-colors group-hover:text-white">
            Open
            <ArrowUpRight size={11} className="transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" aria-hidden="true" />
          </span>
        </div>
      </div>
    </Link>
  );
}
