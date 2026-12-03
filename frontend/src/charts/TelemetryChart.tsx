import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { MetricPoint } from '../types'
import { formatNumber } from '../utils/format'

interface TelemetryChartProps {
  data: MetricPoint[]
  dataKey: 'utilization' | 'memory' | 'temperature' | 'power'
  color?: string
  unit?: string
  domain?: [number, number]
  height?: number
  label?: string
}

function valueFor(point: MetricPoint, key: TelemetryChartProps['dataKey']): number {
  switch (key) {
    case 'utilization':
      return point.utilization
    case 'memory':
      return point.memory_total_mb > 0
        ? (point.memory_used_mb / point.memory_total_mb) * 100
        : 0
    case 'temperature':
      return point.temperature_c ?? 0
    case 'power':
      return point.power_w ?? 0
  }
}

function ChartTooltip({ active, payload, label, unit }: any) {
  if (!active || !payload?.length) return null
  return (
    <div className="glass-strong px-3 py-2 text-xs">
      <p className="mb-1 text-slate-500">
        {new Date(label).toLocaleTimeString(undefined, {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        })}
      </p>
      <p className="font-mono text-slate-100">
        {formatNumber(payload[0].value, 1)}
        <span className="ml-1 text-slate-400">{unit}</span>
      </p>
    </div>
  )
}

export function TelemetryChart({
  data,
  dataKey,
  color = '#22d3ee',
  unit = '%',
  domain = [0, 100],
  height = 220,
  label,
}: TelemetryChartProps) {
  const prepared = data.map((point) => ({
    ...point,
    value: Number(valueFor(point, dataKey).toFixed(2)),
  }))
  const gradientId = `grad-${dataKey}-${color.replace('#', '')}`

  return (
    <div style={{ height }} className="w-full">
      <ResponsiveContainer width="100%" height="100%">
        <AreaChart data={prepared} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}>
          <defs>
            <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={color} stopOpacity={0.35} />
              <stop offset="100%" stopColor={color} stopOpacity={0.02} />
            </linearGradient>
          </defs>
          <CartesianGrid stroke="rgba(148,163,184,0.07)" vertical={false} />
          <XAxis
            dataKey="t"
            tickFormatter={(value) =>
              new Date(value).toLocaleTimeString(undefined, {
                hour: '2-digit',
                minute: '2-digit',
              })
            }
            tick={{ fill: '#64748b', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            minTickGap={40}
          />
          <YAxis
            domain={domain}
            tick={{ fill: '#64748b', fontSize: 10 }}
            axisLine={false}
            tickLine={false}
            width={46}
          />
          <Tooltip content={<ChartTooltip unit={unit} />} />
          <Area
            type="monotone"
            dataKey="value"
            name={label ?? dataKey}
            stroke={color}
            strokeWidth={2}
            fill={`url(#${gradientId})`}
            isAnimationActive={false}
            dot={false}
          />
        </AreaChart>
      </ResponsiveContainer>
    </div>
  )
}
