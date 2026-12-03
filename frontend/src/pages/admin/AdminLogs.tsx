import { useCallback, useEffect, useState } from 'react'
import { Download, FileText, RefreshCw, ScrollText, ShieldCheck } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Card, CardHeader } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Spinner } from '../../components/ui/Spinner'
import { useToast } from '../../components/ui/Toast'
import { adminApi, ApiError } from '../../services/api'
import type { AuditEntry } from '../../types'
import { cn, formatDateTime } from '../../utils/format'

type Tab = 'server' | 'audit'

export default function AdminLogs() {
  const { toast } = useToast()
  const [tab, setTab] = useState<Tab>('server')
  const [lines, setLines] = useState<string[]>([])
  const [source, setSource] = useState('lucas.log')
  const [truncated, setTruncated] = useState(false)
  const [audit, setAudit] = useState<AuditEntry[]>([])
  const [loading, setLoading] = useState(true)
  const [follow, setFollow] = useState(true)
  const [lineCount, setLineCount] = useState(300)
  const [auditLimit, setAuditLimit] = useState(150)

  const loadLogs = useCallback(
    async (silent = false) => {
      if (!silent) setLoading(true)
      try {
        const data = await adminApi.logs(lineCount)
        setLines(data.lines)
        setSource(data.source)
        setTruncated(data.truncated)
      } catch (error) {
        if (!silent) toast(error instanceof ApiError ? error.detail : 'Unable to read logs', 'error')
      } finally {
        if (!silent) setLoading(false)
      }
    },
    [lineCount, toast],
  )

  const loadAudit = useCallback(async () => {
    setLoading(true)
    try {
      setAudit(await adminApi.audit(auditLimit))
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Unable to read audit trail', 'error')
    } finally {
      setLoading(false)
    }
  }, [auditLimit, toast])

  useEffect(() => {
    if (tab === 'server') void loadLogs()
    else void loadAudit()
  }, [tab, loadLogs, loadAudit])

  useEffect(() => {
    if (tab !== 'server' || !follow) return
    const timer = window.setInterval(() => void loadLogs(true), 5000)
    return () => window.clearInterval(timer)
  }, [tab, follow, loadLogs])

  const exportLogs = () => {
    const blob = new Blob([lines.join('\n')], { type: 'text/plain' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = source
    anchor.click()
    URL.revokeObjectURL(url)
  }

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Observability"
        title="Logs & audit"
        description="Server logs and the immutable audit trail. Logins, job lifecycle transitions, admin changes and key operations are recorded."
        actions={
          <>
            <div className="flex rounded-lg border border-white/[0.07] bg-white/[0.025] p-0.5">
              {(
                [
                  { id: 'server', label: 'Server', icon: FileText },
                  { id: 'audit', label: 'Audit', icon: ShieldCheck },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  onClick={() => setTab(item.id)}
                  className={cn(
                    'flex items-center gap-1.5 rounded-md px-3 py-1.5 text-[10px] font-semibold uppercase tracking-wider transition',
                    tab === item.id
                      ? 'bg-white/[0.08] text-cyan-200'
                      : 'text-slate-500 hover:text-slate-300',
                  )}
                >
                  <item.icon className="h-3 w-3" /> {item.label}
                </button>
              ))}
            </div>
            <Button
              variant="secondary"
              size="sm"
              icon={<RefreshCw className="h-3.5 w-3.5" />}
              onClick={() => (tab === 'server' ? void loadLogs() : void loadAudit())}
            >
              Refresh
            </Button>
          </>
        }
      />

      {tab === 'server' ? (
        <Card className="p-0" glow="cyan">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <ScrollText className="h-4 w-4 text-cyan-300" />
              <span className="font-mono text-xs text-slate-300">{source}</span>
              <Badge tone="slate">{lines.length} lines</Badge>
              {truncated && <Badge tone="amber">truncated</Badge>}
            </div>
            <div className="flex items-center gap-3">
              <select
                value={lineCount}
                onChange={(event) => setLineCount(Number(event.target.value))}
                className="rounded-lg border border-white/10 bg-[#080d1a] px-2 py-1 text-[11px] text-slate-300"
              >
                {[100, 300, 600, 1000, 2000].map((value) => (
                  <option key={value} value={value}>
                    {value} lines
                  </option>
                ))}
              </select>
              <label className="flex cursor-pointer items-center gap-1.5 text-[10px] uppercase tracking-wider text-slate-500">
                <input
                  type="checkbox"
                  checked={follow}
                  onChange={(event) => setFollow(event.target.checked)}
                  className="h-3 w-3 accent-cyan-400"
                />
                Follow
              </label>
              <Button
                variant="ghost"
                size="sm"
                icon={<Download className="h-3.5 w-3.5" />}
                onClick={exportLogs}
              >
                Export
              </Button>
            </div>
          </div>
          {loading ? (
            <Spinner />
          ) : (
            <pre className="max-h-[560px] overflow-auto whitespace-pre-wrap break-words p-4 font-mono text-[11.5px] leading-relaxed text-slate-400">
              {lines.length > 0 ? lines.join('\n') : 'Log file is empty.'}
            </pre>
          )}
        </Card>
      ) : (
        <Card className="p-0">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/[0.07] px-4 py-3">
            <div className="flex items-center gap-2.5">
              <ShieldCheck className="h-4 w-4 text-violet-300" />
              <span className="text-xs text-slate-300">Audit trail</span>
              <Badge tone="violet">{audit.length} entries</Badge>
            </div>
            <select
              value={auditLimit}
              onChange={(event) => setAuditLimit(Number(event.target.value))}
              className="rounded-lg border border-white/10 bg-[#080d1a] px-2 py-1 text-[11px] text-slate-300"
            >
              {[50, 150, 300, 500].map((value) => (
                <option key={value} value={value}>
                  last {value}
                </option>
              ))}
            </select>
          </div>
          {loading ? (
            <Spinner />
          ) : audit.length === 0 ? (
            <p className="p-5 text-xs text-slate-500">No audit entries recorded yet.</p>
          ) : (
            <div className="max-h-[600px] overflow-auto">
              <table className="table-base">
                <thead className="sticky top-0 bg-[#080c18]">
                  <tr>
                    <th className="px-5">When</th>
                    <th>Action</th>
                    <th>Actor</th>
                    <th>Resource</th>
                    <th>Detail</th>
                    <th className="pr-5">IP</th>
                  </tr>
                </thead>
                <tbody>
                  {audit.map((entry) => (
                    <tr key={entry.id}>
                      <td className="whitespace-nowrap px-5 font-mono text-[10px] text-slate-500">
                        {formatDateTime(entry.created_at)}
                      </td>
                      <td>
                        <Badge
                          tone={
                            entry.action.startsWith('admin')
                              ? 'violet'
                              : entry.action.includes('login')
                                ? 'cyan'
                                : entry.action.startsWith('job')
                                  ? 'emerald'
                                  : 'slate'
                          }
                        >
                          {entry.action}
                        </Badge>
                      </td>
                      <td className="max-w-[180px] truncate font-mono text-[10px] text-slate-400">
                        {entry.actor_email ?? (entry.actor_id ? entry.actor_id.slice(0, 12) : 'system')}
                      </td>
                      <td className="font-mono text-[10px] text-slate-500">
                        {entry.resource}
                        {entry.resource_id ? `/${entry.resource_id.slice(0, 8)}` : ''}
                      </td>
                      <td className="max-w-[260px] truncate text-[11px] text-slate-500">
                        {entry.detail ?? '—'}
                      </td>
                      <td className="pr-5 font-mono text-[10px] text-slate-600">
                        {entry.ip_address ?? '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      <Card>
        <CardHeader title="What is recorded" subtitle="Audit guarantees and limits" />
        <div className="grid gap-3 text-[11px] leading-relaxed text-slate-400 sm:grid-cols-3">
          <p>
            <span className="font-semibold text-slate-200">Recorded.</span> Authentication, registration,
            job creation and cancellation, admin user changes, settings updates and API key lifecycle.
          </p>
          <p>
            <span className="font-semibold text-slate-200">Not recorded.</span> Uploaded file contents,
            job stdout or environment secrets — logs are available separately but are not copied into
            the audit table.
          </p>
          <p>
            <span className="font-semibold text-slate-200">Retention.</span> Audit rows persist in the
            database. Rotate or archive them according to your own policy.
          </p>
        </div>
      </Card>
    </div>
  )
}
