import { Activity, ClipboardList, Layers3, Wallet } from 'lucide-react';
import { lazy, Suspense } from 'react';

import { MetricTile } from '../ui/MetricTile.jsx';

const RoadHealthTrend = lazy(() => import('./RoadHealthTrend.jsx'));

export function OperationsMetrics({ stats }) {
  const kpi = stats?.kpis;
  const chart = stats?.road_health_trend ?? [];
  const healthSparkline = chart.slice(-8).map((point) => point.road_health_score);
  return <>
    {kpi && <section aria-label="Operations metrics" className="grid grid-cols-2 gap-3 lg:grid-cols-4 lg:gap-4">
      <MetricTile code="01 · REPORTS" label="Total Road Reports" value={kpi.total_reports} icon={ClipboardList} tone="cyan" viz="bar" vizRatio={0.78} />
      <MetricTile code="02 · CLUSTERS" label="Active Clusters" value={kpi.active_clusters} icon={Layers3} tone="amber" viz="ring" vizRatio={0.64} />
      <MetricTile code="03 · TENDERS" label="Open / Active Tenders" value={kpi.active_tenders ?? kpi.open_tenders} icon={Activity} tone="crimson" sparkline={healthSparkline.length > 1 ? healthSparkline : undefined} viz="bar" vizRatio={0.55} />
      <MetricTile code="04 · ESCROW" label="Escrow Released (₹)" value={kpi.escrow_released_inr ?? 0} icon={Wallet} tone="emerald" viz="ring" vizRatio={0.82} precision={2} valueClassName="break-all font-mono text-[clamp(1.2rem,2.6vw,1.95rem)]" />
    </section>}
    <Suspense fallback={<p role="status" className="rounded-[18px] border border-[#26262b] bg-[#141417] p-5 font-mono text-sm text-[#8a8a93]">Loading Road Health Trend...</p>}><RoadHealthTrend chart={chart} /></Suspense>
  </>;
}
