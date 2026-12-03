import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  Cpu,
  Info,
  ListChecks,
  Timer,
  Zap,
} from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card, CardHeader } from '../components/ui/Card'
import { StatCard } from '../components/ui/StatCard'
import { Badge } from '../components/ui/Badge'
import { Spinner } from '../components/ui/Spinner'
import { EmptyState } from '../components/ui/EmptyState'
import { UsageChart } from '../charts/UsageChart'
import { ApiError, usageApi } from '../services/api'
import type { UsageSummary } from '../types'
import { formatDateTime, formatDuration, formatNumber, shortId } from '../utils/format'

export default function Usage() {
  const [days, setDays] = useState(14)
  const [data, setData] = useState<UsageSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    usageApi
      .summary(days)
      .then((summary) => {
        if (active) {
          setData(summary)
          setError(null)
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.detail : 'Unable to load usage')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [days])

  const pricing = data?.pricing ?? {}
  const gpuRate = Number(pricing.gpu_credits_per_second ?? 0)
  const cpuRate = Number(pricing.cpu_credits_per_second ?? 0)

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Billing"
        title="Usage & credits"
        description="Metering is derived from actual container runtime. GPU time is billed per second only while a job is running."
        actions={
          <div className="flex rounded-lg border border-white/[0.07] bg-white/[0.025] p-0.5">
            {[7, 14, 30, 90].map((value) => (
              <button
                key={value}
                onClick={() => setDays(value)}
                className={
                  days === value
                    ? 'rounded-md bg-white/[0.08] px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-cyan-200'
                    : 'rounded-md px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider text-slate-500 hover:text-slate-300'
                }
              >
                {value}d
              </button>
            ))}
          </div>
        }
      />

      {error && (
        <div className="rounded-2xl border border-rose-400/20 bg-rose-500/[0.06] px-4 py-3 text-sm text-rose-200">
          {error}
        </div>
      )}

      {loading && !data ? (
        <Spinner />
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Credit balance"
              value={formatNumber(data?.credit_balance ?? 0, 2)}
              suffix="credits"
              icon={<Zap />}
              accent="amber"
              hint="Charged when a job finalises"
            />
            <StatCard
              label="GPU seconds"
              value={formatDuration(data?.totals.gpu_seconds ?? 0)}
              icon={<Activity />}
              hint={`${formatNumber(data?.totals.gpu_seconds ?? 0, 2)} s metered`}
            />
            <StatCard
              label="CPU seconds"
              value={formatDuration(data?.totals.cpu_seconds ?? 0)}
              icon={<Cpu />}
              accent="violet"
              hint={`${formatNumber(data?.totals.cpu_seconds ?? 0, 2)} s metered`}
            />
            <StatCard
              label="Credits used"
              value={formatNumber(data?.totals.credits ?? 0, 3)}
              suffix={`/ ${days}d`}
              icon={<BarChart3 />}
              accent="emerald"
              hint={`${data?.totals.jobs ?? 0} jobs in window`}
            />
          </section>

          <Card>
            <CardHeader
              title="Compute time by day"
              subtitle="Stacked GPU and CPU seconds actually consumed"
              action={<Badge tone="slate">{days} day window</Badge>}
            />
            {data && data.daily.length > 0 ? (
              <UsageChart data={data.daily} />
            ) : (
              <EmptyState
                title="No metered usage in this window"
                description="Run a job and its consumption will appear here once the scheduler finalises it."
                icon={<BarChart3 className="h-6 w-6" />}
              />
            )}
          </Card>

          <section className="grid gap-4 xl:grid-cols-[1.5fr_1fr]">
            <Card className="p-0">
              <div className="px-5 pt-5">
                <CardHeader
                  title="Recent charges"
                  subtitle="Per-job metering records"
                  action={
                    <Link
                      to="/jobs"
                      className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-cyan-300"
                    >
                      All jobs <ArrowUpRight className="h-3 w-3" />
                    </Link>
                  }
                />
              </div>
              {data && data.recent.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th className="px-5">Job</th>
                        <th>Target</th>
                        <th>GPU s</th>
                        <th>CPU s</th>
                        <th>Credits</th>
                        <th className="pr-5">When</th>
                      </tr>
                    </thead>
                    <tbody>
                      {data.recent.map((record) => (
                        <tr key={`${record.job_id}-${record.created_at}`}>
                          <td className="px-5">
                            <Link
                              to={`/jobs/${record.job_id}`}
                              className="font-medium text-slate-200 hover:text-cyan-300"
                            >
                              {record.job_name ?? shortId(record.job_id)}
                            </Link>
                            <p className="font-mono text-[10px] text-slate-600">
                              {shortId(record.job_id)}
                            </p>
                          </td>
                          <td>
                            <Badge tone={record.execution_target === 'gpu' ? 'cyan' : 'violet'}>
                              {record.execution_target}
                            </Badge>
                          </td>
                          <td className="font-mono text-xs">{record.gpu_seconds.toFixed(2)}</td>
                          <td className="font-mono text-xs">{record.cpu_seconds.toFixed(2)}</td>
                          <td className="font-mono text-xs text-amber-200">
                            {record.credits.toFixed(4)}
                          </td>
                          <td className="pr-5 text-xs text-slate-500">
                            {formatDateTime(record.created_at)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="p-5">
                  <EmptyState
                    title="Nothing billed yet"
                    description="Charges appear after a job finishes or is cancelled."
                    icon={<ListChecks className="h-6 w-6" />}
                  />
                </div>
              )}
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader title="Rate card" subtitle="Per second of metered runtime" />
                <div className="space-y-3">
                  <div className="flex items-center justify-between rounded-xl border border-cyan-400/15 bg-cyan-500/[0.06] px-3.5 py-3">
                    <span className="flex items-center gap-2 text-xs text-slate-300">
                      <Activity className="h-3.5 w-3.5 text-cyan-300" /> GPU second
                    </span>
                    <span className="font-mono text-sm text-cyan-200">
                      {gpuRate.toFixed(4)} cr
                    </span>
                  </div>
                  <div className="flex items-center justify-between rounded-xl border border-violet-400/15 bg-violet-500/[0.06] px-3.5 py-3">
                    <span className="flex items-center gap-2 text-xs text-slate-300">
                      <Cpu className="h-3.5 w-3.5 text-violet-300" /> CPU second
                    </span>
                    <span className="font-mono text-sm text-violet-200">
                      {cpuRate.toFixed(5)} cr
                    </span>
                  </div>
                </div>
                <p className="mt-3 flex items-start gap-2 text-[11px] leading-relaxed text-slate-500">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-600" />
                  Rates are set by the administrator. Current balance:{' '}
                  <span className="font-mono text-slate-300">
                    {formatNumber(data?.credit_balance ?? 0, 2)} credits
                  </span>
                  .
                </p>
              </Card>

              <Card>
                <CardHeader title="Metering principles" subtitle="No simulated numbers" />
                <ul className="space-y-2.5 text-[11px] leading-relaxed text-slate-400">
                  <li className="flex gap-2">
                    <Timer className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400/70" />
                    Timers come from container start and stop events, not client-reported values.
                  </li>
                  <li className="flex gap-2">
                    <Zap className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-400/70" />
                    GPU seconds are recorded only when the job actually had device access.
                  </li>
                  <li className="flex gap-2">
                    <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
                    Queued time is free. Failed startup before the process begins is not billed.
                  </li>
                </ul>
              </Card>
            </div>
          </section>
        </>
      )}
    </div>
  )
}
