import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  ArrowUpRight,
  Cpu,
  Gauge,
  Layers,
  ListChecks,
  PlusCircle,
  Thermometer,
  Zap,
} from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card, CardHeader } from '../components/ui/Card'
import { StatCard } from '../components/ui/StatCard'
import { Button } from '../components/ui/Button'
import { StatusBadge, Badge } from '../components/ui/Badge'
import { ProgressBar } from '../components/ui/ProgressBar'
import { TelemetryChart } from '../charts/TelemetryChart'
import { useLive } from '../hooks/useLive'
import { jobsApi, usageApi } from '../services/api'
import type { Job, UsageSummary } from '../types'
import { formatDuration, formatMemory, formatNumber, relativeTime, shortId } from '../utils/format'
import { Spinner } from '../components/ui/Spinner'
import { cn } from '../utils/format'

export default function Overview() {
  const { gpu, history, connected, jobVersion } = useLive()
  const [jobs, setJobs] = useState<Job[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [usage, setUsage] = useState<UsageSummary | null>(null)
  const [loading, setLoading] = useState(true)
  const [metric, setMetric] = useState<'utilization' | 'memory' | 'temperature'>('utilization')

  useEffect(() => {
    let active = true
    const load = async () => {
      try {
        const [jobList, usageData] = await Promise.all([
          jobsApi.list({ page_size: 5 }),
          usageApi.summary(7),
        ])
        if (!active) return
        setJobs(jobList.items)
        setCounts(jobList.counts)
        setUsage(usageData)
      } catch {
        // Live context still renders GPU data if available.
      } finally {
        if (active) setLoading(false)
      }
    }
    void load()
    const timer = window.setInterval(load, 15_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [jobVersion])

  const info = gpu?.gpu
  const activeCount = (counts.running || 0) + (counts.queued || 0)
  const completed = (counts.succeeded || 0) + (counts.failed || 0) + (counts.timeout || 0)
  const chartColor =
    metric === 'utilization' ? '#22d3ee' : metric === 'memory' ? '#8b5cf6' : '#fb923c'
  const chartUnit = metric === 'temperature' ? '°C' : '%'
  const chartDomain: [number, number] = metric === 'temperature' ? [20, 100] : [0, 100]

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Client console"
        title="Overview"
        description="Live state of your private GPU node, admission pressure and recent workloads."
        actions={
          <>
            <div
              className={cn(
                'hidden items-center gap-2 rounded-full border px-3 py-1.5 text-[11px] font-medium sm:flex',
                connected
                  ? 'border-emerald-400/20 bg-emerald-500/[0.07] text-emerald-300'
                  : 'border-amber-400/20 bg-amber-500/[0.07] text-amber-300',
              )}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  connected ? 'animate-pulse bg-emerald-400' : 'bg-amber-400',
                )}
              />
              {connected ? 'Live telemetry' : 'Reconnecting'}
            </div>
            <Link to="/jobs/new">
              <Button icon={<PlusCircle className="h-4 w-4" />}>Create job</Button>
            </Link>
          </>
        }
      />

      {/* Node stage — studio GPU photo behind live node data */}
      <section className="glass relative overflow-hidden p-6 lg:min-h-[236px] lg:p-7">
        <img
          src="/assets/gpu-rtx-5060.jpg"
          alt=""
          aria-hidden="true"
          onError={(event) => {
            event.currentTarget.style.display = 'none'
          }}
          className="pointer-events-none absolute inset-0 h-full w-full select-none object-cover object-[72%_56%] opacity-95"
        />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#060a12] via-[#060a12]/85 to-[#060a12]/20" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#05070b]/75 via-transparent to-[#05070b]/25" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />

        <div className="relative z-10 max-w-[620px]">
          <div className="flex items-center gap-2 font-mono text-[10px] uppercase tracking-[0.22em] text-slate-500">
            <span className={cn('h-1.5 w-1.5 rounded-full', connected ? 'bg-emerald-400' : 'bg-amber-400')} />
            Private GPU node
          </div>
          <h2 className="mt-2 truncate text-xl font-semibold tracking-tight text-white sm:text-2xl">
            {info?.name ?? 'Detecting NVIDIA GPU…'}
          </h2>
          <p className="mt-1.5 font-mono text-[11px] text-slate-500">
            {info
              ? `${gpu?.provider ?? 'NVML'} · driver ${info.driver_version} · ${formatMemory(info.total_memory_mb)} VRAM`
              : 'Waiting for host telemetry'}
          </p>

          <div className="mt-4 flex flex-wrap gap-2">
            <Badge tone={gpu?.admission.allowed ? 'emerald' : 'amber'}>
              {gpu?.admission.allowed ? 'Admission open' : 'Admission gated'}
            </Badge>
            <Badge tone="slate">
              <Zap className="h-3 w-3" />
              {info?.power_draw_w ? `${info.power_draw_w.toFixed(0)} W draw` : 'Power —'}
            </Badge>
            <Badge tone="slate">
              <Thermometer className="h-3 w-3" />
              {info?.temperature_c ? `${info.temperature_c.toFixed(0)}°C` : 'Temp —'}
            </Badge>
          </div>

          <div className="mt-5 max-w-md">
            <div className="mb-1.5 flex items-center justify-between text-[10px] uppercase tracking-wider text-slate-500">
              <span>VRAM allocation</span>
              <span className="font-mono text-slate-400">
                {info ? `${formatMemory(info.used_memory_mb)} / ${formatMemory(info.total_memory_mb)}` : '—'}
              </span>
            </div>
            <div className="h-1.5 overflow-hidden rounded-full bg-black/45 shadow-[inset_0_1px_2px_rgba(0,0,0,0.8)]">
              <div
                className="h-full rounded-full bg-gradient-to-r from-cyan-400/80 to-sky-500/80 transition-all duration-700"
                style={{ width: `${Math.min(100, info?.memory_utilization_percent ?? 0)}%` }}
              />
            </div>
          </div>
        </div>
      </section>

      {gpu?.error && (
        <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] px-4 py-3 text-sm text-amber-200">
          <strong className="font-semibold">GPU telemetry unavailable.</strong> {gpu.error}. Jobs will
          remain queued until admission control can read the driver.
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard
          label="GPU utilization"
          value={info ? info.utilization_percent.toFixed(0) : '—'}
          suffix="%"
          icon={<Gauge />}
          progress={info?.utilization_percent ?? 0}
          hint={info ? info.name : 'No GPU detected'}
        />
        <StatCard
          label="VRAM usage"
          value={info ? formatMemory(info.used_memory_mb) : '—'}
          suffix={info ? `of ${formatMemory(info.total_memory_mb)}` : undefined}
          icon={<Layers />}
          accent="violet"
          progress={info?.memory_utilization_percent ?? 0}
          hint={info ? `${formatMemory(info.free_memory_mb)} free after driver reserve` : '—'}
        />
        <StatCard
          label="Temperature"
          value={info?.temperature_c ? info.temperature_c.toFixed(0) : '—'}
          suffix="°C"
          icon={<Thermometer />}
          accent={
            info?.temperature_c && info.temperature_c > 80
              ? 'rose'
              : info?.temperature_c && info.temperature_c > 70
                ? 'amber'
                : 'emerald'
          }
          progress={info?.temperature_c ? Math.min(100, (info.temperature_c / 90) * 100) : 0}
          hint={
            info?.power_draw_w
              ? `${info.power_draw_w.toFixed(0)} W draw${info.power_limit_w ? ` / ${info.power_limit_w.toFixed(0)} W cap` : ''}`
              : 'Power draw unavailable'
          }
        />
        <StatCard
          label="Active & queued"
          value={activeCount}
          suffix="jobs"
          icon={<ListChecks />}
          accent="amber"
          hint={`${counts.running || 0} running · ${counts.queued || 0} queued · ${completed} finished`}
        />
      </section>

      <section className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" glow="cyan">
          <CardHeader
            title="Live GPU telemetry"
            subtitle={
              info
                ? `${info.name} · driver ${info.driver_version} · ${gpu?.provider ?? 'driver'}`
                : 'Waiting for the NVIDIA driver'
            }
            action={
              <div className="flex rounded-lg border border-white/[0.07] bg-white/[0.025] p-0.5">
                {(['utilization', 'memory', 'temperature'] as const).map((value) => (
                  <button
                    key={value}
                    onClick={() => setMetric(value)}
                    className={cn(
                      'rounded-md px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider transition',
                      metric === value
                        ? 'bg-white/[0.08] text-cyan-200'
                        : 'text-slate-500 hover:text-slate-300',
                    )}
                  >
                    {value === 'utilization' ? 'Util' : value === 'memory' ? 'VRAM' : 'Temp'}
                  </button>
                ))}
              </div>
            }
          />
          <TelemetryChart
            data={history}
            dataKey={metric}
            color={chartColor}
            unit={chartUnit}
            domain={chartDomain}
            height={250}
          />
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.05] pt-4 sm:grid-cols-4">
            {[
              { label: 'Free VRAM', value: info ? formatMemory(info.free_memory_mb) : '—' },
              { label: 'GPU processes', value: info ? String(info.processes.length) : '—' },
              { label: 'System RAM', value: gpu ? `${gpu.system.memory_percent.toFixed(0)}% used` : '—' },
              { label: 'CPU load', value: gpu ? `${gpu.system.cpu_percent.toFixed(0)}%` : '—' },
            ].map((item) => (
              <div key={item.label}>
                <p className="text-[10px] uppercase tracking-wider text-slate-600">{item.label}</p>
                <p className="mt-1 font-mono text-sm text-slate-200">{item.value}</p>
              </div>
            ))}
          </div>
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader
              title="Admission control"
              subtitle="Conservative VRAM gating before every launch"
              action={
                <Badge tone={gpu?.admission.allowed ? 'emerald' : 'amber'}>
                  {gpu?.admission.allowed ? 'Admitting' : 'Gated'}
                </Badge>
              }
            />
            <div className="space-y-4">
              <div>
                <div className="mb-1.5 flex justify-between text-[11px] text-slate-500">
                  <span>Current headroom</span>
                  <span className="font-mono">
                    {info ? formatMemory(info.free_memory_mb) : '—'}
                  </span>
                </div>
                <ProgressBar
                  value={info?.free_memory_mb ?? 0}
                  max={info?.total_memory_mb ?? 4096}
                  tone="emerald"
                  showLabel
                />
              </div>
              <p className="rounded-xl border border-white/[0.06] bg-black/20 p-3 text-xs leading-relaxed text-slate-400">
                {gpu?.admission.reason ?? 'Waiting for GPU telemetry.'}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-slate-600">Safety margin</p>
                  <p className="mt-1 font-mono text-sm text-slate-200">
                    {gpu ? formatMemory(gpu.safety.safety_margin_mb) : '—'}
                  </p>
                </div>
                <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-slate-600">GPU slots</p>
                  <p className="mt-1 font-mono text-sm text-slate-200">
                    {gpu?.safety.max_concurrent_gpu_jobs ?? 1} concurrent
                  </p>
                </div>
              </div>
              <Link
                to="/gpu"
                className="inline-flex items-center gap-1.5 text-xs font-medium text-cyan-300 hover:text-cyan-200"
              >
                Inspect GPU <ArrowUpRight className="h-3.5 w-3.5" />
              </Link>
            </div>
          </Card>

          <Card>
            <CardHeader title="Usage snapshot" subtitle="Last 7 days" />
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-600">
                  <Zap className="h-3 w-3" /> GPU time
                </p>
                <p className="mt-1.5 font-mono text-lg text-cyan-200">
                  {formatDuration(usage?.totals.gpu_seconds ?? 0)}
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="flex items-center gap-1 text-[10px] uppercase tracking-wider text-slate-600">
                  <Activity className="h-3 w-3" /> Credits
                </p>
                <p className="mt-1.5 font-mono text-lg text-violet-200">
                  {formatNumber(usage?.totals.credits ?? 0, 3)}
                </p>
              </div>
            </div>
            <div className="mt-3 flex items-center justify-between text-[11px] text-slate-500">
              <span>Balance</span>
              <span className="font-mono text-slate-300">
                {formatNumber(usage?.credit_balance ?? 0, 2)} credits
              </span>
            </div>
            <Link
              to="/usage"
              className="mt-3 inline-flex items-center gap-1.5 text-xs font-medium text-violet-300 hover:text-violet-200"
            >
              Usage details <ArrowUpRight className="h-3.5 w-3.5" />
            </Link>
          </Card>
        </div>
      </section>

      <Card>
        <CardHeader
          title="Recent jobs"
          subtitle="Your latest submissions across GPU and CPU"
          action={
            <Link to="/jobs" className="text-xs font-medium text-slate-400 hover:text-cyan-300">
              View all
            </Link>
          }
        />
        {loading ? (
          <Spinner />
        ) : jobs.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-white/10 py-10 text-center">
            <Cpu className="h-6 w-6 text-slate-600" />
            <p className="text-sm text-slate-400">No jobs yet. Submit your first workload.</p>
            <Link to="/jobs/new">
              <Button variant="secondary" size="sm">
                Create job
              </Button>
            </Link>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Workload</th>
                  <th>Status</th>
                  <th>Runtime</th>
                  <th>Submitted</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {jobs.map((job) => (
                  <tr key={job.id}>
                    <td>
                      <p className="font-medium text-slate-200">{job.name}</p>
                      <p className="font-mono text-[10px] text-slate-600">{shortId(job.id)}</p>
                    </td>
                    <td>
                      <Badge tone={job.execution_target === 'gpu' ? 'cyan' : 'violet'}>
                        {job.workload_type}
                      </Badge>
                    </td>
                    <td><StatusBadge status={job.status} /></td>
                    <td className="font-mono text-xs">{formatDuration(job.duration_seconds)}</td>
                    <td className="text-xs text-slate-500">{relativeTime(job.created_at)}</td>
                    <td className="text-right">
                      <Link
                        to={`/jobs/${job.id}`}
                        className="text-xs font-medium text-cyan-300 hover:text-cyan-200"
                      >
                        Open
                      </Link>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </div>
  )
}
