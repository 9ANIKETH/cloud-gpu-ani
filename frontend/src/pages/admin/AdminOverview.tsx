import { useCallback, useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Gauge,
  HardDrive,
  ListChecks,
  RefreshCw,
  ShieldCheck,
  Users,
  Zap,
} from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Card, CardHeader } from '../../components/ui/Card'
import { StatCard } from '../../components/ui/StatCard'
import { Button } from '../../components/ui/Button'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'
import { TelemetryChart } from '../../charts/TelemetryChart'
import { useLive } from '../../hooks/useLive'
import { useToast } from '../../components/ui/Toast'
import { adminApi, ApiError } from '../../services/api'
import type { AdminOverview as OverviewData, Job } from '../../types'
import {
  formatDateTime,
  formatDuration,
  formatMemory,
  formatNumber,
  relativeTime,
  shortId,
} from '../../utils/format'

export default function AdminOverview() {
  const { gpu, history } = useLive()
  const { toast } = useToast()
  const [data, setData] = useState<OverviewData | null>(null)
  const [jobs, setJobs] = useState<Job[]>([])
  const [loading, setLoading] = useState(true)
  const [probing, setProbing] = useState(false)
  const [scheduler, setScheduler] = useState<Record<string, unknown> | null>(null)

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const [overview, jobList, schedulerStatus] = await Promise.all([
          adminApi.overview(),
          adminApi.jobs({ page_size: 6 }),
          adminApi.scheduler(),
        ])
        setData(overview)
        setJobs(jobList.items)
        setScheduler(schedulerStatus)
      } catch (error) {
        if (!silent) toast(error instanceof ApiError ? error.detail : 'Unable to load overview', 'error')
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [toast],
  )

  useEffect(() => {
    void load()
    const timer = window.setInterval(() => void load(true), 15_000)
    return () => window.clearInterval(timer)
  }, [load])

  const probe = async () => {
    setProbing(true)
    try {
      const result = await adminApi.probe()
      toast(
        result.ready ? 'Sandbox probe succeeded — execution is available' : `Sandbox not ready: ${result.reason}`,
        result.ready ? 'success' : 'error',
      )
      await load(true)
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Probe failed', 'error')
    } finally {
      setProbing(false)
    }
  }

  const info = gpu?.gpu ?? (data?.gpu?.gpu ?? null)
  const schedulerInfo = scheduler as
    | {
        running?: boolean
        active_gpu?: number
        active_cpu?: number
        gpu_slots?: number
        cpu_slots?: number
        queue_backend?: string
        strategy?: string
        last_error?: string | null
        sandbox?: {
          ready?: boolean
          reason?: string
          images?: Record<string, boolean>
        }
      }
    | null
  const sandboxInfo = schedulerInfo?.sandbox ?? null
  const imageStates = Object.values(sandboxInfo?.images ?? {})
  const imagesReady = imageStates.filter(Boolean).length
  const sandboxReady = Boolean(sandboxInfo?.ready)

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="Platform overview"
        description="Whole-platform health, GPU pressure and scheduler state. Every value is sourced from the host."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => void load()}
            >
              Refresh
            </Button>
            <Button
              size="sm"
              loading={probing}
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              onClick={() => void probe()}
            >
              Probe sandbox
            </Button>
          </>
        }
      />

      {loading && !data ? (
        <Spinner />
      ) : (
        <>
          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Clients"
              value={data?.users_total ?? 0}
              suffix={`${data?.users_active ?? 0} active`}
              icon={<Users />}
              hint="Registered accounts"
            />
            <StatCard
              label="Jobs"
              value={data?.jobs_total ?? 0}
              suffix="all time"
              icon={<ListChecks />}
              accent="violet"
              hint={`${data?.jobs_running ?? 0} running · ${data?.jobs_queued ?? 0} queued`}
            />
            <StatCard
              label="GPU seconds"
              value={formatDuration(data?.gpu_seconds_total ?? 0)}
              icon={<Zap />}
              accent="emerald"
              hint="Metered across all clients"
            />
            <StatCard
              label="Credits billed"
              value={formatNumber(data?.credits_total ?? 0, 2)}
              icon={<Activity />}
              accent="amber"
              hint={`${data?.jobs_failed ?? 0} failed jobs recorded`}
            />
          </section>

          <section className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2" glow="cyan">
              <CardHeader
                title="Device telemetry"
                subtitle={
                  info
                    ? `${info.name} · ${formatMemory(info.total_memory_mb)} · driver ${info.driver_version}`
                    : 'No GPU detected'
                }
                action={<Badge tone={info ? 'emerald' : 'rose'}>{info ? 'online' : 'offline'}</Badge>}
              />
              {info ? (
                <>
                  <TelemetryChart data={history} dataKey="utilization" height={200} />
                  <div className="mt-4 grid grid-cols-2 gap-3 border-t border-white/[0.05] pt-4 sm:grid-cols-4">
                    {[
                      ['Util', `${info.utilization_percent.toFixed(0)}%`],
                      ['VRAM', `${formatMemory(info.used_memory_mb)} / ${formatMemory(info.total_memory_mb)}`],
                      ['Free', formatMemory(info.free_memory_mb)],
                      ['Temp', info.temperature_c ? `${info.temperature_c.toFixed(0)}°C` : '—'],
                    ].map(([label, value]) => (
                      <div key={label}>
                        <p className="text-[10px] uppercase tracking-wider text-slate-600">{label}</p>
                        <p className="mt-1 font-mono text-sm text-slate-200">{value}</p>
                      </div>
                    ))}
                  </div>
                </>
              ) : (
                <div className="flex items-center gap-2 rounded-xl border border-rose-400/20 bg-rose-500/[0.06] p-4 text-sm text-rose-200">
                  <AlertTriangle className="h-4 w-4" /> The NVIDIA driver is not reporting a device. GPU jobs
                  will remain queued.
                </div>
              )}
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader title="Scheduler" subtitle="Runtime diagnostics" />
                <div className="space-y-2.5 text-xs">
                  {[
                    ['State', schedulerInfo?.running ? 'running' : 'stopped'],
                    ['Queue backend', schedulerInfo?.queue_backend ?? 'unknown'],
                    [
                      'GPU slots',
                      `${schedulerInfo?.active_gpu ?? 0} / ${schedulerInfo?.gpu_slots ?? 0} in use`,
                    ],
                    [
                      'CPU slots',
                      `${schedulerInfo?.active_cpu ?? 0} / ${schedulerInfo?.cpu_slots ?? 0} in use`,
                    ],
                    ['Strategy', schedulerInfo?.strategy ?? '—'],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-3">
                      <span className="text-slate-500">{label}</span>
                      <span className="font-mono capitalize text-slate-300">{value}</span>
                    </div>
                  ))}
                </div>
                <Link
                  to="/admin/settings"
                  className="mt-4 inline-flex text-xs font-medium text-cyan-300 hover:text-cyan-200"
                >
                  Adjust limits →
                </Link>
              </Card>

              <Card>
                <CardHeader title="Execution gate" subtitle="Sandbox readiness and admission" />
                <div className="flex items-center gap-2">
                  {sandboxReady && gpu?.admission.allowed ? (
                    <CheckCircle2 className="h-4 w-4 text-emerald-300" />
                  ) : (
                    <AlertTriangle className="h-4 w-4 text-amber-300" />
                  )}
                  <span className="text-xs text-slate-300">
                    {sandboxReady ? 'Sandbox ready' : 'Sandbox not ready'} ·{' '}
                    {gpu?.admission.allowed ? 'Admission open' : 'Admission closed'}
                  </span>
                </div>
                <div className="mt-3 space-y-2 text-[11px]">
                  <div className="flex justify-between">
                    <span className="text-slate-500">Runtime images</span>
                    <span className="font-mono text-slate-400">
                      {imageStates.length > 0 ? `${imagesReady} / ${imageStates.length} ready` : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Host RAM</span>
                    <span className="font-mono text-slate-400">
                      {gpu?.system
                        ? `${formatMemory(gpu.system.memory_used_mb)} / ${formatMemory(gpu.system.memory_total_mb)}`
                        : '—'}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">GPU processes</span>
                    <span className="font-mono text-slate-400">{info?.processes.length ?? '—'}</span>
                  </div>
                </div>
                <p className="mt-2 text-[11px] leading-relaxed text-slate-500">
                  {sandboxInfo?.reason ?? 'Waiting for the sandbox probe.'}
                </p>
                <p className="mt-1 text-[11px] leading-relaxed text-amber-200/80">
                  {gpu?.admission.reason ?? 'Waiting for GPU telemetry.'}
                </p>
              </Card>
            </div>
          </section>

          <Card className="p-0">
            <div className="px-5 pt-5">
              <CardHeader
                title="Latest submissions"
                subtitle="Across every client"
                action={
                  <Link to="/admin/jobs" className="text-xs text-slate-400 hover:text-cyan-300">
                    View all
                  </Link>
                }
              />
            </div>
            {jobs.length === 0 ? (
              <p className="px-5 pb-5 text-xs text-slate-500">No jobs have been submitted yet.</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="table-base">
                  <thead>
                    <tr>
                      <th className="px-5">Job</th>
                      <th>Client</th>
                      <th>Target</th>
                      <th>Status</th>
                      <th>Runtime</th>
                      <th className="pr-5">Submitted</th>
                    </tr>
                  </thead>
                  <tbody>
                    {jobs.map((job) => (
                      <tr key={job.id}>
                        <td className="px-5">
                          <Link
                            to={`/jobs/${job.id}`}
                            className="font-medium text-slate-200 hover:text-cyan-300"
                          >
                            {job.name}
                          </Link>
                          <p className="font-mono text-[10px] text-slate-600">{shortId(job.id)}</p>
                        </td>
                        <td className="text-xs text-slate-400">{job.user_email ?? '—'}</td>
                        <td>
                          <Badge tone={job.execution_target === 'gpu' ? 'cyan' : 'violet'}>
                            {job.execution_target}
                          </Badge>
                        </td>
                        <td>
                          <StatusBadge status={job.status} />
                        </td>
                        <td className="font-mono text-xs">{formatDuration(job.duration_seconds)}</td>
                        <td className="pr-5 text-xs text-slate-500">
                          {relativeTime(job.created_at)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <div className="grid gap-4 sm:grid-cols-3">
            {[
              {
                icon: Cpu,
                title: 'Hardware truth',
                body: `Telemetry sampled at ${formatDateTime(info?.sampled_at)}. No values are synthesised.`,
              },
              {
                icon: HardDrive,
                title: 'Conservative admission',
                body: `${formatMemory(gpu?.safety.safety_margin_mb ?? 0)} safety margin with ${
                  gpu?.safety.max_concurrent_gpu_jobs ?? 1
                } GPU slot(s).`,
              },
              {
                icon: Gauge,
                title: 'Untrusted by default',
                body: 'Every upload runs in a hardened container with no network and no host mounts beyond the workspace.',
              },
            ].map((item) => (
              <Card key={item.title} className="p-4">
                <item.icon className="h-4 w-4 text-cyan-300/80" />
                <p className="mt-2 text-xs font-semibold text-slate-200">{item.title}</p>
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{item.body}</p>
              </Card>
            ))}
          </div>
        </>
      )}
    </div>
  )
}
