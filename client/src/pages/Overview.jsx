import { Activity, ArrowRight, CheckCircle2, ClipboardList, Construction, MapPin, Sparkles } from 'lucide-react';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { MetricTile } from '../components/ui/MetricTile.jsx';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';

const metrics = [
  { label: 'Open tenders', value: 24, icon: ClipboardList, delta: 12, sparkline: [4, 6, 5, 10, 12, 11, 14] },
  { label: 'Repairs in progress', value: 38, icon: Construction, tone: 'amber', sparkline: [3, 6, 5, 7, 10, 8, 11] },
  { label: 'SLA escalations', value: 3, icon: Activity, tone: 'crimson', delta: -25, deltaIsPositive: true, sparkline: [12, 11, 8, 9, 7, 7, 6] },
  { label: 'Verified repairs', value: 128, icon: CheckCircle2, tone: 'emerald', delta: 8, sparkline: [2, 5, 5, 7, 8, 11, 14] },
];

const sampleStatuses = [
  ['Surface assessment', 'pending_review'],
  ['Pothole repair package', 'tender_open'],
  ['Junction resurfacing', 'in_progress'],
  ['Drainage reinstatement', 'warranty_hold'],
  ['Patchwork verification', 'closed'],
  ['Utility cut restoration', 'sla_escalated'],
];

export function Overview() {
  const notify = useToast();

  return (
    <div className="space-y-8 sm:space-y-10">
      <section className="grid items-center gap-6 lg:grid-cols-[0.85fr_1.15fr] lg:gap-12">
        <div className="px-1 py-2 lg:py-6">
          <p className="mb-4 inline-flex items-center gap-2 rounded-full border border-blue-200/80 bg-blue-50/80 px-3 py-1.5 text-[11px] font-bold uppercase tracking-[0.10em] text-blue-800">
            <MapPin size={13} aria-hidden="true" /> Bengaluru · BBMP
          </p>
          <h1 className="text-[clamp(2.55rem,5.4vw,5rem)] font-extrabold leading-[1.02] tracking-[-0.065em] text-ink">
            Better roads.<br /><span className="text-civic">Stronger city.</span>
          </h1>
          <p className="mt-4 max-w-[26rem] text-sm leading-7 text-slate-600 sm:mt-5 sm:text-base">
            Track road repairs and public tenders across Bengaluru, from the first report to the finished street.
          </p>
          <div className="mt-5 flex flex-wrap items-center gap-2.5 sm:mt-7">
            <GlowButton to="/govt">Explore roadworks <ArrowRight size={16} aria-hidden="true" /></GlowButton>
            <GlowButton to="/citizen" variant="secondary">Citizen workspace</GlowButton>
          </div>
        </div>
        <figure className="hero-photo relative isolate overflow-hidden rounded-3xl border border-white shadow-[0_16px_38px_rgba(15,23,42,0.09)]">
          <img className="absolute inset-0 size-full object-cover object-center" src="/images/bengaluru-aerial.jpg" alt="Illustrated aerial view of a curving flyover and tree-lined streets in Bengaluru" fetchPriority="high" />
          <figcaption className="frosted-chrome absolute bottom-3 left-3 z-10 flex max-w-[calc(100%-1.5rem)] items-center gap-2 rounded-full px-3.5 py-2 text-xs font-bold text-ink sm:bottom-4 sm:left-4">
            <MapPin size={15} className="text-blue-700" aria-hidden="true" /> Bengaluru, Karnataka · Illustration
          </figcaption>
        </figure>
      </section>

      <section aria-labelledby="summary-heading">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
          <div>
            <p className="eyebrow mb-1">Citywide snapshot</p>
            <h2 id="summary-heading" className="text-2xl font-bold tracking-[-0.035em] sm:text-3xl">Network overview</h2>
          </div>
          <span className="rounded-full border border-slate-200 bg-white px-3 py-1 text-xs font-semibold text-slate-600">Sample data</span>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:gap-5 lg:grid-cols-4">
          {metrics.map((metric) => <MetricTile key={metric.label} {...metric} />)}
        </div>
      </section>

      <div className="grid gap-5 lg:grid-cols-[1.18fr_0.82fr] lg:gap-6">
        <GlassCard className="p-5 sm:p-6">
          <h2 className="text-xl font-bold tracking-tight">Work status</h2>
          <ul className="mt-3 divide-y divide-slate-100">
            {sampleStatuses.map(([label, status]) => (
              <li key={status} className="flex flex-wrap items-center justify-between gap-2 py-3">
                <span className="text-sm font-semibold text-slate-700">{label}</span>
                <StatusBadge status={status} />
              </li>
            ))}
          </ul>
        </GlassCard>

        <GlassCard variant="ai" sheen className="flex flex-col items-start p-5 sm:p-6">
          <span className="mb-5 grid size-11 place-items-center rounded-2xl bg-indigo-100 text-indigo-700">
            <Sparkles size={21} aria-hidden="true" />
          </span>
          <StatusBadge status="agnes_active" className="ai-shimmer" />
          <h2 className="mt-4 text-2xl font-bold tracking-tight">Agnes Copilot</h2>
          <p className="mb-5 mt-2 max-w-sm text-sm leading-6 text-slate-600">Preview how AI can summarize road assessments and support tender reviews.</p>
          <GlowButton variant="secondary" className="mt-auto" onClick={() => notify({ title: 'Agnes notification preview', message: 'Road assessment and tender review updates appear here.', tone: 'success' })}>
            Preview notification <ArrowRight size={15} aria-hidden="true" />
          </GlowButton>
        </GlassCard>
      </div>
    </div>
  );
}
