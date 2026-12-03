import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import {
  Ban,
  ChevronLeft,
  ChevronRight,
  ListChecks,
  PlusCircle,
  RefreshCw,
  Search,
} from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge, StatusBadge } from '../components/ui/Badge'
import { Input, Select } from '../components/ui/Input'
import { Spinner } from '../components/ui/Spinner'
import { EmptyState } from '../components/ui/EmptyState'
import { useToast } from '../components/ui/Toast'
import { useLive } from '../hooks/useLive'
import { ApiError, jobsApi } from '../services/api'
import type { Job, JobStatus } from '../types'
import { cn, formatDuration, formatMemory, relativeTime, shortId } from '../utils/format'

const statuses: Array<JobStatus | 'all'> = [
  'all',
  'queued',
  'running',
  'succeeded',
  'failed',
  'timeout',
  'cancelled',
]

const PAGE_SIZE = 15

export default function Jobs() {
  const { jobVersion } = useLive()
  const { toast } = useToast()
  const [items, setItems] = useState<Job[]>([])
  const [counts, setCounts] = useState<Record<string, number>>({})
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<JobStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [cancelling, setCancelling] = useState<string | null>(null)

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setQuery(search.trim())
      setPage(1)
    }, 350)
    return () => window.clearTimeout(timer)
  }, [search])

  const load = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const data = await jobsApi.list({
          status: status === 'all' ? undefined : status,
          search: query || undefined,
          page,
          page_size: PAGE_SIZE,
        })
        setItems(data.items)
        setCounts(data.counts)
        setTotal(data.total)
      } catch (error) {
        if (!silent) {
          toast(error instanceof ApiError ? error.detail : 'Unable to load jobs', 'error')
        }
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [status, query, page, toast],
  )

  useEffect(() => {
    void load()
  }, [load])

  useEffect(() => {
    if (jobVersion === 0) return
    void load(true)
  }, [jobVersion, load])

  useEffect(() => {
    const timer = window.setInterval(() => void load(true), 8000)
    return () => window.clearInterval(timer)
  }, [load])

  const cancel = async (job: Job) => {
    setCancelling(job.id)
    try {
      const response = await jobsApi.cancel(job.id)
      toast(response.message, 'success')
      await load(true)
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Cancellation failed', 'error')
    } finally {
      setCancelling(null)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const pageItems = useMemo(
    () =>
      [
        { key: 'all', label: 'All', value: total },
        ...statuses
          .filter((value): value is JobStatus => value !== 'all')
          .map((value) => ({ key: value, label: value, value: counts[value] ?? 0 })),
      ].filter((entry) => entry.key === 'all' || entry.value > 0),
    [counts, total],
  )

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Workloads"
        title="My jobs"
        description="Every submission, its queue position, runtime and outcome. Cancellation stops the container immediately."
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
            <Link to="/jobs/new">
              <Button size="sm" icon={<PlusCircle className="h-4 w-4" />}>
                Create job
              </Button>
            </Link>
          </>
        }
      />

      <div className="flex flex-wrap gap-1.5">
        {pageItems.map((entry) => (
          <button
            key={entry.key}
            onClick={() => {
              setStatus(entry.key as JobStatus | 'all')
              setPage(1)
            }}
            className={cn(
              'flex items-center gap-2 rounded-lg border px-3 py-1.5 text-xs font-medium capitalize transition',
              status === entry.key
                ? 'border-cyan-400/25 bg-cyan-500/10 text-cyan-200'
                : 'border-white/[0.07] bg-white/[0.02] text-slate-400 hover:border-white/15 hover:text-slate-200',
            )}
          >
            {entry.label}
            <span className="rounded bg-black/30 px-1.5 py-0.5 font-mono text-[10px] text-slate-400">
              {entry.value}
            </span>
          </button>
        ))}
      </div>

      <Card className="p-0">
        <div className="flex flex-col gap-3 border-b border-white/[0.06] p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search by job name or ID prefix"
              className="pl-10"
            />
          </div>
          <Select
            value={status}
            onChange={(event) => {
              setStatus(event.target.value as JobStatus | 'all')
              setPage(1)
            }}
            className="sm:w-44"
          >
            {statuses.map((value) => (
              <option key={value} value={value}>
                {value === 'all' ? 'All statuses' : value}
              </option>
            ))}
          </Select>
        </div>

        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <div className="p-6">
            <EmptyState
              title={query || status !== 'all' ? 'No matching jobs' : 'No jobs yet'}
              description={
                query || status !== 'all'
                  ? 'Try clearing the filters or searching for a different name.'
                  : 'Submit a Python, PyTorch or CUDA workload to see it appear here.'
              }
              icon={<ListChecks className="h-6 w-6" />}
              action={
                <Link to="/jobs/new">
                  <Button size="sm" variant="secondary">
                    Create your first job
                  </Button>
                </Link>
              }
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Job</th>
                  <th>Kind</th>
                  <th>Status</th>
                  <th>Runtime</th>
                  <th>Resources</th>
                  <th>Submitted</th>
                  <th className="text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((job) => {
                  const active = job.status === 'queued' || job.status === 'running'
                  return (
                    <tr key={job.id}>
                      <td>
                        <Link
                          to={`/jobs/${job.id}`}
                          className="font-medium text-slate-200 hover:text-cyan-300"
                        >
                          {job.name}
                        </Link>
                        <p className="font-mono text-[10px] text-slate-600">{shortId(job.id)}</p>
                      </td>
                      <td>
                        <Badge tone={job.execution_target === 'gpu' ? 'cyan' : 'violet'}>
                          {job.workload_type}
                        </Badge>
                      </td>
                      <td>
                        <StatusBadge status={job.status} />
                      </td>
                      <td className="font-mono text-xs">
                        {job.status === 'queued' && job.queue_position ? (
                          <span className="text-amber-300">#{job.queue_position} in queue</span>
                        ) : (
                          formatDuration(job.duration_seconds)
                        )}
                      </td>
                      <td className="font-mono text-[11px] text-slate-500">
                        {job.execution_target === 'gpu'
                          ? `${formatMemory(job.gpu_memory_mb)} VRAM`
                          : `${job.cpu_cores} vCPU · ${formatMemory(job.memory_mb)}`}
                      </td>
                      <td className="text-xs text-slate-500">{relativeTime(job.created_at)}</td>
                      <td className="text-right">
                        <div className="flex items-center justify-end gap-1">
                          <Link
                            to={`/jobs/${job.id}`}
                            className="rounded-lg px-2 py-1 text-xs font-medium text-cyan-300 hover:bg-cyan-500/10"
                          >
                            Open
                          </Link>
                          {active && (
                            <Button
                              variant="ghost"
                              size="sm"
                              loading={cancelling === job.id}
                              onClick={() => void cancel(job)}
                              icon={<Ban className="h-3.5 w-3.5" />}
                              className="text-rose-300/80 hover:text-rose-200"
                            >
                              Cancel
                            </Button>
                          )}
                        </div>
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        )}

        <div className="flex items-center justify-between gap-3 border-t border-white/[0.06] px-4 py-3">
          <p className="text-xs text-slate-500">
            {total === 0 ? '0 jobs' : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, total)} of ${total}`}
          </p>
          <div className="flex items-center gap-1">
            <Button
              variant="ghost"
              size="sm"
              disabled={page <= 1}
              onClick={() => setPage((value) => Math.max(1, value - 1))}
              icon={<ChevronLeft className="h-4 w-4" />}
            />
            <span className="px-2 font-mono text-xs text-slate-400">
              {page} / {totalPages}
            </span>
            <Button
              variant="ghost"
              size="sm"
              disabled={page >= totalPages}
              onClick={() => setPage((value) => value + 1)}
              icon={<ChevronRight className="h-4 w-4" />}
            />
          </div>
        </div>
      </Card>
    </div>
  )
}
