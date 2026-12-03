import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import {
  ArrowLeft,
  Ban,
  Clock,
  Copy,
  Download,
  FileArchive,
  FileText,
  Gauge,
  Layers,
  RefreshCw,
  RotateCw,
  Terminal,
  Timer,
} from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge, StatusBadge } from '../components/ui/Badge'
import { ProgressBar } from '../components/ui/ProgressBar'
import { Spinner } from '../components/ui/Spinner'
import { Modal } from '../components/ui/Modal'
import { useToast } from '../components/ui/Toast'
import { useLive } from '../hooks/useLive'
import { ApiError, jobsApi } from '../services/api'
import type { JobDetail as JobDetailData } from '../types'
import {
  cn,
  formatBytes,
  formatDateTime,
  formatDuration,
  formatMemory,
  relativeTime,
  shortId,
} from '../utils/format'

const activeStatuses = new Set(['queued', 'running'])

function levelTone(level: string) {
  const value = level.toLowerCase()
  if (value === 'error') return 'text-rose-300'
  if (value === 'warning' || value === 'warn') return 'text-amber-300'
  if (value === 'success') return 'text-emerald-300'
  return 'text-slate-400'
}

export default function JobDetail() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { toast } = useToast()
  const { jobVersion } = useLive()
  const [data, setData] = useState<JobDetailData | null>(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [cancelling, setCancelling] = useState(false)
  const [autoScroll, setAutoScroll] = useState(true)
  const [confirmCancel, setConfirmCancel] = useState(false)
  const logRef = useRef<HTMLPreElement | null>(null)

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const detail = await jobsApi.get(id)
        setData(detail)
        setError(null)
      } catch (err) {
        if (!silent) setError(err instanceof ApiError ? err.detail : 'Unable to load this job')
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [id],
  )

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (jobVersion === 0) return
    void load(true)
  }, [jobVersion, load])

  useEffect(() => {
    if (!data || !activeStatuses.has(data.job.status)) return
    const timer = window.setInterval(() => void load(true), 3000)
    return () => window.clearInterval(timer)
  }, [data, load])

  useEffect(() => {
    if (!autoScroll || !logRef.current) return
    logRef.current.scrollTop = logRef.current.scrollHeight
  }, [data?.logs, autoScroll])

  const cancel = async () => {
    setCancelling(true)
    try {
      const response = await jobsApi.cancel(id)
      toast(response.message, 'success')
      setConfirmCancel(false)
      await load(true)
    } catch (err) {
      toast(err instanceof ApiError ? err.detail : 'Cancellation failed', 'error')
    } finally {
      setCancelling(false)
    }
  }

  const retry = () => {
    if (!data) return
    navigate(`/jobs/new?name=${encodeURIComponent(data.job.name)}&workload=${data.job.workload_type}`)
  }

  const copyCommand = async () => {
    if (!data) return
    const command = `curl -X POST http://127.0.0.1:8000/api/jobs \\
  -H "Authorization: Bearer $LGC_TOKEN" \\
  -F name="${data.job.name}" \\
  -F workload_type=${data.job.workload_type} \\
  -F entrypoint=${data.job.entrypoint} \\
  -F cpu_cores=${data.job.cpu_cores} \\
  -F memory_mb=${data.job.memory_mb} \\
  -F gpu_memory_mb=${data.job.gpu_memory_mb} \\
  -F timeout_seconds=${data.job.timeout_seconds} \\
  -F file=@./${data.job.entrypoint}`
    try {
      await navigator.clipboard.writeText(command)
      toast('Reproduction command copied', 'success')
    } catch {
      toast('Clipboard access was blocked by the browser', 'error')
    }
  }

  const download = async (name: string) => {
    try {
      const blob = await jobsApi.download(id, name)
      const url = URL.createObjectURL(blob)
      const anchor = document.createElement('a')
      anchor.href = url
      anchor.download = name.split('/').pop() ?? 'result'
      document.body.appendChild(anchor)
      anchor.click()
      anchor.remove()
      URL.revokeObjectURL(url)
    } catch (err) {
      toast(err instanceof ApiError ? err.detail : 'Download failed', 'error')
    }
  }

  if (loading) return <Spinner />
  if (error || !data) {
    return (
      <div className="space-y-4">
        <Link to="/jobs" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-cyan-300">
          <ArrowLeft className="h-3.5 w-3.5" /> Back to jobs
        </Link>
        <Card>
          <p className="text-sm text-rose-300">{error ?? 'Job not found'}</p>
        </Card>
      </div>
    )
  }

  const { job, events, logs, log_truncated: logTruncated, results } = data
  const active = activeStatuses.has(job.status)
  const progress =
    job.status === 'succeeded'
      ? 100
      : job.status === 'running'
        ? 62
        : job.status === 'queued'
          ? 12
          : 100

  return (
    <div className="space-y-5">
      <Link to="/jobs" className="inline-flex items-center gap-1.5 text-xs text-slate-400 hover:text-cyan-300">
        <ArrowLeft className="h-3.5 w-3.5" /> Back to jobs
      </Link>

      <PageHeader
        eyebrow={`Job ${shortId(job.id)}`}
        title={
          <span className="flex flex-wrap items-center gap-3">
            {job.name}
            <StatusBadge status={job.status} />
          </span>
        }
        description={
          <span className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="font-mono text-xs">{job.id}</span>
            <span>·</span>
            <span>submitted {relativeTime(job.created_at)}</span>
            {job.user_email && (
              <>
                <span>·</span>
                <span>{job.user_email}</span>
              </>
            )}
          </span>
        }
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
              variant="secondary"
              size="sm"
              icon={<RotateCw className="h-3.5 w-3.5" />}
              onClick={retry}
            >
              Clone
            </Button>
            {active && (
              <Button
                variant="danger"
                size="sm"
                icon={<Ban className="h-3.5 w-3.5" />}
                onClick={() => setConfirmCancel(true)}
              >
                Cancel job
              </Button>
            )}
          </>
        }
      />

      {job.status === 'queued' && (
        <div className="rounded-2xl border border-amber-400/20 bg-amber-500/[0.06] px-4 py-3 text-sm text-amber-200">
          <strong className="font-semibold">Queued</strong>
          {job.queue_position ? ` at position #${job.queue_position}.` : '.'} The scheduler admits GPU
          jobs only when the conservative VRAM check passes, so this may wait for another job to finish.
        </div>
      )}

      {job.error_message && (
        <div className="rounded-2xl border border-rose-400/20 bg-rose-500/[0.06] px-4 py-3 text-sm text-rose-200">
          <strong className="font-semibold">Failure reason.</strong> {job.error_message}
        </div>
      )}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          {
            label: 'Runtime',
            value: formatDuration(job.duration_seconds),
            icon: Timer,
            hint: job.started_at ? `Started ${relativeTime(job.started_at)}` : 'Not started yet',
          },
          {
            label: 'Exit code',
            value: job.exit_code === null ? '—' : String(job.exit_code),
            icon: Terminal,
            hint: job.exit_code === 0 ? 'Clean exit' : job.exit_code === null ? 'Pending' : 'Non-zero exit',
          },
          {
            label: 'GPU time',
            value: formatDuration(job.gpu_seconds),
            icon: Gauge,
            hint: job.peak_gpu_memory_mb
              ? `Peak ${formatMemory(job.peak_gpu_memory_mb)} VRAM`
              : job.gpu_seconds > 0
                ? 'Metered GPU wall time'
                : 'CPU-only workload',
          },
          {
            label: 'Attempts',
            value: `${job.retry_count + 1} / ${job.max_retries + 1}`,
            icon: Clock,
            hint: job.status === 'running' ? 'Currently executing' : 'Max retries configured',
          },
        ].map((item) => (
          <Card key={item.label} className="p-4">
            <div className="flex items-start justify-between">
              <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
                {item.label}
              </p>
              <item.icon className="h-4 w-4 text-slate-600" />
            </div>
            <p className="mt-2 font-mono text-xl text-slate-100">{item.value}</p>
            <p className="mt-1 text-[11px] text-slate-500">{item.hint}</p>
          </Card>
        ))}
      </section>

      <section className="grid gap-4 xl:grid-cols-3">
        <Card className="xl:col-span-2" glow="cyan">
          <CardHeader
            title="Console output"
            subtitle={
              logTruncated
                ? 'Showing the most recent output (log rotated)'
                : 'Streamed from the sandbox container'
            }
            action={
              <div className="flex items-center gap-2">
                <label className="flex cursor-pointer items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500">
                  <input
                    type="checkbox"
                    checked={autoScroll}
                    onChange={(event) => setAutoScroll(event.target.checked)}
                    className="h-3 w-3 accent-cyan-400"
                  />
                  Follow
                </label>
                <Badge tone={active ? 'cyan' : 'slate'}>
                  {active ? 'live' : 'final'}
                </Badge>
              </div>
            }
          />
          <pre
            ref={logRef}
            className="terminal max-h-[420px] min-h-[220px] overflow-auto whitespace-pre-wrap break-words p-4"
          >
            {logs || 'No output has been written yet.'}
          </pre>
          {(job.status === 'running' || job.status === 'queued') && (
            <div className="mt-3">
              <ProgressBar value={progress} tone={job.status === 'queued' ? 'amber' : 'cyan'} showLabel />
            </div>
          )}
        </Card>

        <div className="space-y-4">
          <Card>
            <CardHeader title="Specification" subtitle="Immutable for this submission" />
            <dl className="space-y-2.5 text-xs">
              {[
                ['Workload', job.workload_type],
                ['Target', job.execution_target.toUpperCase()],
                ['Entrypoint', job.entrypoint],
                ['Timeout', `${job.timeout_seconds}s`],
                ['Priority', String(job.priority)],
                ['vCPU', String(job.cpu_cores)],
                ['Host memory', formatMemory(job.memory_mb)],
                [
                  'GPU memory',
                  job.execution_target === 'gpu' ? formatMemory(job.gpu_memory_mb) : 'none',
                ],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <dt className="text-slate-500">{label}</dt>
                  <dd className="max-w-[60%] truncate text-right font-mono text-slate-300">{value}</dd>
                </div>
              ))}
            </dl>
            <button
              onClick={() => void copyCommand()}
              className="mt-4 flex w-full items-center justify-center gap-2 rounded-lg border border-white/10 bg-white/[0.03] px-3 py-2 text-[11px] font-medium text-slate-400 transition hover:border-cyan-400/20 hover:text-cyan-200"
            >
              <Copy className="h-3.5 w-3.5" /> Copy API reproduction
            </button>
          </Card>

          <Card>
            <CardHeader title="Results" subtitle="Files written to /output" />
            {results.length === 0 ? (
              <p className="rounded-xl border border-dashed border-white/10 py-6 text-center text-xs text-slate-500">
                No result files. Jobs can persist artefacts by writing to <code className="text-slate-400">/output</code>.
              </p>
            ) : (
              <ul className="space-y-1.5">
                {results.map((file) => (
                  <li key={file.name}>
                    <button
                      onClick={() => void download(file.name)}
                      className="flex w-full items-center gap-2.5 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-left transition hover:border-cyan-400/20 hover:bg-white/[0.04]"
                    >
                      {file.name.endsWith('.zip') ? (
                        <FileArchive className="h-4 w-4 shrink-0 text-violet-300" />
                      ) : (
                        <FileText className="h-4 w-4 shrink-0 text-cyan-300" />
                      )}
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-xs text-slate-200">{file.name}</span>
                        <span className="block font-mono text-[10px] text-slate-500">
                          {formatBytes(file.size_bytes)}
                        </span>
                      </span>
                      <Download className="h-3.5 w-3.5 shrink-0 text-slate-500" />
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </Card>
        </div>
      </section>

      <section className="grid gap-4 xl:grid-cols-2">
        <Card>
          <CardHeader title="Lifecycle events" subtitle="Scheduler and runner transitions" />
          {events.length === 0 ? (
            <p className="text-xs text-slate-500">No events recorded.</p>
          ) : (
            <ol className="relative space-y-3 border-l border-white/[0.08] pl-4">
              {events.map((event) => (
                <li key={event.id} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full border border-cyan-400/40 bg-[#05070f]" />
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={cn('text-xs font-semibold', levelTone(event.level))}>
                      {event.event}
                    </span>
                    <span className="font-mono text-[10px] text-slate-600">
                      {formatDateTime(event.created_at)}
                    </span>
                  </div>
                  <p className="mt-0.5 text-xs text-slate-400">{event.message}</p>
                </li>
              ))}
            </ol>
          )}
        </Card>

        <Card>
          <CardHeader title="Timing" subtitle="Queue versus execution" />
          <div className="space-y-4">
            {[
              { label: 'Queued', value: formatDateTime(job.queued_at), icon: Clock },
              { label: 'Started', value: formatDateTime(job.started_at), icon: Layers },
              { label: 'Finished', value: formatDateTime(job.finished_at), icon: Timer },
            ].map((row) => (
              <div key={row.label} className="flex items-center justify-between gap-3 text-xs">
                <span className="flex items-center gap-2 text-slate-500">
                  <row.icon className="h-3.5 w-3.5" /> {row.label}
                </span>
                <span className="font-mono text-slate-300">{row.value}</span>
              </div>
            ))}
            <div className="divider" />
            <div className="grid grid-cols-2 gap-3">
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="text-[10px] uppercase tracking-wider text-slate-600">CPU seconds</p>
                <p className="mt-1 font-mono text-sm text-slate-200">
                  {job.cpu_seconds.toFixed(2)}s
                </p>
              </div>
              <div className="rounded-xl border border-white/[0.06] bg-white/[0.02] p-3">
                <p className="text-[10px] uppercase tracking-wider text-slate-600">Billed GPU</p>
                <p className="mt-1 font-mono text-sm text-slate-200">
                  {job.gpu_seconds.toFixed(2)}s
                </p>
              </div>
            </div>
          </div>
        </Card>
      </section>

      <Modal
        open={confirmCancel}
        onClose={() => setConfirmCancel(false)}
        title="Cancel this job?"
        description="The sandbox container is stopped immediately. Partial output is preserved, but the job cannot be resumed."
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setConfirmCancel(false)}>
              Keep running
            </Button>
            <Button variant="danger" size="sm" loading={cancelling} onClick={() => void cancel()}>
              Cancel job
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-400">
          <span className="font-medium text-slate-200">{job.name}</span> is currently{' '}
          <span className="font-mono text-cyan-300">{job.status}</span>.
        </p>
      </Modal>
    </div>
  )
}
