import { Activity, ClipboardList, Layers3, Wallet } from 'lucide-react';
import { lazy, Suspense } from 'react';

import { MetricTile } from '../ui/MetricTile.jsx';

const RoadHealthTrend = lazy(() => import('./RoadHealthTrend.jsx'));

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
