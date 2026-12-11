import { useEffect, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { GlassCard } from './GlassCard.jsx';
import { cn } from '../../lib/cn.js';

const tones = {
  emerald: { ink: 'text-emerald-700', tint: 'bg-emerald-50' },
  amber: { ink: 'text-amber-800', tint: 'bg-amber-50' },
  crimson: { ink: 'text-rose-700', tint: 'bg-rose-50' },
  cyan: { ink: 'text-blue-700', tint: 'bg-blue-50' },
};

/**
 * @param {{label: string, value: number, icon: import('lucide-react').LucideIcon,
 *   tone?: keyof typeof tones, delta?: number, deltaIsPositive?: boolean,
 *   sparkline?: number[], suffix?: string, precision?: number, valueClassName?: string}} props
 */
export function MetricTile({ label, value, icon: Icon, tone = 'cyan', delta, deltaIsPositive = delta > 0, sparkline, suffix = '', precision = 0, valueClassName }) {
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

  const trendTone = deltaIsPositive ? tones.emerald : tones.crimson;

  return (
    <GlassCard hover className="flex min-h-[150px] min-w-0 flex-col p-4 sm:min-h-[168px] sm:p-5 lg:p-6">
      <div className="flex items-start justify-between gap-3">
        <span className={cn('grid size-9 place-items-center rounded-[12px] sm:size-10', tones[tone].ink, tones[tone].tint)}><Icon size={18} aria-hidden="true" /></span>
        {delta !== undefined && (
          <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-1 text-[10px] font-bold sm:px-2 sm:text-xs',
            delta === 0 ? 'bg-slate-100 text-slate-600' : [trendTone.ink, trendTone.tint])}>
            <Trend size={12} aria-hidden="true" />{delta > 0 && '+'}{delta}%
          </span>
        )}
      </div>
      <h3 className="mb-2 mt-4 text-xs font-semibold text-slate-600 sm:text-sm">{label}</h3>
      <div className="mt-auto flex items-end justify-between gap-2">
        <p className={cn('text-[clamp(1.8rem,4vw,2.5rem)] font-bold leading-none tracking-[-0.03em] text-ink tabular-nums', valueClassName)}>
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
    <svg viewBox="0 0 78 34" aria-hidden="true" className={cn('h-6 w-[2.25rem] shrink-0 sm:h-8 sm:w-[4rem]', tones[tone].ink)}>
      <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
    </svg>
  );
}
