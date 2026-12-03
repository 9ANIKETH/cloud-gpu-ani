import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { ArrowUpRight, Circle, RefreshCw, SquareTerminal, TerminalSquare } from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge, StatusBadge } from '../components/ui/Badge'
import { EmptyState } from '../components/ui/EmptyState'
import { Spinner } from '../components/ui/Spinner'
import { ApiError, jobsApi } from '../services/api'
import type { Job } from '../types'
import { cn, formatDuration, relativeTime, shortId } from '../utils/format'

const liveStatuses = new Set(['queued', 'running'])

export default function Terminal() {
  const [jobs, setJobs] = useState<Job[]>([])
  const [selected, setSelected] = useState<string | null>(null)
  const [logs, setLogs] = useState('')
  const [truncated, setTruncated] = useState(false)
  const [status, setStatus] = useState<string>('')
  const [loadingJobs, setLoadingJobs] = useState(true)
  const [loadingLogs, setLoadingLogs] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [follow, setFollow] = useState(true)
  const consoleRef = useRef<HTMLPreElement | null>(null)

  useEffect(() => {
    let active = true
    const loadJobs = async () => {
      try {
        const data = await jobsApi.list({ page_size: 25 })
        if (!active) return
        setJobs(data.items)
        setSelected((current) => current ?? data.items[0]?.id ?? null)
      } catch (err) {
        if (active) setError(err instanceof ApiError ? err.detail : 'Unable to list jobs')
      } finally {
        if (active) setLoadingJobs(false)
      }
    }
    void loadJobs()
    const timer = window.setInterval(loadJobs, 10_000)
    return () => {
      active = false
      window.clearInterval(timer)
    }
  }, [])

  const fetchLogs = useCallback(
    async (silent = false) => {
      if (!selected) return
      if (!silent) setLoadingLogs(true)
      try {
        const [detail, log] = await Promise.all([
          jobsApi.get(selected),
          jobsApi.logs(selected, 262144),
        ])
        setLogs(log.logs)
        setTruncated(log.truncated)
        setStatus(detail.job.status)
        setError(null)
      } catch (err) {
        if (!silent) setError(err instanceof ApiError ? err.detail : 'Unable to read logs')
      } finally {
        if (!silent) setLoadingLogs(false)
      }
    },
    [selected],
  )

  useEffect(() => {
    setLogs('')
    void fetchLogs()
  }, [fetchLogs])

  useEffect(() => {
    if (!selected || !liveStatuses.has(status)) return
    const timer = window.setInterval(() => void fetchLogs(true), 2500)
    return () => window.clearInterval(timer)
  }, [selected, status, fetchLogs])

  useEffect(() => {
    if (!follow || !consoleRef.current) return
    consoleRef.current.scrollTop = consoleRef.current.scrollHeight
  }, [logs, follow])

  const current = useMemo(() => jobs.find((job) => job.id === selected) ?? null, [jobs, selected])

  if (loadingJobs) return <Spinner />

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Read-only console"
        title="Job console"
        description="Tail stdout and stderr from a sandbox container. This is not an interactive shell — jobs cannot read input."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void fetchLogs()}
          >
            Refresh
          </Button>
        }
      />

      {jobs.length === 0 ? (
        <EmptyState
          title="No jobs to attach to"
          description="Submit a workload, then return here to watch its output stream in near real time."
          icon={<SquareTerminal className="h-6 w-6" />}
          action={
            <Link to="/jobs/new">
              <Button size="sm" variant="secondary">
                Create job
              </Button>
            </Link>
          }
        />
      ) : (
        <div className="grid gap-4 xl:grid-cols-[300px_1fr]">
          <Card className="p-2">
            <p className="px-2 py-2 text-[10px] font-semibold uppercase tracking-[0.18em] text-slate-600">
              Recent jobs
            </p>
            <div className="max-h-[560px] space-y-1 overflow-y-auto">
              {jobs.map((job) => (
                <button
                  key={job.id}
                  onClick={() => setSelected(job.id)}
                  className={cn(
                    'flex w-full flex-col gap-1 rounded-xl border px-3 py-2.5 text-left transition',
                    selected === job.id
                      ? 'border-cyan-400/20 bg-cyan-500/[0.08]'
                      : 'border-transparent hover:bg-white/[0.04]',
                  )}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={cn(
                        'truncate text-xs font-medium',
                        selected === job.id ? 'text-cyan-100' : 'text-slate-300',
                      )}
                    >
                      {job.name}
                    </span>
                    <Circle
                      className={cn(
                        'h-2 w-2 shrink-0',
                        job.status === 'running'
                          ? 'fill-cyan-400 text-cyan-400'
                          : job.status === 'queued'
                            ? 'fill-amber-400 text-amber-400'
                            : job.status === 'succeeded'
                              ? 'fill-emerald-400 text-emerald-400'
                              : 'fill-slate-600 text-slate-600',
                      )}
                    />
                  </div>
                  <div className="flex items-center justify-between font-mono text-[10px] text-slate-600">
                    <span>{shortId(job.id)}</span>
                    <span>{relativeTime(job.created_at)}</span>
                  </div>
                </button>
              ))}
            </div>
          </Card>

          <Card className="p-0" glow="cyan">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
              <div className="flex items-center gap-2.5">
                <TerminalSquare className="h-4 w-4 text-cyan-300" />
                <div>
                  <p className="text-sm font-medium text-slate-100">
                    {current?.name ?? 'Select a job'}
                  </p>
                  <p className="font-mono text-[10px] text-slate-600">
                    {current ? `${current.entrypoint} · ${current.workload_type}` : '—'}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-2">
                {status && <StatusBadge status={status} />}
                {current && (
                  <Badge tone="slate">{formatDuration(current.duration_seconds)}</Badge>
                )}
                <label className="flex cursor-pointer items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500">
                  <input
                    type="checkbox"
                    checked={follow}
                    onChange={(event) => setFollow(event.target.checked)}
                    className="h-3 w-3 accent-cyan-400"
                  />
                  Follow
                </label>
                {current && (
                  <Link
                    to={`/jobs/${current.id}`}
                    className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-2.5 py-1 text-[11px] text-slate-300 hover:border-cyan-400/25 hover:text-cyan-200"
                  >
                    Full detail <ArrowUpRight className="h-3 w-3" />
                  </Link>
                )}
              </div>
            </div>

            <div className="p-3">
              <pre
                ref={consoleRef}
                className="terminal h-[520px] overflow-auto whitespace-pre-wrap break-words p-4"
              >
                {loadingLogs && !logs ? 'Reading logs…' : logs || 'Waiting for output…'}
              </pre>
              {truncated && (
                <p className="mt-2 text-[11px] text-amber-300/80">
                  Output is truncated to the most recent 256 KB. Download the log from the job page
                  for the full stream.
                </p>
              )}
              {error && <p className="mt-2 text-[11px] text-rose-300">{error}</p>}
            </div>
          </Card>
        </div>
      )}
    </div>
  )
}
