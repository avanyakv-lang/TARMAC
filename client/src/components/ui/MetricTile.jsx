import { useEffect, useState } from 'react';
import { animate, useReducedMotion } from 'framer-motion';
import { ArrowDownRight, ArrowUpRight, Minus } from 'lucide-react';
import { GlassCard } from './GlassCard.jsx';
import { cn } from '../../lib/cn.js';

const tones = {
  emerald: { ink: 'text-emerald-700 dark:text-emerald-400', tint: 'bg-emerald-50 dark:bg-emerald-500/10', stroke: '#10b981' },
  amber: { ink: 'text-amber-800 dark:text-amber-400', tint: 'bg-amber-50 dark:bg-amber-500/10', stroke: '#f59e0b' },
  crimson: { ink: 'text-rose-700 dark:text-[#ff4a1c]', tint: 'bg-rose-50 dark:bg-[#ff4a1c]/12', stroke: '#ff4a1c' },
  cyan: { ink: 'text-blue-700 dark:text-[#ff4a1c]', tint: 'bg-blue-50 dark:bg-[#ff4a1c]/12', stroke: '#ff4a1c' },
};

/**
 * @param {{label: string, code?: string, value: number, icon: import('lucide-react').LucideIcon,
 *   tone?: keyof typeof tones, delta?: number, deltaIsPositive?: boolean,
 *   sparkline?: number[], viz?: 'sparkline' | 'ring' | 'bar' | 'number', vizRatio?: number,
 *   suffix?: string, precision?: number, valueClassName?: string}} props
 */
export function MetricTile({ label, code, value, icon: Icon, tone = 'cyan', delta, deltaIsPositive = delta > 0, sparkline, viz = 'sparkline', vizRatio = 0.72, suffix = '', precision = 0, valueClassName }) {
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
    <GlassCard hover className="flex min-h-[154px] min-w-0 flex-col p-4 sm:min-h-[172px] sm:p-5 lg:p-6">
      <div className="flex items-start justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className={cn('grid size-8 shrink-0 place-items-center rounded-[10px] border border-current/15 sm:size-9', tones[tone].ink, tones[tone].tint)}><Icon size={16} aria-hidden="true" /></span>
          {code && <span className="truncate font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-slate-600 dark:text-[#8a8a93]">{code}</span>}
        </div>
        {delta !== undefined && (
          <span className={cn('inline-flex shrink-0 items-center gap-1 rounded-full px-1.5 py-1 font-mono text-[10px] font-bold sm:px-2 sm:text-xs',
            delta === 0 ? 'bg-slate-100 text-slate-600' : [trendTone.ink, trendTone.tint])}>
            <Trend size={12} aria-hidden="true" />{delta > 0 && '+'}{delta}%
          </span>
        )}
      </div>
      <h3 className="mb-2 mt-3 font-mono text-[11px] font-semibold uppercase tracking-[0.12em] text-slate-600 dark:text-[#8a8a93] sm:text-xs">{label}</h3>
      <div className="mt-auto flex items-end justify-between gap-2">
        <p className={cn('font-mono text-[clamp(1.65rem,3.6vw,2.35rem)] font-bold leading-none tracking-[-0.03em] text-ink tabular-nums', valueClassName)}>
          <span className="sr-only">{formatter.format(value)}{suffix}</span>
          <span aria-hidden="true">{formatter.format(reduceMotion ? value : displayValue)}{suffix}</span>
        </p>
        {sparkline?.length > 1 ? <Sparkline values={sparkline} tone={tone} />
          : viz === 'ring' ? <DotRing ratio={vizRatio} stroke={tones[tone].stroke} />
          : viz === 'bar' ? <BarMeter ratio={vizRatio} stroke={tones[tone].stroke} />
          : null}
      </div>
    </GlassCard>
  );
}

function DotRing({ ratio, stroke }) {
  const clamped = Math.max(0.12, Math.min(1, ratio));
  const r = 13;
  const circ = 2 * Math.PI * r;
  return (
    <svg viewBox="0 0 36 36" aria-hidden="true" className="size-9 shrink-0">
      <circle cx="18" cy="18" r={r} fill="none" stroke="currentColor" strokeOpacity="0.14" strokeWidth="3" strokeDasharray="2 3" />
      <circle cx="18" cy="18" r={r} fill="none" stroke={stroke} strokeWidth="3" strokeLinecap="round"
        strokeDasharray={`${circ * clamped} ${circ}`} transform="rotate(-90 18 18)" />
    </svg>
  );
}

function BarMeter({ ratio, stroke }) {
  const bars = [0.45, 0.72, 0.55, 0.9, 0.68];
  const activeCount = Math.max(1, Math.round(ratio * bars.length));
  return (
    <svg viewBox="0 0 44 26" aria-hidden="true" className="h-6 w-11 shrink-0">
      {bars.map((h, i) => (
        <rect key={i} x={i * 9} y={26 * (1 - h)} width="5" height={26 * h} rx="1.5"
          fill={i < activeCount ? stroke : 'currentColor'} fillOpacity={i < activeCount ? 0.9 : 0.16} />
      ))}
    </svg>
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
