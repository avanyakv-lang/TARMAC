import { useEffect, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { GlassCard } from './GlassCard.jsx';
import { cn } from '../../lib/cn.js';

const tones = {
  emerald: 'text-emerald-300 bg-signal-emerald/10',
  amber: 'text-amber-300 bg-traffic-amber/10',
  crimson: 'text-red-300 bg-hazard-crimson/10',
  cyan: 'text-cyan-300 bg-agnes-cyan/10',
};

/**
 * @param {{label: string, value: number, icon: import('lucide-react').LucideIcon,
 *   tone?: keyof typeof tones, delta?: number, deltaIsPositive?: boolean,
 *   sparkline?: number[], suffix?: string, precision?: number}} props
 */
export function MetricTile({ label, value, icon: Icon, tone = 'cyan', delta, deltaIsPositive = delta > 0, sparkline, suffix = '', precision = 0 }) {
  const reduceMotion = useReducedMotion();
  const [displayValue, setDisplayValue] = useState(reduceMotion ? value : 0);
  const formatter = new Intl.NumberFormat('en-IN', {
    minimumFractionDigits: precision,
    maximumFractionDigits: precision,
  });

  useEffect(() => {
    if (reduceMotion) return undefined;
    const controls = animate(0, value, { duration: 0.8, ease: 'easeOut', onUpdate: setDisplayValue });
    return () => controls.stop();
  }, [reduceMotion, value]);

  const Trend = delta === 0 ? Minus : delta > 0 ? ArrowUpRight : ArrowDownRight;

  return (
    <GlassCard hover className="min-w-0 p-5">
      <div className="flex items-start justify-between gap-3">
        <span className={cn('grid size-10 place-items-center rounded-xl', tones[tone])}><Icon size={18} aria-hidden="true" /></span>
        {delta !== undefined && (
          <span className={cn('inline-flex items-center gap-1 rounded-full px-2 py-1 font-mono text-[11px] font-medium',
            delta === 0 ? 'bg-white/5 text-slate-300' : deltaIsPositive ? tones.emerald : tones.crimson)}>
            <Trend size={12} aria-hidden="true" />{delta > 0 && '+'}{delta}%
          </span>
        )}
      </div>
      <h2 className="mt-5 text-sm font-medium text-slate-400">{label}</h2>
      <div className="mt-1 flex items-end justify-between gap-2">
        <p className="font-mono text-[clamp(1.55rem,3.5vw,2rem)] font-semibold tabular-nums tracking-tight">
          <span className="sr-only">{formatter.format(value)}{suffix}</span>
          <span aria-hidden="true">{formatter.format(reduceMotion ? value : displayValue)}{suffix}</span>
        </p>
        {sparkline?.length > 1 && <Sparkline values={sparkline} tone={tone} />}
      </div>
    </GlassCard>
  );
}

function Sparkline({ values, tone }) {
  const min = Math.min(...values);
  const range = Math.max(...values) - min || 1;
  const points = values.map((value, index) => {
    const x = 2 + (index / (values.length - 1)) * 74;
    const y = 30 - ((value - min) / range) * 26;
    return [x, y].join(',');
  }).join(' ');

  return (
    <svg viewBox="0 0 78 34" aria-hidden="true" className={cn('h-8 w-[4.5rem] shrink-0 bg-transparent', tones[tone])}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
