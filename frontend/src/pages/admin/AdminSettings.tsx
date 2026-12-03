import { useEffect, useState } from 'react'
import { AlertTriangle, Cpu, Gauge, RotateCcw, Save, ShieldCheck, SlidersHorizontal, Zap } from 'lucide-react'
import { PageHeader } from '../../components/ui/PageHeader'
import { Card, CardHeader } from '../../components/ui/Card'
import { Button } from '../../components/ui/Button'
import { Badge } from '../../components/ui/Badge'
import { Field, Input, Select } from '../../components/ui/Input'
import { Spinner } from '../../components/ui/Spinner'
import { useToast } from '../../components/ui/Toast'
import { adminApi, ApiError } from '../../services/api'
import type { AdminSettings as SettingsData } from '../../types'

type NumericKey = Exclude<keyof SettingsData, 'queue_strategy' | 'execution_mode' | 'sandbox_ready'>

const groups: Array<{
  title: string
  subtitle: string
  icon: typeof Cpu
  fields: Array<{ key: NumericKey; label: string; hint: string; min: number; max: number; step?: number }>
}> = [
  {
    title: 'Concurrency',
    subtitle: 'Parallel slots per execution target',
    icon: Cpu,
    fields: [
      { key: 'max_concurrent_gpu_jobs', label: 'GPU slots', hint: 'Keep at 1 on a single consumer GPU', min: 0, max: 8 },
      { key: 'max_concurrent_cpu_jobs', label: 'CPU slots', hint: 'Concurrent CPU-only containers', min: 0, max: 32 },
      { key: 'max_active_jobs_per_user', label: 'Active jobs per client', hint: 'Running plus queued', min: 1, max: 64 },
      { key: 'max_queued_jobs_per_user', label: 'Queued jobs per client', hint: 'Backpressure limit', min: 1, max: 1000 },
    ],
  },
  {
    title: 'GPU admission',
    subtitle: 'Conservative VRAM gating in megabytes',
    icon: Gauge,
    fields: [
      { key: 'gpu_memory_safety_margin_mb', label: 'Safety margin', hint: 'Left free for the desktop compositor', min: 0, max: 8192, step: 64 },
      { key: 'gpu_min_free_memory_mb', label: 'Minimum free VRAM', hint: 'Refuse admission below this headroom', min: 0, max: 8192, step: 64 },
      { key: 'gpu_default_job_memory_mb', label: 'Default job VRAM', hint: 'Applied when a client omits the value', min: 128, max: 16384, step: 64 },
      { key: 'gpu_max_job_memory_mb', label: 'Maximum job VRAM', hint: 'Hard ceiling per submission', min: 128, max: 16384, step: 64 },
    ],
  },
  {
    title: 'Time limits',
    subtitle: 'Wall clock enforcement',
    icon: ShieldCheck,
    fields: [
      { key: 'max_job_duration_seconds', label: 'Max job duration', hint: 'Scheduler-side timeout', min: 5, max: 3600 },
      { key: 'max_job_timeout_limit_seconds', label: 'Client timeout ceiling', hint: 'Upper bound accepted from clients', min: 10, max: 86400 },
      { key: 'job_retry_limit', label: 'Retry limit', hint: 'Automatic retries after infrastructure failure', min: 0, max: 5 },
    ],
  },
  {
    title: 'Pricing',
    subtitle: 'Credits per second of metered runtime',
    icon: Zap,
    fields: [
      { key: 'gpu_credits_per_second', label: 'GPU cr/s', hint: 'Charged per running GPU second', min: 0, max: 1000, step: 0.001 },
      { key: 'cpu_credits_per_second', label: 'CPU cr/s', hint: 'Charged per running CPU second', min: 0, max: 1000, step: 0.0001 },
    ],
  },
]

export default function AdminSettings() {
  const { toast } = useToast()
  const [data, setData] = useState<SettingsData | null>(null)
  const [draft, setDraft] = useState<SettingsData | null>(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [probing, setProbing] = useState(false)

  useEffect(() => {
    adminApi
      .settings()
      .then((settings) => {
        setData(settings)
        setDraft(settings)
      })
      .catch((error) => toast(error instanceof ApiError ? error.detail : 'Unable to load settings', 'error'))
      .finally(() => setLoading(false))
  }, [toast])

  const dirty = Boolean(data && draft && JSON.stringify(data) !== JSON.stringify(draft))

  const save = async () => {
    if (!draft) return
    setSaving(true)
    try {
      const updated = await adminApi.updateSettings({
        max_concurrent_gpu_jobs: draft.max_concurrent_gpu_jobs,
        max_concurrent_cpu_jobs: draft.max_concurrent_cpu_jobs,
        max_job_duration_seconds: draft.max_job_duration_seconds,
        max_job_timeout_limit_seconds: draft.max_job_timeout_limit_seconds,
        gpu_memory_safety_margin_mb: draft.gpu_memory_safety_margin_mb,
        gpu_min_free_memory_mb: draft.gpu_min_free_memory_mb,
        gpu_default_job_memory_mb: draft.gpu_default_job_memory_mb,
        gpu_max_job_memory_mb: draft.gpu_max_job_memory_mb,
        max_active_jobs_per_user: draft.max_active_jobs_per_user,
        max_queued_jobs_per_user: draft.max_queued_jobs_per_user,
        job_retry_limit: draft.job_retry_limit,
        queue_strategy: draft.queue_strategy,
        gpu_credits_per_second: draft.gpu_credits_per_second,
        cpu_credits_per_second: draft.cpu_credits_per_second,
      })
      setData(updated)
      setDraft(updated)
      toast('Runtime settings saved and applied', 'success')
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Save failed', 'error')
    } finally {
      setSaving(false)
    }
  }

  const probe = async () => {
    setProbing(true)
    try {
      const result = await adminApi.probe()
      toast(
        result.ready ? 'Sandbox ready — GPU jobs may run' : `Sandbox not ready: ${result.reason}`,
        result.ready ? 'success' : 'error',
      )
      const refreshed = await adminApi.settings()
      setData(refreshed)
      setDraft(refreshed)
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Probe failed', 'error')
    } finally {
      setProbing(false)
    }
  }

  if (loading || !draft) return <Spinner />

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Administration"
        title="System settings"
        description="Overrides are validated, persisted to the database and audited. They survive restarts and override environment defaults."
        actions={
          <>
            <Button
              variant="secondary"
              size="sm"
              icon={<ShieldCheck className="h-3.5 w-3.5" />}
              loading={probing}
              onClick={() => void probe()}
            >
              Probe sandbox
            </Button>
            <Button
              variant="secondary"
              size="sm"
              icon={<RotateCcw className="h-3.5 w-3.5" />}
              disabled={!dirty}
              onClick={() => draft && setDraft(data)}
            >
              Revert
            </Button>
            <Button
              size="sm"
              icon={<Save className="h-3.5 w-3.5" />}
              loading={saving}
              disabled={!dirty}
              onClick={() => void save()}
            >
              Save
            </Button>
          </>
        }
      />

      <div className="grid gap-3 sm:grid-cols-3">
        <Card className="flex items-center gap-3 p-4">
          <SlidersHorizontal className="h-4 w-4 text-cyan-300" />
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-600">Execution mode</p>
            <p className="font-mono text-xs text-slate-200">{draft.execution_mode}</p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <ShieldCheck className="h-4 w-4 text-cyan-300" />
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-600">Sandbox</p>
            <p className="font-mono text-xs text-slate-200">
              {draft.sandbox_ready ? 'ready' : 'not ready'}
            </p>
          </div>
        </Card>
        <Card className="flex items-center gap-3 p-4">
          <Gauge className="h-4 w-4 text-cyan-300" />
          <div>
            <p className="text-[10px] uppercase tracking-wider text-slate-600">GPU limit</p>
            <p className="font-mono text-xs text-slate-200">
              {draft.gpu_max_job_memory_mb} MB / job
            </p>
          </div>
        </Card>
      </div>

      {!draft.sandbox_ready && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-500/[0.07] px-4 py-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">The scheduler will not launch containers.</p>
            <p className="mt-0.5 text-xs text-amber-200/80">
              The sandbox probe must confirm Docker, GPU passthrough and each runtime image before any
              job starts. CUDA jobs also require the CUDA devel image.
            </p>
          </div>
        </div>
      )}

      <div className="grid gap-4 xl:grid-cols-2">
        {groups.map((group) => (
          <Card key={group.title}>
            <CardHeader
              title={
                <span className="flex items-center gap-2">
                  <group.icon className="h-4 w-4 text-cyan-300" /> {group.title}
                </span>
              }
              subtitle={group.subtitle}
            />
            <div className="grid gap-4 sm:grid-cols-2">
              {group.fields.map((field) => (
                <Field key={field.key} label={field.label} hint={field.hint}>
                  <Input
                    type="number"
                    min={field.min}
                    max={field.max}
                    step={field.step ?? 1}
                    value={Number(draft[field.key])}
                    onChange={(event) =>
                      setDraft((previous) =>
                        previous
                          ? { ...previous, [field.key]: Number(event.target.value) }
                          : previous,
                      )
                    }
                  />
                </Field>
              ))}
            </div>
          </Card>
        ))}

        <Card>
          <CardHeader title="Queue strategy" subtitle="Ordering applied to pending jobs" />
          <Field label="Strategy" hint="Fair rotation prevents one client monopolising the node">
            <Select
              value={draft.queue_strategy}
              onChange={(event) =>
                setDraft((previous) =>
                  previous ? { ...previous, queue_strategy: event.target.value } : previous,
                )
              }
            >
              <option value="fifo">FIFO — first in, first out</option>
              <option value="priority">Priority — highest first</option>
              <option value="fair">Fair — per-client rotation</option>
            </Select>
          </Field>
          <div className="mt-4 space-y-2 rounded-xl border border-white/[0.06] bg-white/[0.02] p-3 text-[11px] leading-relaxed text-slate-500">
            <p>
              <span className="font-semibold text-slate-300">FIFO</span> is predictable but ignores priority
              values.
            </p>
            <p>
              <span className="font-semibold text-slate-300">Priority</span> honours the client's priority
              field and can starve low-priority work.
            </p>
            <p>
              <span className="font-semibold text-slate-300">Fair</span> interleaves clients so no single
              account can dominate the queue.
            </p>
          </div>
        </Card>
      </div>

      <Card>
        <CardHeader title="Change review" subtitle="Only modified values are submitted" />
        {dirty && draft && data ? (
          <div className="overflow-x-auto">
            <table className="table-base">
              <thead>
                <tr>
                  <th>Field</th>
                  <th>Current</th>
                  <th>Proposed</th>
                </tr>
              </thead>
              <tbody>
                {(Object.keys(draft) as Array<keyof SettingsData>)
                  .filter((key) => key !== 'execution_mode' && key !== 'sandbox_ready')
                  .filter((key) => draft[key] !== data[key])
                  .map((key) => (
                    <tr key={key}>
                      <td className="font-mono text-xs text-slate-400">{key}</td>
                      <td className="font-mono text-xs text-slate-500">{String(data[key])}</td>
                      <td className="font-mono text-xs text-cyan-200">{String(draft[key])}</td>
                    </tr>
                  ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="flex items-center gap-2 text-xs text-slate-500">
            <Badge tone="emerald">in sync</Badge> No pending changes.
          </p>
        )}
      </Card>
    </div>
  )
}
