import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Ban, ChevronLeft, ChevronRight, ListChecks, RefreshCw, Search } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Card } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge, StatusBadge } from '../../components/ui/Badge'
import { Input, Select } from '../../components/ui/Input'
import { Modal } from '../../components/ui/Modal'
import { Spinner } from '../../components/ui/Spinner'
import { EmptyState } from '../../components/ui/EmptyState'
import { useToast } from '../../components/ui/Toast'
import { adminApi, ApiError } from '../../services/api'
import type { Job, JobStatus } from '../../types'
import { formatDuration, formatMemory, relativeTime, shortId } from '../../utils/format'

const statuses: Array<JobStatus | 'all'> = [
  'all',
  'queued',
  'running',
  'succeeded',
  'failed',
  'timeout',
  'cancelled',
]

const PAGE_SIZE = 20

export default function AdminJobs() {
  const { toast } = useToast()
  const [items, setItems] = useState<Job[]>([])
  const [total, setTotal] = useState(0)
  const [page, setPage] = useState(1)
  const [status, setStatus] = useState<JobStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(true)
  const [stopping, setStopping] = useState<Job | null>(null)
  const [working, setWorking] = useState(false)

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
        const data = await adminApi.jobs({
          status: status === 'all' ? undefined : status,
          search: query || undefined,
          page,
          page_size: PAGE_SIZE,
        })
        setItems(data.items)
        setTotal(data.total)
      } catch (error) {
        if (!silent) toast(error instanceof ApiError ? error.detail : 'Unable to load jobs', 'error')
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
    const timer = window.setInterval(() => void load(true), 8000)
    return () => window.clearInterval(timer)
  }, [load])

  const stop = async () => {
    if (!stopping) return
    setWorking(true)
    try {
      await adminApi.stopJob(stopping.id)
      toast(`Stopped "${stopping.name}"`, 'success')
      setStopping(null)
      await load(true)
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Stop failed', 'error')
    } finally {
      setWorking(false)
    }
  }

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE))
  const live = useMemo(
    () => items.filter((job) => job.status === 'running' || job.status === 'queued').length,
    [items],
  )

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="All jobs"
        description="Every submission on the node, including other clients' workloads. Stopping a job is immediate and audited."
        actions={
          <Button
            variant="secondary"
            size="sm"
            icon={<RefreshCw className="h-3.5 w-3.5" />}
            onClick={() => void load()}
          >
            Refresh
          </Button>
        }
      />

      <Card className="p-0">
        <div className="flex flex-col gap-3 border-b border-white/[0.06] p-4 sm:flex-row sm:items-center">
          <div className="relative flex-1">
            <Search className="pointer-events-none absolute left-3.5 top-2.5 h-4 w-4 text-slate-500" />
            <Input
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Search job name or ID prefix"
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
          <Badge tone="cyan">{live} live on this page</Badge>
        </div>

        {loading ? (
          <Spinner />
        ) : items.length === 0 ? (
          <div className="p-5">
            <EmptyState
              title="No jobs match"
              description="Adjust the filters or wait for new submissions."
              icon={<ListChecks className="h-6 w-6" />}
            />
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th className="px-5">Job</th>
                  <th>Client</th>
                  <th>Kind</th>
                  <th>Status</th>
                  <th>Runtime</th>
                  <th>Resources</th>
                  <th>Submitted</th>
                  <th className="pr-5 text-right">Action</th>
                </tr>
              </thead>
              <tbody>
                {items.map((job) => {
                  const active = job.status === 'queued' || job.status === 'running'
                  return (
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
                          {job.workload_type}
                        </Badge>
                      </td>
                      <td>
                        <StatusBadge status={job.status} />
                      </td>
                      <td className="font-mono text-xs">{formatDuration(job.duration_seconds)}</td>
                      <td className="font-mono text-[11px] text-slate-500">
                        {job.execution_target === 'gpu'
                          ? `${formatMemory(job.gpu_memory_mb)} VRAM`
                          : `${job.cpu_cores} vCPU · ${formatMemory(job.memory_mb)}`}
                      </td>
                      <td className="text-xs text-slate-500">{relativeTime(job.created_at)}</td>
                      <td className="pr-5 text-right">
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
                              icon={<Ban className="h-3.5 w-3.5" />}
                              onClick={() => setStopping(job)}
                              className="text-rose-300/80 hover:text-rose-200"
                            >
                              Stop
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

      <Modal
        open={Boolean(stopping)}
        onClose={() => setStopping(null)}
        title="Stop this job?"
        description="The container is terminated immediately. The client will see a cancelled status and any partial output is retained."
        size="sm"
        footer={
          <>
            <Button variant="secondary" size="sm" onClick={() => setStopping(null)}>
              Keep running
            </Button>
            <Button variant="danger" size="sm" loading={working} onClick={() => void stop()}>
              Stop job
            </Button>
          </>
        }
      >
        <p className="text-sm text-slate-400">
          <span className="font-medium text-slate-200">{stopping?.name}</span> ·{' '}
          {stopping?.user_email ?? 'unknown client'}
        </p>
      </Modal>
    </div>
  )
}
