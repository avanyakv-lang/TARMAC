import { Activity, ArrowRight, Bell, CheckCircle2, ClipboardList, Construction, MapPin, Radio, Sparkles } from 'lucide-react';
import { Link, Route, Routes } from 'react-router-dom';
import { GlassCard } from './components/ui/GlassCard.jsx';
import { GlowButton } from './components/ui/GlowButton.jsx';
import { MetricTile } from './components/ui/MetricTile.jsx';
import { StatusBadge } from './components/ui/StatusBadge.jsx';
import { useToast } from './components/ui/ToastProvider.jsx';
import { TopNav } from './components/ui/TopNav.jsx';

const metrics = [
  { label: 'Open tenders', value: 24, icon: ClipboardList, tone: 'cyan', delta: 12, sparkline: [4, 6, 5, 10, 12, 11, 14] },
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

const routeShells = [
  { path: '/citizen', title: 'Citizen', summary: 'Road issue reporting and repair tracking.' },
  { path: '/govt', title: 'Government', summary: 'Road work review, priority and tender oversight.' },
  { path: '/contractor', title: 'Contractor', summary: 'Micro-tender discovery and repair milestones.' },
];

export function App() {
  return (
    <div className="bg-civic-grid min-h-dvh">
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-4 focus:z-[1300] focus:rounded focus:bg-canvas focus:p-3">Skip to content</a>
      <TopNav />
      <main id="main" tabIndex={-1} className="mx-auto max-w-7xl px-4 pb-12 pt-7 sm:px-7 sm:pt-10">
        <Routes>
          <Route path="/" element={<Overview />} />
          {routeShells.map(({ path, ...workspace }) => <Route key={path} path={path} element={<Workspace {...workspace} />} />)}
          <Route path="*" element={<Workspace title="Page not found" summary="Return to the overview to choose a workspace." />} />
        </Routes>
      </main>
    </div>
  );
}

function Overview() {
  const notify = useToast();

  return (
    <div className="space-y-5">
      <GlassCard sheen className="hero-panel overflow-hidden px-6 py-8 sm:px-9 sm:py-10 lg:px-11">
        <div className="survey-map" aria-hidden="true">
          <span className="survey-halo" />
          <span className="survey-orbit" />
          <span className="survey-road survey-road-a" />
          <span className="survey-road survey-road-b" />
          <span className="survey-road survey-road-c" />
          <span className="survey-road survey-road-d" />
          <span className="survey-node survey-node-a pulse-ring-crimson" />
          <span className="survey-node survey-node-b pulse-ring-amber" />
          <span className="survey-crosshair" />
        </div>
        <div className="relative max-w-[34rem]">
          <p className="mb-5 flex items-center gap-2 font-mono text-[11px] font-medium uppercase tracking-[0.19em] text-cyan-200">
            <MapPin size={14} aria-hidden="true" /> Bengaluru · BBMP
          </p>
          <h1 className="text-[clamp(2.4rem,6vw,4.2rem)] font-extrabold leading-[1.02] tracking-[-0.07em]">Roadworks<br />command center<span className="text-cyan-300">.</span></h1>
          <p className="mt-4 max-w-sm text-sm leading-7 text-slate-300 sm:text-base">Road engineering and micro-tendering in one civic workspace.</p>
          <div className="mt-6 flex flex-wrap items-center gap-x-3 gap-y-2">
            <Link to="/govt" className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-cyan-300 px-3.5 text-sm font-bold text-canvas transition-colors hover:bg-cyan-200">
              Government workspace <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <GlowButton variant="ghost" onClick={() => notify({ title: 'Notification preview', message: 'This is how civic updates appear in TARMAC.', tone: 'success' })}>
              <Bell size={15} aria-hidden="true" /> Preview toast
            </GlowButton>
          </div>
        </div>
      </GlassCard>

      <section aria-labelledby="summary-heading">
        <div className="mb-2.5 flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="summary-heading" className="text-sm font-bold">Network summary</h2>
          <p className="font-mono text-[10px] uppercase tracking-widest text-slate-400">Sample data</p>
        </div>
        <div className="grid gap-3 min-[460px]:grid-cols-2 lg:grid-cols-4">
          {metrics.map((metric) => <MetricTile key={metric.label} {...metric} />)}
        </div>
      </section>

      <div className="grid gap-4 lg:grid-cols-[1.2fr_1fr]">
        <GlassCard className="p-5 sm:p-6">
          <div className="mb-4 flex items-center gap-2">
            <Radio size={17} className="text-slate-400" aria-hidden="true" />
            <h2 className="font-bold">Work status preview</h2>
          </div>
          <ul className="divide-y divide-white/[0.07]">
            {sampleStatuses.map(([label, status]) => (
              <li key={status} className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 py-2.5">
                <span className="text-sm text-slate-300">{label}</span>
                <StatusBadge status={status} />
              </li>
            ))}
          </ul>
        </GlassCard>

        <GlassCard variant="ai" sheen className="flex min-h-64 flex-col items-start p-5 sm:p-6">
          <span className="grid size-11 place-items-center rounded-xl border border-cyan-300/15 bg-gradient-to-br from-agnes-cyan/20 to-agnes-indigo/20 text-cyan-200">
            <Sparkles size={21} aria-hidden="true" />
          </span>
          <h2 className="mt-5 text-xl font-extrabold tracking-tight">Agnes Copilot</h2>
          <p className="mt-2 max-w-[19rem] text-sm leading-6 text-slate-300">Design preview for AI-assisted road assessments and tender reviews.</p>
          <div aria-hidden="true" className="mt-6 w-full space-y-2.5 rounded-xl border border-white/[0.08] bg-canvas/45 p-4">
            <div className="ai-shimmer h-2 w-4/5 rounded-full" />
            <div className="ai-shimmer h-2 w-3/5 rounded-full" />
            <div className="ai-shimmer h-2 w-2/5 rounded-full" />
          </div>
        </GlassCard>
      </div>
    </div>
  );
}

function Workspace({ title, summary }) {
  return (
    <GlassCard sheen className="max-w-3xl px-6 py-10 sm:px-9">
      <h1 className="text-4xl font-extrabold tracking-tight">{title}</h1>
      <p className="mt-3 max-w-md text-sm leading-6 text-slate-300">{summary}</p>
      <Link to="/" className="mt-6 inline-flex min-h-11 items-center gap-2 rounded-lg border border-white/10 px-3.5 text-sm font-bold text-cyan-200 hover:bg-white/5">
        Back to overview <ArrowRight size={16} aria-hidden="true" />
      </Link>
    </GlassCard>
  );
}
