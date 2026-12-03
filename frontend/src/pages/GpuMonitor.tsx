import { useState } from 'react'
import {
  Activity,
  AlertTriangle,
  Cpu,
  CpuIcon,
  Fan,
  Gauge,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Thermometer,
  Zap,
} from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card, CardHeader } from '../components/ui/Card'
import { StatCard } from '../components/ui/StatCard'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { ProgressBar } from '../components/ui/ProgressBar'
import { TelemetryChart } from '../charts/TelemetryChart'
import { useLive } from '../hooks/useLive'
import { formatDateTime, formatMemory, formatNumber } from '../utils/format'
import { EmptyState } from '../components/ui/EmptyState'

export default function GpuMonitor() {
  const { gpu, history, connected, refreshGpu } = useLive()
  const [refreshing, setRefreshing] = useState(false)
  const info = gpu?.gpu

  const refresh = async () => {
    setRefreshing(true)
    await refreshGpu()
    window.setTimeout(() => setRefreshing(false), 500)
  }

  return (
    <div className="space-y-6">
      <PageHeader
        eyebrow="Hardware"
        title="GPU Monitor"
        description="Every value below is read from NVML / nvidia-smi on the host. Nothing is simulated."
        actions={
          <>
            <Badge tone={connected ? 'emerald' : 'amber'}>
              <span className={`h-1.5 w-1.5 rounded-full ${connected ? 'bg-emerald-400' : 'bg-amber-400'}`} />
              {connected ? 'Live' : 'Reconnecting'}
            </Badge>
            <Button
              variant="secondary"
              size="sm"
              onClick={refresh}
              loading={refreshing}
              icon={<RefreshCw className="h-3.5 w-3.5" />}
            >
              Refresh
            </Button>
          </>
        }
      />

      {!info ? (
        <EmptyState
          title="No NVIDIA GPU detected"
          description={
            gpu?.error ??
            'Install the NVIDIA driver on the host and restart the backend. GPU jobs stay queued while telemetry is unavailable.'
          }
          icon={<AlertTriangle className="h-6 w-6 text-amber-300" />}
        />
      ) : (
        <>
          <Card glow="cyan" className="overflow-hidden">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="flex items-start gap-4">
                <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl border border-cyan-400/20 bg-gradient-to-br from-cyan-500/15 to-violet-500/15 shadow-glow">
                  <Cpu className="h-7 w-7 text-cyan-300" />
                </div>
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-xl font-semibold tracking-tight text-white">{info.name}</h2>
                    <Badge tone="cyan">GPU {info.index}</Badge>
                    <Badge tone="slate">{info.compute_mode || 'Default compute mode'}</Badge>
                  </div>
                  <p className="mt-1 text-sm text-slate-400">
                    {formatMemory(info.total_memory_mb)} VRAM · driver {info.driver_version} ·{' '}
                    {gpu?.provider ?? 'driver'} provider
                  </p>
                  <p className="mt-1 font-mono text-[10px] text-slate-600">{info.uuid}</p>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-4 lg:min-w-[360px]">
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">Utilization</p>
                  <p className="mt-1 text-2xl font-semibold text-cyan-200">
                    {info.utilization_percent.toFixed(0)}
                    <span className="ml-0.5 text-xs text-slate-500">%</span>
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">VRAM</p>
                  <p className="mt-1 text-2xl font-semibold text-violet-200">
                    {formatMemory(info.used_memory_mb)}
                  </p>
                </div>
                <div>
                  <p className="text-[10px] uppercase tracking-wider text-slate-500">Temp</p>
                  <p className="mt-1 text-2xl font-semibold text-amber-200">
                    {info.temperature_c?.toFixed(0) ?? '—'}
                    <span className="ml-0.5 text-xs text-slate-500">°C</span>
                  </p>
                </div>
              </div>
            </div>
          </Card>

          <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Free VRAM"
              value={formatMemory(info.free_memory_mb)}
              icon={<HardDrive />}
              hint={`${info.memory_utilization_percent.toFixed(1)}% currently allocated`}
              progress={100 - info.memory_utilization_percent}
              accent="emerald"
            />
            <StatCard
              label="Power draw"
              value={info.power_draw_w ? info.power_draw_w.toFixed(0) : '—'}
              suffix="W"
              icon={<Zap />}
              hint={info.power_limit_w ? `Enforced limit ${info.power_limit_w.toFixed(0)} W` : 'Power limit unavailable'}
              progress={info.power_draw_w && info.power_limit_w ? (info.power_draw_w / info.power_limit_w) * 100 : 0}
              accent="amber"
            />
            <StatCard
              label="GPU processes"
              value={info.processes.length}
              suffix="visible"
              icon={<Activity />}
              hint="Only processes the driver exposes to this user"
              accent="cyan"
            />
            <StatCard
              label="Host memory"
              value={gpu ? `${gpu.system.memory_percent.toFixed(0)}` : '—'}
              suffix="%"
              icon={<CpuIcon />}
              hint={
                gpu
                  ? `${formatMemory(gpu.system.memory_used_mb)} / ${formatMemory(gpu.system.memory_total_mb)}`
                  : undefined
              }
              progress={gpu?.system.memory_percent ?? 0}
              accent="violet"
            />
          </section>

          <section className="grid gap-4 xl:grid-cols-2">
            <Card>
              <CardHeader title="Utilization" subtitle="GPU core busy percentage" />
              <TelemetryChart data={history} dataKey="utilization" color="#22d3ee" height={210} />
            </Card>
            <Card>
              <CardHeader title="VRAM pressure" subtitle="Used / total device memory" />
              <TelemetryChart data={history} dataKey="memory" color="#8b5cf6" height={210} />
            </Card>
            <Card>
              <CardHeader title="Temperature" subtitle="Driver-reported sensor values" />
              <TelemetryChart
                data={history}
                dataKey="temperature"
                color="#fb923c"
                unit="°C"
                domain={[20, 100]}
                height={210}
              />
            </Card>
            <Card>
              <CardHeader title="Power" subtitle="Instantaneous board power draw" />
              <TelemetryChart
                data={history}
                dataKey="power"
                color="#34d399"
                unit="W"
                domain={[0, Math.max(80, info.power_limit_w ?? 80)]}
                height={210}
              />
            </Card>
          </section>

          <section className="grid gap-4 xl:grid-cols-3">
            <Card className="xl:col-span-2">
              <CardHeader
                title="GPU processes"
                subtitle="Compute processes reported by nvidia-smi"
                action={<Badge tone="slate">{info.processes.length} total</Badge>}
              />
              {info.processes.length === 0 ? (
                <p className="rounded-xl border border-dashed border-white/10 py-8 text-center text-xs text-slate-500">
                  No compute processes are currently visible. Desktop/Chrome usage may appear as
                  graphics processes and is not listed here.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="table-base">
                    <thead>
                      <tr>
                        <th>PID</th>
                        <th>Process</th>
                        <th>VRAM</th>
                        <th>Type</th>
                      </tr>
                    </thead>
                    <tbody>
                      {info.processes.map((process) => (
                        <tr key={`${process.pid}-${process.name}`}>
                          <td className="font-mono text-xs">{process.pid}</td>
                          <td className="max-w-[280px] truncate font-mono text-xs text-slate-400">
                            {process.name}
                          </td>
                          <td className="font-mono text-xs">
                            {process.used_memory_mb !== null
                              ? formatMemory(process.used_memory_mb)
                              : 'N/A'}
                          </td>
                          <td className="text-xs text-slate-500">{process.process_type ?? '—'}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>

            <div className="space-y-4">
              <Card>
                <CardHeader
                  title="Admission control"
                  subtitle="The scheduler re-checks this before each launch"
                  action={
                    <Badge tone={gpu?.admission.allowed ? 'emerald' : 'amber'}>
                      <ShieldCheck className="h-3 w-3" />
                      {gpu?.admission.allowed ? 'Ready' : 'Gated'}
                    </Badge>
                  }
                />
                <p className="rounded-xl border border-white/[0.06] bg-black/20 p-3 text-xs leading-relaxed text-slate-400">
                  {gpu?.admission.reason}
                </p>
                <dl className="mt-4 space-y-3 text-xs">
                  {[
                    ['Required for default job', formatMemory(gpu?.admission.required_mb)],
                    ['Safety margin', formatMemory(gpu?.admission.reserved_mb)],
                    ['Total VRAM', formatMemory(info.total_memory_mb)],
                    ['MIG partitioning', info.mig_mode],
                  ].map(([label, value]) => (
                    <div key={label} className="flex items-center justify-between gap-3">
                      <dt className="text-slate-500">{label}</dt>
                      <dd className="font-mono text-slate-300">{value}</dd>
                    </div>
                  ))}
                </dl>
              </Card>

              <Card>
                <CardHeader title="Host & safety" subtitle="Scheduling envelope" />
                <div className="space-y-3 text-xs">
                  <div className="flex justify-between">
                    <span className="text-slate-500">GPU slots</span>
                    <span className="font-mono">{gpu?.safety.max_concurrent_gpu_jobs} concurrent</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">CPU slots</span>
                    <span className="font-mono">{gpu?.safety.max_concurrent_cpu_jobs} concurrent</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Max duration</span>
                    <span className="font-mono">{gpu?.safety.max_job_duration_seconds}s</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">CPU load</span>
                    <span className="font-mono">{formatNumber(gpu?.system.cpu_percent, 1)}%</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Host processes</span>
                    <span className="font-mono">{gpu?.system.process_count}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">Sampled at</span>
                    <span className="font-mono">{formatDateTime(info.sampled_at)}</span>
                  </div>
                </div>
              </Card>
            </div>
          </section>

          <Card>
            <CardHeader
              title="Raw telemetry"
              subtitle="Driver values exactly as sampled"
              action={<Fan className="h-4 w-4 text-slate-600" />}
            />
            <pre className="max-h-64 overflow-auto rounded-xl border border-white/[0.05] bg-black/30 p-4 font-mono text-[11px] leading-relaxed text-slate-400">
              {JSON.stringify(info, null, 2)}
            </pre>
          </Card>
        </>
      )}
    </div>
  )
}
