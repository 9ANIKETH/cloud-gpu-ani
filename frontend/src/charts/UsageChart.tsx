import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { DailyUsage } from '../types'
import { formatNumber } from '../utils/format'

function UsageTooltip({ active, payload, label }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="glass-strong px-3 py-2 text-xs">
      <p className="mb-1.5 text-slate-400">{label}</p>
      {payload.map((entry: any) => (
        <p key={entry.dataKey} className="flex items-center justify-between gap-4 font-mono text-slate-200">
          <span style={{ color: entry.color }}>{entry.name}</span>
          <span>
            {formatNumber(entry.value, 2)}
            {entry.dataKey === 'credits' ? ' cr' : ' s'}
          </span>
        </p>
      ))}
    </div>
  )
}

export function UsageChart({ data, height = 260 }: { data: DailyUsage[]; height?: number }) {
  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ top: 8, right: 8, left: -20, bottom: 0 }}>
          <CartesianGrid stroke="rgba(148,163,184,0.07)" vertical={false} />
          <XAxis
            dataKey="date"
            tickFormatter={(value) =>
              new Date(`${value}T00:00:00`).toLocaleDateString(undefined, {
                month: 'short',
                day: 'numeric',
              })
            }
            tick={{ fill: '#64748b', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
          />
          <YAxis
            tick={{ fill: '#64748b', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            width={46}
          />
          <Tooltip content={<UsageTooltip />} cursor={{ fill: 'rgba(255,255,255,0.03)' }} />
          <Legend
            wrapperStyle={{ fontSize: 11, color: '#94a3b8', paddingTop: 8 }}
            iconType="circle"
            iconSize={8}
          />
          <Bar dataKey="gpu_seconds" name="GPU seconds" stackId="seconds" fill="#22d3ee" radius={[3, 3, 0, 0]} />
          <Bar dataKey="cpu_seconds" name="CPU seconds" stackId="seconds" fill="#8b5cf6" radius={[3, 3, 0, 0]} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  )
}
