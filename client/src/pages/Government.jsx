import { lazy, Suspense } from 'react';
import { Activity, ClipboardCheck, Clock3, MapPin, ShieldAlert } from 'lucide-react';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { MetricTile } from '../components/ui/MetricTile.jsx';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';

const RoadMap = lazy(() => import('../components/RoadMap.jsx'));

const works = [
  { title: 'Utility cut restoration', ward: 'Indiranagar', position: [12.9784, 77.6408], status: 'dig_once', urgent: true },
  { title: 'Pothole repair package', ward: 'Jayanagar', position: [12.9308, 77.5838], status: 'high_priority', urgent: true },
  { title: 'Drainage reinstatement', ward: 'Malleswaram', position: [13.0072, 77.5704], status: 'monsoon_buffer' },
];

export function Government() {
  return (
    <div className="space-y-6 sm:space-y-8">
      <header>
        <p className="eyebrow mb-2">BBMP Government</p>
        <h1 className="page-title">Roadworks oversight</h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600 sm:text-base">Review ward-level priorities and coordinate public road maintenance.</p>
      </header>

      <div className="grid gap-5 xl:grid-cols-[1.65fr_1fr] xl:gap-6">
        <GlassCard className="p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-xl font-bold tracking-tight">Ward activity map</h2>
              <p className="mt-1 text-sm text-slate-600">Sample roadwork locations · Bengaluru</p>
            </div>
            <span className="inline-flex items-center gap-1.5 rounded-full bg-blue-50 px-3 py-1.5 text-xs font-bold text-blue-800"><MapPin size={14} aria-hidden="true" /> {works.length} locations</span>
          </div>
          <Suspense fallback={<p className="grid h-[280px] place-items-center rounded-[20px] bg-slate-50 text-sm text-slate-600 sm:h-[340px]">Loading map…</p>}>
            <RoadMap works={works} />
          </Suspense>
        </GlassCard>

        <GlassCard className="p-5 sm:p-6">
          <span className="mb-4 grid size-10 place-items-center rounded-2xl bg-rose-50 text-rose-700"><ShieldAlert size={19} aria-hidden="true" /></span>
          <h2 className="text-xl font-bold tracking-tight">Priority queue</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {works.map(({ title, ward, status }) => (
              <li key={title} className="flex flex-wrap items-center justify-between gap-2.5 py-4">
                <div>
                  <h3 className="text-sm font-bold">{title}</h3>
                  <p className="mt-1 text-xs text-slate-600">{ward}</p>
                </div>
                <StatusBadge status={status} />
              </li>
            ))}
          </ul>
        </GlassCard>
      </div>

      <section aria-labelledby="govt-performance">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="govt-performance" className="text-xl font-bold tracking-tight">Review workload</h2>
          <span className="text-xs font-semibold text-slate-600">Sample data</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
          <MetricTile icon={ClipboardCheck} label="Pending assessments" value={16} />
          <MetricTile icon={Clock3} label="Warranty holds" value={7} tone="amber" />
          <MetricTile icon={Activity} label="SLA escalations" value={3} tone="crimson" />
        </div>
      </section>
    </div>
  );
}
