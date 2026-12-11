import { Area, AreaChart, CartesianGrid, Legend, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { GlassCard } from '../ui/GlassCard.jsx';

export default function RoadHealthTrend({ chart }) {
  return <GlassCard className="p-4 sm:p-5">
      <details open>
        <summary className="cursor-pointer text-lg font-bold">Road Health Trend</summary>
        <p className="mt-1 text-xs text-slate-600">30-day road health score and daily verified repairs</p>
        {chart.length > 0 && <div className="mt-3 h-56 w-full min-w-0" aria-label="Road health and verified repairs over 30 days">
          <ResponsiveContainer width="100%" height="100%" minWidth={0} initialDimension={{ width: 320, height: 224 }}>
            <AreaChart data={chart} margin={{ top: 8, right: 10, left: -18 }}>
              <defs>
                <linearGradient id="govt-health-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#2563eb" stopOpacity={0.28}/><stop offset="100%" stopColor="#2563eb" stopOpacity={0.02}/></linearGradient>
                <linearGradient id="govt-repairs-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#059669" stopOpacity={0.32}/><stop offset="100%" stopColor="#059669" stopOpacity={0.02}/></linearGradient>
              </defs>
              <CartesianGrid stroke="#e2e8f0" vertical={false} />
              <XAxis dataKey="date" tickFormatter={(date) => date.slice(5)} minTickGap={25} tick={{ fontSize: 11 }} />
              <YAxis yAxisId="score" domain={[0, 100]} tick={{ fontSize: 11 }} />
              <YAxis yAxisId="count" orientation="right" width={25} domain={[0, (max) => Math.max(1, max)]} allowDecimals={false} tick={{ fontSize: 11 }} />
              <Tooltip />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Area yAxisId="score" dataKey="road_health_score" name="Road health score" stroke="#2563eb" fill="url(#govt-health-fill)" isAnimationActive={false} />
              <Area yAxisId="count" dataKey="repairs_completed" name="Verified repairs" stroke="#059669" fill="url(#govt-repairs-fill)" isAnimationActive={false} />
            </AreaChart>
          </ResponsiveContainer>
        </div>}
      </details>
    </GlassCard>;
}
