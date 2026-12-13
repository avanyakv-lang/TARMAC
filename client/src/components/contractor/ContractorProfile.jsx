import { motion, useReducedMotion } from 'framer-motion';
import { ShieldCheck, Wallet } from 'lucide-react';
import { useTheme } from '../../context/ThemeContext.jsx';
import { GlassCard } from '../ui/GlassCard.jsx';
import { MetricTile } from '../ui/MetricTile.jsx';

const amount = (milestones) => milestones.reduce((paise, milestone) => paise + Math.round(milestone.amount_inr * 100), 0) / 100;

export function ContractorProfile({ user, jobs, compact }) {
  const reduced = useReducedMotion();
  const { theme } = useTheme();
  const dark = theme === 'dark';
  const verified = user.completed_jobs_count;
  const target = Math.min(2, verified);
  const released = amount(jobs.flatMap(({ milestones }) => milestones.filter(({ status }) => status === 'released')));
  const held = amount(jobs.filter(({ tender }) => tender.status === 'warranty_hold')
    .flatMap(({ milestones }) => milestones.filter(({ stage, status }) => stage === 'warranty_20' && status === 'locked')));

  return <section aria-label="Contractor profile" className={'grid grid-cols-2 gap-3' + (compact ? '' : ' sm:gap-5 lg:grid-cols-[1.65fr_1fr_1fr]')}>
    <GlassCard className={'col-span-2 flex min-w-0 items-center gap-4 p-4' + (compact ? '' : ' sm:gap-6 sm:p-6 lg:col-span-1')}>
      <svg viewBox="0 0 120 112" className="w-24 shrink-0 sm:w-32" role="img" aria-label={'Trust Score ' + user.trust_score + ' out of 100'}>
        <defs><linearGradient id="contractor-gauge" x1="0%" y1="100%" x2="85%" y2="0%"><stop stopColor={dark ? '#60a5fa' : '#2563eb'} /><stop offset="1" stopColor={dark ? '#34d399' : '#059669'} /></linearGradient></defs>
        <path d="M 25 89 A 46 46 0 1 1 95 89" pathLength="100" fill="none" stroke={dark ? '#334155' : '#e2e8f0'} strokeWidth="9" strokeLinecap="round" />
        {user.trust_score > 0 && <motion.path d="M 25 89 A 46 46 0 1 1 95 89" pathLength="100" fill="none" stroke="url(#contractor-gauge)" strokeWidth="9" strokeLinecap="round" initial={{ strokeDasharray: reduced ? user.trust_score + ' 100' : '0 100' }}
          animate={{ strokeDasharray: user.trust_score + ' 100' }} transition={{ duration: reduced ? 0 : 0.45 }} />}
        <text x="60" y="66" textAnchor="middle" className="fill-ink font-mono text-3xl font-semibold">{user.trust_score}</text>
        <text x="60" y="82" textAnchor="middle" className="fill-slate-600 text-[10px] font-bold">Trust Score</text>
      </svg>
      <div className="min-w-0 flex-1">
        <h2 className="break-words text-lg font-bold leading-tight sm:text-xl">{user.name}</h2>
        <p className="mt-2 text-xs font-bold text-indigo-800">KYC Tier {user.kyc_tier} · {user.kyc_tier >= 2 ? 'Corridor Certified' : 'Starter'}</p>
        <label className="mt-3 block text-xs text-slate-600">
          {user.kyc_tier >= 2 ? verified + ' verified jobs · Corridor access unlocked' : target + ' / 2 verified starter jobs to unlock Tier 2'}
          <progress value={user.kyc_tier >= 2 ? 2 : target} max={2} className="mt-1.5 block h-2 w-full overflow-hidden rounded-full bg-slate-100 [&::-webkit-progress-bar]:bg-slate-100 [&::-webkit-progress-value]:bg-emerald-600 [&::-moz-progress-bar]:bg-emerald-600" />
        </label>
      </div>
    </GlassCard>
    <>
      <MetricTile label="Total Escrow Released (₹)" value={released} precision={2} icon={Wallet} tone="emerald" valueClassName="break-all font-mono text-[clamp(1.25rem,3vw,2.25rem)]" />
      <MetricTile label="Held in 60-Day Warranty (₹)" value={held} precision={2} icon={ShieldCheck} tone="amber" valueClassName="break-all font-mono text-[clamp(1.25rem,3vw,2.25rem)]" />
    </>
  </section>;
}
