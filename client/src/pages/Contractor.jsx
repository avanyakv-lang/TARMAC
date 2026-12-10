import { ChevronDown, ClipboardList, HardHat, ShieldCheck, Wallet } from 'lucide-react';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { MetricTile } from '../components/ui/MetricTile.jsx';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';

const opportunities = [
  { title: 'Ward 58 surface repairs', ward: 'Jayanagar', budget: 185000, scope: 'Localized pothole repairs and resurfacing at three junction approaches.' },
  { title: 'Drainage trench reinstatement', ward: 'Malleswaram', budget: 240000, scope: 'Reinstate the road surface after drainage works and submit completion photos.' },
  { title: 'Junction asphalt patching', ward: 'Indiranagar', budget: 142500, scope: 'Patch surface defects and reinstate markings at two junctions.' },
];

const currency = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });

export function Contractor() {
  return (
    <div className="space-y-6 sm:space-y-8">
      <header>
        <p className="eyebrow mb-2">Contractor workspace</p>
        <h1 className="page-title">Tenders and delivery</h1>
        <p className="mt-3 max-w-xl text-sm leading-6 text-slate-600 sm:text-base">Explore open micro-tenders and review milestones, warranty holds, and escrow releases.</p>
      </header>

      <div className="grid gap-5 xl:grid-cols-[1.5fr_1fr] xl:gap-6">
        <GlassCard className="p-5 sm:p-6">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="text-xl font-bold tracking-tight">Open micro-tenders</h2>
            <StatusBadge status="tender_open" />
          </div>
          <div className="mt-4 divide-y divide-slate-100">
            {opportunities.map(({ title, ward, budget, scope }) => (
              <details key={title} className="group">
                <summary className="flex cursor-pointer list-none flex-wrap items-center justify-between gap-3 rounded-lg py-4 marker:content-none [&::-webkit-details-marker]:hidden">
                  <span className="min-w-0">
                    <span className="block text-sm font-bold">{title}</span>
                    <span className="mt-1 block text-xs text-slate-600">{ward}</span>
                  </span>
                  <span className="flex items-center gap-2 text-slate-700">
                    <span className="whitespace-nowrap font-mono text-xs font-semibold sm:text-sm">{currency.format(budget)}</span>
                    <ChevronDown size={17} aria-hidden="true" className="motion-safe:transition-transform group-open:rotate-180" />
                  </span>
                </summary>
                <p className="pb-4 text-sm leading-6 text-slate-600">{scope}</p>
              </details>
            ))}
          </div>
        </GlassCard>

        <GlassCard className="p-5 sm:p-6">
          <span className="mb-4 grid size-10 place-items-center rounded-2xl bg-emerald-50 text-emerald-700"><Wallet size={19} aria-hidden="true" /></span>
          <h2 className="text-xl font-bold tracking-tight">Delivery milestones</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            <li className="flex flex-wrap items-center justify-between gap-2 py-4"><span className="text-sm font-semibold">Patchwork verification</span><StatusBadge status="verified" /></li>
            <li className="flex flex-wrap items-center justify-between gap-2 py-4"><span className="text-sm font-semibold">Drainage reinstatement</span><StatusBadge status="warranty_hold" /></li>
            <li className="flex flex-wrap items-center justify-between gap-2 py-4"><span className="text-sm font-semibold">Junction resurfacing</span><StatusBadge status="escrow_released" /></li>
          </ul>
        </GlassCard>
      </div>

      <section aria-labelledby="contractor-summary">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 id="contractor-summary" className="text-xl font-bold tracking-tight">Portfolio summary</h2>
          <span className="text-xs font-semibold text-slate-600">Sample data</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-5">
          <MetricTile icon={ClipboardList} label="Open micro-tenders" value={24} />
          <MetricTile icon={HardHat} label="Active work packages" value={3} tone="amber" />
          <MetricTile icon={ShieldCheck} label="Completed milestones" value={11} tone="emerald" />
        </div>
      </section>
    </div>
  );
}
