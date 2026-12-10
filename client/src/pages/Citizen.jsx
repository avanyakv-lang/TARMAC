import { ArrowRight, Bell, ClipboardList, House, MapPin, Route } from 'lucide-react';
import { Link, useLocation } from 'react-router-dom';
import { GlassCard } from '../components/ui/GlassCard.jsx';
import { GlowButton } from '../components/ui/GlowButton.jsx';
import { StatusBadge } from '../components/ui/StatusBadge.jsx';
import { useToast } from '../components/ui/ToastProvider.jsx';
import { cn } from '../lib/cn.js';

const dockItems = [
  { hash: '#citizen-home', label: 'Home', icon: House },
  { hash: '#citizen-repairs', label: 'Repairs', icon: ClipboardList },
  { hash: '#citizen-updates', label: 'Updates', icon: Bell },
];

export function Citizen() {
  const { hash } = useLocation();
  const notify = useToast();

  return (
    <div className="citizen-page mx-auto max-w-[46rem] space-y-5">
      <header id="citizen-home" tabIndex={-1} className="mb-1 px-1">
        <p className="eyebrow mb-2">Citizen workspace</p>
        <h1 className="page-title">Your streets</h1>
        <p className="mt-3 text-sm leading-6 text-slate-600 sm:text-base">Follow local road repairs and see when work is complete.</p>
      </header>

      <GlassCard sheen className="bg-gradient-to-br from-blue-50/90 via-white to-white p-6">
        <span className="grid size-12 place-items-center rounded-2xl bg-blue-100 text-blue-700"><Route size={23} aria-hidden="true" /></span>
        <h2 className="mt-4 text-2xl font-bold tracking-tight">Road repairs near you</h2>
        <p className="mb-5 mt-2 text-sm leading-6 text-slate-600">Browse sample reports for Bengaluru neighborhoods.</p>
        <GlowButton to="#citizen-repairs">View repair status <ArrowRight size={16} aria-hidden="true" /></GlowButton>
      </GlassCard>

      <section id="citizen-repairs" tabIndex={-1} aria-labelledby="citizen-repairs-title">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2 px-1">
          <h2 id="citizen-repairs-title" className="text-xl font-bold tracking-tight">Repair status</h2>
          <span className="text-xs font-semibold text-slate-600">Sample data</span>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          <RepairCard title="Junction resurfacing" ward="Indiranagar" status="in_progress" />
          <RepairCard title="Patchwork verification" ward="Jayanagar" status="completed" />
        </div>
      </section>

      <GlassCard id="citizen-updates" tabIndex={-1} className="p-6">
        <h2 className="text-xl font-bold tracking-tight">Repair updates</h2>
        <p className="mb-4 mt-2 text-sm leading-6 text-slate-600">See how a verified repair update will appear.</p>
        <GlowButton variant="secondary" onClick={() => notify({ title: 'Repair update preview', message: 'Patchwork verification is complete in Jayanagar.', tone: 'success' })}>
          <Bell size={16} aria-hidden="true" /> Preview update
        </GlowButton>
      </GlassCard>

      <nav aria-label="Citizen sections" className="citizen-dock frosted-chrome fixed left-1/2 z-[1050] flex w-[calc(100%-2rem)] max-w-[24rem] -translate-x-1/2 gap-1 rounded-full p-1.5 sm:w-[23rem]">
        {dockItems.map(({ hash: destination, label, icon: Icon }) => {
          const isActive = (hash || dockItems[0].hash) === destination;
          return (
            <Link key={destination} to={destination} aria-current={isActive ? 'location' : undefined} className={cn('flex min-h-12 flex-1 items-center justify-center gap-1.5 rounded-full px-2 text-xs font-bold', isActive ? 'bg-blue-100 text-blue-800' : 'text-slate-700 hover:bg-slate-100')}>
              <Icon size={17} aria-hidden="true" /> {label}
            </Link>
          );
        })}
      </nav>
    </div>
  );
}

function RepairCard({ title, ward, status }) {
  return (
    <GlassCard className="p-5">
      <StatusBadge status={status} />
      <h3 className="mt-3 font-bold">{title}</h3>
      <p className="mt-2 flex items-center gap-1.5 text-sm text-slate-600"><MapPin size={14} aria-hidden="true" /> {ward}</p>
    </GlassCard>
  );
}
