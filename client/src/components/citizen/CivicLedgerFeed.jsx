import { EvidenceImage } from '../EvidenceImage.jsx';
import { useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { ArrowUp, Camera, Check, CircleAlert, MapPin, Wallet } from 'lucide-react';
import { priorityLevels } from '../../i18n/translations.js';
import { cn } from '../../lib/cn.js';
import { GlassCard } from '../ui/GlassCard.jsx';
import { GlowButton } from '../ui/GlowButton.jsx';

const milestoneNames = ['mobilization_30', 'completion_50', 'warranty_20'];
const priorityTones = {
  high: 'bg-rose-50 text-rose-800 ring-rose-200',
  medium: 'bg-amber-50 text-amber-900 ring-amber-200',
  low: 'bg-emerald-50 text-emerald-800 ring-emerald-200',
};

export function CivicLedgerFeed({ clusters, loading, failed, onRetry, t, compact }) {
  const [ward, setWard] = useState('');
  const [priority, setPriority] = useState('');
  const availableWards = [...new Set(clusters.map(({ region_name, ward_name }) => region_name || ward_name).filter(Boolean))].sort();
  const visible = clusters.filter((item) => (!ward || (item.region_name || item.ward_name) === ward || item.neighborhood === ward) && (!priority || item.priority === priority));

  return (
    <section id="citizen-repairs" tabIndex={-1} aria-labelledby="citizen-repairs-title" className="space-y-4">
      <div>
        <h2 id="citizen-repairs-title" className="text-[clamp(1.65rem,4vw,2.25rem)] font-bold leading-tight tracking-[-0.045em]">{t.ledger}</h2>
        <p className="mt-2 text-sm leading-6 text-slate-600">{t.ledgerCopy}</p>
      </div>

      <div className="space-y-2.5 rounded-3xl border border-slate-200/80 bg-white/80 p-3.5 sm:p-4" aria-label={t.filters}>
        <FilterRow title={t.ward} selected={ward} onSelect={setWard} options={availableWards.map((name) => [name, t.wards[name] ?? name])} t={t} />
        <FilterRow title={t.priority} selected={priority} onSelect={setPriority} options={priorityLevels.map((level) => [level, t.status[level]])} t={t} />
      </div>

      {failed && <div role="status" className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-amber-200 bg-amber-50 p-3 text-sm font-semibold text-amber-900">
        <span>{t.feedError}</span><GlowButton variant="secondary" onClick={onRetry}>{t.retry}</GlowButton>
      </div>}
      {loading && !clusters.length && <p role="status" className="rounded-3xl bg-white px-5 py-6 text-sm font-semibold text-slate-600">{t.loading}</p>}
      {!loading && !failed && !visible.length && <p role="status" className="rounded-3xl bg-white px-5 py-6 text-sm font-semibold text-slate-600">{t.noRepairs}</p>}

      <div className={cn('grid gap-4', !compact && 'lg:grid-cols-2 lg:gap-5')}>
        <AnimatePresence initial={false}>
          {visible.map((cluster) => <motion.div key={cluster.id} layout="position" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} className="min-w-0">
            <ClusterCard cluster={cluster} t={t} />
          </motion.div>)}
        </AnimatePresence>
      </div>
      <a href="https://www.openstreetmap.org/copyright" className="inline-block text-xs text-slate-600 underline">© OpenStreetMap contributors</a>
    </section>
  );
}

function FilterRow({ title, selected, onSelect, options, t }) {
  return <fieldset className="min-w-0">
    <legend className="mb-1.5 px-1 text-xs font-bold text-slate-600">{title}</legend>
    <div className="flex flex-wrap gap-1.5">
      {[['', t.all], ...options].map(([value, label]) => (
        <button key={value} type="button" aria-pressed={value === selected} onClick={() => onSelect(value)}
          className={cn('min-h-9 rounded-full px-3 py-1 text-xs font-bold ring-1 ring-inset transition-colors',
            value === selected ? 'bg-blue-100 text-blue-900 ring-blue-200' : 'bg-white text-slate-700 ring-slate-200 hover:bg-slate-100')}>
          {label}
        </button>
      ))}
    </div>
  </fieldset>;
}

function ClusterCard({ cluster, t }) {
  const { reports = [], tender, milestones = [] } = cluster;
  const photo = cluster.thumbnail_url ?? reports.slice().reverse().find(({ image_data_url }) => image_data_url)?.image_data_url;
  const ward = t.wards[cluster.ward_name] ?? cluster.ward_name ?? t.unknownWard;
  return (
    <GlassCard data-cluster-id={cluster.id} className="flex h-full flex-col overflow-hidden">
      <div className="relative grid aspect-[2.25/1] min-h-28 place-items-center overflow-hidden bg-slate-100">
        {photo ? <EvidenceImage src={photo} alt={t.roadPhoto} loading="lazy" decoding="async" className={cn('absolute inset-0 size-full', (photo.startsWith('data:image/svg') || photo === cluster.thumbnail_url) ? 'object-cover object-center' : 'bg-slate-900 object-contain')} />
          : <Camera size={28} className="text-slate-500" aria-hidden="true" />}
        <span className="frosted-chrome absolute bottom-2.5 left-2.5 inline-flex max-w-[calc(100%-1.25rem)] items-center gap-1.5 rounded-full px-2.5 py-1.5 text-[11px] font-bold text-ink">
          <MapPin size={13} className="shrink-0 text-blue-700" aria-hidden="true" />{ward}
        </span>
      </div>
      <div className="flex flex-1 flex-col gap-4 p-4 sm:p-5">
        <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5">
            <Pill tone="bg-blue-50 text-blue-800 ring-blue-200">{t.elevations[cluster.elevation_type]}</Pill>
            <Pill tone={priorityTones[cluster.priority]}>{t.status[cluster.priority]}</Pill>
            {(cluster.corridor_escalated || cluster.report_count >= 5) && <Pill tone={priorityTones.high}>
              <CircleAlert size={12} aria-hidden="true" />{t.corridor}
            </Pill>}
          </div>
          <h3 className="break-words text-xl font-bold leading-tight tracking-tight">{cluster.road_name || t.unnamedRoad}</h3>
          {cluster.neighborhood && cluster.neighborhood !== ward && <p className="text-xs text-slate-600">{cluster.neighborhood}</p>}
          {(cluster.mla_name || cluster.ward_engineer) && <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs leading-relaxed text-slate-600">
            {cluster.mla_name && <span><b>{t.mla}</b> · {cluster.mla_name}</span>}
            {cluster.ward_engineer && <span><b>{t.engineer}</b> · {cluster.ward_engineer}</span>}
          </p>}
          <motion.span key={cluster.report_count} initial={{ opacity: 0.7, y: 3 }} animate={{ opacity: 1, y: 0 }} data-report-count={cluster.report_count}
            className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-2.5 py-1 text-xs font-bold text-emerald-800">
            <ArrowUp size={13} aria-hidden="true" />{t.reportCount(cluster.report_count)}
          </motion.span>
        </div>
        <Progress cluster={cluster} t={t} />
        <MoneyTracker tender={tender} milestones={milestones} t={t} />
      </div>
    </GlassCard>
  );
}

function Pill({ children, tone }) {
  return <span className={cn('inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold ring-1 ring-inset', tone)}>{children}</span>;
}

function Progress({ cluster, t }) {
  const phase = cluster.milestones?.some(({ stage, status }) => stage === 'warranty_20' && status === 'released') ? 4
    : ['in_progress', 'warranty_hold', 'closed'].includes(cluster.status) ? 3
      : cluster.tender ? 2 : cluster.ai_brief?.summary ? 1 : 0;
  return <div className="rounded-2xl bg-slate-50 px-2.5 py-3 sm:px-3">
    <ol aria-label={t.progress} className="grid grid-cols-5 gap-0.5 text-center">
      {t.steps.map((step, i) => <li key={step} aria-current={i === phase ? 'step' : undefined} className="relative min-w-0">
        {i > 0 && <span aria-hidden="true" className={cn('absolute -left-1/2 right-1/2 top-2.5 h-0.5', i <= phase ? 'bg-emerald-300' : 'bg-slate-200')} />}
        <span className={cn('relative mx-auto grid size-6 place-items-center rounded-full border text-[10px] font-bold',
          i < phase ? 'border-emerald-200 bg-emerald-100 text-emerald-800'
            : i === phase ? 'border-blue-900 bg-ink text-white' : 'border-slate-200 bg-white text-slate-600')}>
          {i < phase ? <Check size={12} aria-hidden="true" /> : i + 1}
        </span>
        <span className={cn('mt-1.5 block break-words text-[10px] font-semibold leading-tight sm:text-[11px]', i === phase ? 'text-ink' : 'text-slate-600')}>{step}</span>
      </li>)}
    </ol>
  </div>;
}

function MoneyTracker({ tender, milestones, t }) {
  const currency = new Intl.NumberFormat(t.locale, { style: 'currency', currency: 'INR', maximumFractionDigits: 2 });
  return <section className="mt-auto border-t border-slate-100 pt-3.5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <h4 className="flex items-center gap-1.5 text-sm font-bold"><Wallet size={16} className="text-blue-700" aria-hidden="true" />{t.money}</h4>
      {tender && <p className="font-mono text-xs font-semibold text-ink" aria-label={t.budget}>
        {currency.format(tender.budget_min)}{tender.budget_min !== tender.budget_max ? ' – ' + currency.format(tender.budget_max) : ''}
      </p>}
    </div>
    {tender ? (
      <>
        <div aria-hidden="true" className="mt-3 grid grid-cols-[3fr_5fr_2fr] gap-1.5">
          {milestoneNames.map((stage) => {
            const state = milestones.find((item) => item.stage === stage)?.status;
            return <motion.span layout key={stage} className={cn('h-2 rounded-full transition-colors',
              state === 'released' ? 'bg-emerald-500' : ['pending_approval', 'order_created'].includes(state) ? 'bg-blue-400' : 'bg-slate-200')} />;
          })}
        </div>
        <ul className="mt-2.5 divide-y divide-slate-100">
          {milestoneNames.map((stage, index) => {
            const milestone = milestones.find((item) => item.stage === stage);
            return <li key={stage} className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 py-1.5 text-[11px] text-slate-700">
              <span className="font-mono font-semibold">{t.releases[index]}</span>
              {milestone?.razorpay_order_id
                ? <span className="max-w-full rounded-md bg-blue-50 px-1.5 py-0.5 font-semibold text-blue-800">{t.testOrder} <code className="break-all font-mono text-[10px]">{milestone.razorpay_order_id}</code></span>
                : milestone?.status === 'released' && milestone.razorpay_payout_id
                ? <code aria-label={t.payout} className="max-w-full break-all rounded-md bg-emerald-50 px-1.5 py-0.5 font-mono text-[10px] font-medium text-emerald-800">{milestone.razorpay_payout_id}</code>
                : <span className="font-semibold text-slate-600">{t.status[milestone?.status ?? 'locked']}</span>}
            </li>;
          })}
        </ul>
      </>
    ) : <p className="mt-2 text-xs leading-relaxed text-slate-600">{t.noTender}</p>}
  </section>;
}
