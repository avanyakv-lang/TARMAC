import { Activity, Camera, ClipboardList, Layers3, ShieldCheck, Wallet } from 'lucide-react';
import { lazy, Suspense } from 'react';

import { MetricTile } from '../ui/MetricTile.jsx';

const RoadHealthTrend = lazy(() => import('./RoadHealthTrend.jsx'));

export function IntakeDedupImpact({ metrics, ward, onWardChange }) {
  return <section aria-label="Intake and deduplication impact" className="hardware-tile space-y-3 p-4">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="font-mono text-[10px] font-semibold uppercase tracking-[0.16em] text-zinc-300">Intake &amp; Deduplication Impact</h2>
      <label className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
        Region / Ward
        <select value={ward} onChange={(event) => onWardChange(event.target.value)}
          className="min-h-9 max-w-56 rounded-xl border border-white/15 bg-[#151518] px-2 text-xs text-white">
          <option value="all">All regions / wards</option>
          <option value="unmapped">Unmapped / External</option>
          {(metrics?.wards ?? []).map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </label>
    </div>
    <div className="grid grid-cols-2 gap-2 lg:grid-cols-4">
      <ImpactValue label="Raw Reports" value={metrics?.raw_reports ?? '—'} icon={ClipboardList} />
      <ImpactValue label="Unique Clusters" value={metrics?.unique_clusters ?? '—'} icon={Layers3} />
      <ImpactValue label="Redundant Tickets Prevented" value={metrics ? metrics.redundant_tickets_prevented_percent + '%' : '—'} icon={ShieldCheck} />
      <ImpactValue label="Exact Photo Duplicates Blocked" value={metrics?.exact_photo_duplicates_blocked ?? '—'} icon={Camera} />
    </div>
  </section>;
}

function ImpactValue({ label, value, icon: Icon }) {
  return <div className="min-w-0 rounded-xl border border-white/10 bg-white/[0.04] p-3">
    <p className="flex items-center gap-1.5 font-mono text-[9px] font-semibold uppercase tracking-wider text-zinc-400">
      <Icon size={12} aria-hidden="true" />{label}
    </p>
    <p className="mt-1 break-words font-mono text-xl font-bold tabular-nums text-white">{value}</p>
  </div>;
}

export function OperationsMetrics({ stats }) {
  const kpi = stats?.kpis;
  const chart = stats?.road_health_trend ?? [];
  return <>
    {kpi && <section aria-label="Operations metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      <MetricTile label="Total Road Reports" value={kpi.total_reports} icon={ClipboardList} />
      <MetricTile label="Active Clusters" value={kpi.active_clusters} icon={Layers3} tone="amber" />
      <MetricTile label="Open / Active Tenders" value={kpi.active_tenders ?? kpi.open_tenders} icon={Activity} tone="cyan" />
      <MetricTile label="Escrow Released (₹)" value={kpi.escrow_released_inr ?? 0} icon={Wallet} tone="emerald" precision={2} valueClassName="break-all font-mono text-[clamp(1.3rem,3vw,2.25rem)]" />
    </section>}
    <Suspense fallback={<p role="status" className="rounded-3xl bg-white p-5 text-sm text-slate-600">Loading Road Health Trend...</p>}><RoadHealthTrend chart={chart} /></Suspense>
  </>;
}
