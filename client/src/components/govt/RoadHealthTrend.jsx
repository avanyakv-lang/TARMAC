import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { useTheme } from '../../context/ThemeContext.jsx';
import { GlassCard } from '../ui/GlassCard.jsx';

export default function RoadHealthTrend({ chart }) {
  const { theme } = useTheme();
  const dark = theme === 'dark';
  const score = dark ? '#93c5fd' : '#2563eb';
  const repairs = dark ? '#6ee7b7' : '#059669';
  const tick = dark ? { fontSize: 11, fill: '#cbd5e1' } : { fontSize: 11 };
  const axis = dark ? { stroke: '#475569' } : undefined;
  const tooltip = dark ? {
    contentStyle: { background: '#0f172a', border: '1px solid #334155', borderRadius: 12 },
    labelStyle: { color: '#f8fafc' },
    cursor: { stroke: '#475569' },
  } : {};
  return <GlassCard className="p-4 sm:p-5">
      <details open>
        <summary className="cursor-pointer text-lg font-bold">Road Health Trend</summary>
        <p className="mt-1 text-xs text-slate-600">30-day road health score and daily verified repairs</p>
        {chart.length > 0 && <div className="mt-3 h-56 w-full min-w-0" aria-label="Road health and verified repairs over 30 days">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 320, height: 224 }}>
            <AreaChart data={chart} margin={{ top: 8, right: 10, left: -18 }}>
              <defs>
                <linearGradient id="govt-health-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={score} stopOpacity={0.28}/><stop offset="100%" stopColor={score} stopOpacity={0.02}/></linearGradient>
                <linearGradient id="govt-repairs-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor={repairs} stopOpacity={0.32}/><stop offset="100%" stopColor={repairs} stopOpacity={0.02}/></linearGradient>
              </defs>
              <CartesianGrid stroke={dark ? '#334155' : '#e2e8f0'} vertical={false} />
              <XAxis dataKey="date" tickFormatter={(date) => date.slice(5)} minTickGap={25} tick={tick} tickLine={axis} axisLine={axis} />
              <YAxis yAxisId="score" domain={[0, 100]} tick={tick} tickLine={axis} axisLine={axis} />
              <YAxis yAxisId="count" orientation="right" width={25} domain={[0, (max) => Math.max(1, max)]} allowDecimals={false} tick={tick} tickLine={axis} axisLine={axis} />
              <Tooltip {...tooltip} />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area yAxisId="score" dataKey="road_health_score" name="Road health score" stroke={score} fill="url(#govt-health-fill)" isAnimationActive={false} />
              <Area yAxisId="count" dataKey="repairs_completed" name="Verified repairs" stroke={repairs} fill="url(#govt-repairs-fill)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>}
      </details>
    </GlassCard>;
}
