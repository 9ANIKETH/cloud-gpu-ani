import { useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  FileArchive,
  FileCode2,
  Gauge,
  Info,
  Rocket,
  ShieldCheck,
  Trash2,
  UploadCloud,
  Zap,
} from 'lucide-react'
import { PageHeader } from '../components/ui/PageHeader'
import { Card, CardHeader } from '../components/ui/Card'
import { Button } from '../components/ui/Button'
import { Badge } from '../components/ui/Badge'
import { Field, Input, Select } from '../components/ui/Input'
import { ProgressBar } from '../components/ui/ProgressBar'
import { useToast } from '../components/ui/Toast'
import { useConfig } from '../hooks/useConfig'
import { useLive } from '../hooks/useLive'
import { ApiError, jobsApi } from '../services/api'
import type { WorkloadType } from '../types'
import { cn, formatBytes, formatMemory } from '../utils/format'

interface WorkloadPreset {
  id: WorkloadType
  label: string
  target: 'gpu' | 'cpu'
  description: string
  extensions: string[]
  defaultTimeout: number
  defaultFiles: string
  icon: typeof Cpu
}

const presets: WorkloadPreset[] = [
  {
    id: 'python',
    label: 'Python (GPU node)',
    target: 'gpu',
    description: 'CPython on the GPU-enabled runtime. Useful for driver-adjacent tooling.',
    extensions: ['.py'],
    defaultTimeout: 60,
    defaultFiles: 'main.py',
    icon: FileCode2,
  },
  {
    id: 'pytorch',
    label: 'PyTorch / CUDA Python',
    target: 'gpu',
    description: 'PyTorch 2.5.1 with CUDA 12.4 preinstalled. No network, no package installs.',
    extensions: ['.py'],
    defaultTimeout: 120,
    defaultFiles: 'main.py',
    icon: Zap,
  },
  {
    id: 'cuda',
    label: 'CUDA C++',
    target: 'gpu',
    description: 'Compiled with nvcc inside the CUDA devel runtime, then executed.',
    extensions: ['.cu', '.cpp', '.cc', '.c'],
    defaultTimeout: 180,
    defaultFiles: 'main.cu',
    icon: Gauge,
  },
  {
    id: 'python_cpu',
    label: 'Python (CPU only)',
    target: 'cpu',
    description: 'No GPU access. Runs in the CPU runtime with a small host footprint.',
    extensions: ['.py'],
    defaultTimeout: 60,
    defaultFiles: 'main.py',
    icon: Cpu,
  },
]

const MAX_UPLOAD_DEFAULT = 25

export default function NewJob() {
  const navigate = useNavigate()
  const [params] = useSearchParams()
  const { config } = useConfig()
  const { gpu } = useLive()
  const { toast } = useToast()
  const fileInput = useRef<HTMLInputElement | null>(null)

  const initialWorkload = (params.get('workload') as WorkloadType | null) ?? 'python'
  const preset = presets.find((item) => item.id === initialWorkload) ?? presets[0]

  const [workload, setWorkload] = useState<WorkloadType>(preset.id)
  const [name, setName] = useState(params.get('name') ?? '')
  const [file, setFile] = useState<File | null>(null)
  const [isProject, setIsProject] = useState(false)
  const [entrypoint, setEntrypoint] = useState(preset.defaultFiles)
  const [priority, setPriority] = useState(5)
  const [cpuCores, setCpuCores] = useState(1)
  const [memoryMb, setMemoryMb] = useState(1024)
  const [gpuMemoryMb, setGpuMemoryMb] = useState(config?.limits.gpu_default_job_memory_mb ?? 1024)
  const [timeoutSeconds, setTimeoutSeconds] = useState(preset.defaultTimeout)
  const [dragging, setDragging] = useState(false)
  const [submitting, setSubmitting] = useState(false)
  const [errors, setErrors] = useState<Record<string, string>>({})

  const selected = presets.find((item) => item.id === workload) ?? presets[0]
  const target = selected.target

  useEffect(() => {
    if (config) {
      setGpuMemoryMb(config.limits.gpu_default_job_memory_mb)
      setTimeoutSeconds(Math.min(selected.defaultTimeout, config.limits.max_job_timeout_limit_seconds))
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [config, workload])

  useEffect(() => {
    if (!name && file) setName(file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').slice(0, 80))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [file])

  const maxUploadMb = config?.limits.max_upload_mb ?? MAX_UPLOAD_DEFAULT
  const maxTimeout = config?.limits.max_job_timeout_limit_seconds ?? 3600
  const maxGpuMemory = config?.limits.gpu_max_job_memory_mb ?? 2048
  const sandboxReady = config?.execution.sandbox_ready ?? false

  const admission = gpu?.admission

  const acceptFile = (candidate: File) => {
    setErrors((previous) => ({ ...previous, file: '' }))
    if (candidate.size > maxUploadMb * 1024 * 1024) {
      setErrors((previous) => ({
        ...previous,
        file: `File is ${formatBytes(candidate.size)}; the limit is ${maxUploadMb} MB.`,
      }))
      return
    }
    const lower = candidate.name.toLowerCase()
    const isZip = lower.endsWith('.zip')
    if (isZip) {
      setIsProject(true)
      setFile(candidate)
      if (entrypoint === selected.defaultFiles) setEntrypoint(presets.find((p) => p.id === workload)?.defaultFiles ?? entrypoint)
      return
    }
    const allowed = selected.extensions.some((extension) => lower.endsWith(extension))
    if (!allowed) {
      setErrors((previous) => ({
        ...previous,
        file: `${selected.label} accepts ${selected.extensions.join(', ')} or a .zip project.`,
      }))
      return
    }
    setIsProject(false)
    setFile(candidate)
    setEntrypoint(candidate.name)
  }

  const onDrop = (event: React.DragEvent) => {
    event.preventDefault()
    setDragging(false)
    const dropped = event.dataTransfer.files?.[0]
    if (dropped) acceptFile(dropped)
  }

  const validate = (): boolean => {
    const next: Record<string, string> = {}
    if (!file) next.file = 'Upload a source file or a .zip project.'
    if (!name.trim()) next.name = 'Give the job a descriptive name.'
    if (!entrypoint.trim()) next.entrypoint = 'Specify the entrypoint inside the upload.'
    if (cpuCores < 0.1) next.cpuCores = 'At least 0.1 vCPU.'
    if (memoryMb < 256) next.memoryMb = 'At least 256 MB of host memory.'
    if (timeoutSeconds < 5) next.timeoutSeconds = 'Minimum timeout is 5 seconds.'
    if (target === 'gpu' && (gpuMemoryMb < 128 || gpuMemoryMb > maxGpuMemory)) {
      next.gpuMemoryMb = `GPU memory must be between 128 and ${maxGpuMemory} MB.`
    }
    if (target === 'gpu' && admission && !admission.allowed) {
      // Submission is still allowed and will queue, so this is informational only.
    }
    setErrors(next)
    return Object.keys(next).length === 0
  }

  const submit = async (event: React.FormEvent) => {
    event.preventDefault()
    if (!validate() || !file) return
    setSubmitting(true)
    try {
      const form = new FormData()
      form.set('name', name.trim())
      form.set('workload_type', workload)
      form.set('entrypoint', entrypoint.trim())
      form.set('priority', String(priority))
      form.set('cpu_cores', String(cpuCores))
      form.set('memory_mb', String(memoryMb))
      form.set('gpu_memory_mb', target === 'gpu' ? String(gpuMemoryMb) : '0')
      form.set('timeout_seconds', String(timeoutSeconds))
      form.set(isProject ? 'project' : 'file', file)

      const response = await jobsApi.submit(form)
      toast(response.message, 'success')
      navigate(`/jobs/${response.job.id}`)
    } catch (error) {
      toast(error instanceof ApiError ? error.detail : 'Submission failed', 'error')
    } finally {
      setSubmitting(false)
    }
  }

  const estimatedCredits = useMemo(() => {
    const rate = target === 'gpu' ? config?.pricing.gpu_credits_per_second : config?.pricing.cpu_credits_per_second
    if (!rate) return null
    return rate * timeoutSeconds
  }, [config, target, timeoutSeconds])

  return (
    <div className="space-y-5">
      <PageHeader
        eyebrow="Submit workload"
        title="Create job"
        description="Upload untrusted code. It runs as an unprivileged user with no network, a read-only root filesystem and hard CPU, memory and time limits."
      />

      {!sandboxReady && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-400/25 bg-amber-500/[0.07] px-4 py-3 text-sm text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <div>
            <p className="font-semibold">Execution is paused on this host.</p>
            <p className="mt-0.5 text-xs text-amber-200/80">
              {config?.execution.reason ?? 'The sandbox probe has not succeeded yet.'} You can still
              queue a job; it will start once an administrator resolves the sandbox.
            </p>
          </div>
        </div>
      )}

      <form onSubmit={submit} className="grid gap-4 xl:grid-cols-[1.6fr_1fr]">
        <div className="space-y-4">
          <Card>
            <CardHeader title="Runtime" subtitle="Determines the container image and entrypoint rules" />
            <div className="grid gap-2.5 sm:grid-cols-2">
              {presets.map((item) => (
                <button
                  type="button"
                  key={item.id}
                  onClick={() => {
                    setWorkload(item.id)
                    setEntrypoint(item.defaultFiles)
                    setErrors({})
                  }}
                  className={cn(
                    'flex flex-col gap-1.5 rounded-xl border p-3.5 text-left transition',
                    workload === item.id
                      ? 'border-cyan-400/30 bg-cyan-500/[0.08]'
                      : 'border-white/[0.07] bg-white/[0.02] hover:border-white/15',
                  )}
                >
                  <div className="flex items-center justify-between">
                    <span className="flex items-center gap-2 text-sm font-medium text-slate-100">
                      <item.icon
                        className={cn('h-4 w-4', workload === item.id ? 'text-cyan-300' : 'text-slate-500')}
                      />
                      {item.label}
                    </span>
                    <Badge tone={item.target === 'gpu' ? 'cyan' : 'violet'}>{item.target}</Badge>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-500">{item.description}</p>
                </button>
              ))}
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Upload"
              subtitle={`Single source file or a .zip project up to ${maxUploadMb} MB`}
              action={<Badge tone="slate">untrusted</Badge>}
            />
            <div
              onDragOver={(event) => {
                event.preventDefault()
                setDragging(true)
              }}
              onDragLeave={() => setDragging(false)}
              onDrop={onDrop}
              className={cn(
                'flex flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-10 text-center transition',
                dragging
                  ? 'border-cyan-400/50 bg-cyan-500/[0.06]'
                  : 'border-white/10 bg-white/[0.015] hover:border-white/20',
              )}
            >
              <input
                ref={fileInput}
                type="file"
                className="hidden"
                accept={[...selected.extensions, '.zip'].join(',')}
                onChange={(event) => {
                  const chosen = event.target.files?.[0]
                  if (chosen) acceptFile(chosen)
                }}
              />
              <div className="mb-3 rounded-2xl border border-white/10 bg-white/[0.03] p-3">
                <UploadCloud className="h-6 w-6 text-cyan-300" />
              </div>
              <p className="text-sm text-slate-300">
                Drop a file here, or{' '}
                <button
                  type="button"
                  onClick={() => fileInput.current?.click()}
                  className="font-semibold text-cyan-300 hover:text-cyan-200"
                >
                  browse
                </button>
              </p>
              <p className="mt-1 text-[11px] text-slate-500">
                Accepted: {selected.extensions.join(', ')} or .zip (path traversal and symlinks are rejected)
              </p>
            </div>

            {file && (
              <div className="mt-3 flex items-center gap-3 rounded-xl border border-white/[0.08] bg-white/[0.03] px-3.5 py-3">
                {isProject ? (
                  <FileArchive className="h-5 w-5 text-violet-300" />
                ) : (
                  <FileCode2 className="h-5 w-5 text-cyan-300" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm text-slate-200">{file.name}</p>
                  <p className="font-mono text-[10px] text-slate-500">
                    {formatBytes(file.size)} · {isProject ? 'project archive' : 'single file'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setFile(null)
                    setIsProject(false)
                    if (fileInput.current) fileInput.current.value = ''
                  }}
                  className="rounded-lg p-1.5 text-slate-500 hover:bg-white/5 hover:text-rose-300"
                  aria-label="Remove file"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
            )}
            {errors.file && <p className="mt-2 text-xs text-rose-300">{errors.file}</p>}
          </Card>

          <Card>
            <CardHeader title="Job definition" subtitle="Names, entrypoint and priority" />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Job name" error={errors.name}>
                <Input
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="vector add benchmark"
                  maxLength={120}
                />
              </Field>
              <Field
                label="Entrypoint"
                hint={isProject ? 'Path inside the archive, e.g. src/main.py' : 'File name inside the upload'}
                error={errors.entrypoint}
              >
                <Input
                  value={entrypoint}
                  onChange={(event) => setEntrypoint(event.target.value)}
                  placeholder={selected.defaultFiles}
                />
              </Field>
              <Field label="Priority" hint="Higher runs first when the queue is contended">
                <Select value={priority} onChange={(event) => setPriority(Number(event.target.value))}>
                  {[10, 9, 8, 7, 6, 5, 4, 3, 2, 1].map((value) => (
                    <option key={value} value={value}>
                      {value}
                      {value === 10 ? ' — highest' : value === 5 ? ' — default' : value === 1 ? ' — lowest' : ''}
                    </option>
                  ))}
                </Select>
              </Field>
              <Field
                label="Timeout (seconds)"
                hint={`Hard wall clock limit · max ${maxTimeout}s`}
                error={errors.timeoutSeconds}
              >
                <Input
                  type="number"
                  min={5}
                  max={maxTimeout}
                  value={timeoutSeconds}
                  onChange={(event) => setTimeoutSeconds(Number(event.target.value))}
                />
              </Field>
            </div>
          </Card>

          <Card>
            <CardHeader
              title="Resources"
              subtitle="The scheduler enforces these as cgroup limits"
              action={
                target === 'gpu' ? (
                  <Badge tone={admission?.allowed ? 'emerald' : 'amber'}>
                    <ShieldCheck className="h-3 w-3" />
                    {admission?.allowed ? 'admission ready' : 'will queue'}
                  </Badge>
                ) : (
                  <Badge tone="violet">cpu only</Badge>
                )
              }
            />
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="vCPU" hint="Fractional values are rounded by the container runtime" error={errors.cpuCores}>
                <Input
                  type="number"
                  step="0.1"
                  min={0.1}
                  max={8}
                  value={cpuCores}
                  onChange={(event) => setCpuCores(Number(event.target.value))}
                />
              </Field>
              <Field label="Host memory (MB)" error={errors.memoryMb}>
                <Input
                  type="number"
                  step={128}
                  min={256}
                  max={12288}
                  value={memoryMb}
                  onChange={(event) => setMemoryMb(Number(event.target.value))}
                />
              </Field>
              {target === 'gpu' && (
                <Field
                  label="GPU memory (MB)"
                  hint={`Reserved against the 4 GB device · ceiling ${maxGpuMemory} MB`}
                  error={errors.gpuMemoryMb}
                  className="sm:col-span-2"
                >
                  <Input
                    type="number"
                    step={128}
                    min={128}
                    max={maxGpuMemory}
                    value={gpuMemoryMb}
                    onChange={(event) => setGpuMemoryMb(Number(event.target.value))}
                  />
                  <div className="mt-2">
                    <ProgressBar value={gpuMemoryMb} max={gpu?.gpu?.total_memory_mb ?? 4096} tone="violet" showLabel />
                  </div>
                </Field>
              )}
            </div>

            {target === 'gpu' && (
              <div className="mt-4 rounded-xl border border-white/[0.06] bg-black/20 p-3.5 text-xs leading-relaxed text-slate-400">
                <p className="flex items-start gap-2">
                  <Info className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-400/80" />
                  <span>
                    {admission?.reason ??
                      'Admission and free-VRAM readings are unavailable until the driver reports telemetry.'}
                    {admission?.allowed === false &&
                      ' The job is accepted but stays queued until headroom is sufficient.'}
                  </span>
                </p>
                {gpu?.gpu && (
                  <p className="mt-2 flex flex-wrap gap-x-4 gap-y-1 font-mono text-[10px] text-slate-500">
                    <span>free {formatMemory(gpu.gpu.free_memory_mb)}</span>
                    <span>reserve {formatMemory(gpu.admission.reserved_mb)}</span>
                    <span>needs {formatMemory(gpu.admission.required_mb)}</span>
                  </p>
                )}
              </div>
            )}
          </Card>
        </div>

        <div className="space-y-4">
          <Card glow="cyan" className="sticky top-20">
            <CardHeader title="Summary" subtitle="Review before submitting" />
            <div className="space-y-2.5 text-xs">
              {[
                ['Runtime', selected.label],
                ['Target', target.toUpperCase()],
                ['Entrypoint', entrypoint || '—'],
                ['Priority', String(priority)],
                ['Timeout', `${timeoutSeconds}s`],
                ['vCPU', String(cpuCores)],
                ['Memory', formatMemory(memoryMb)],
                ['VRAM', target === 'gpu' ? formatMemory(gpuMemoryMb) : 'none'],
              ].map(([label, value]) => (
                <div key={label} className="flex items-center justify-between gap-3">
                  <span className="text-slate-500">{label}</span>
                  <span className="max-w-[60%] truncate text-right font-mono text-slate-300">{value}</span>
                </div>
              ))}
            </div>

            <div className="my-4 divider" />

            <div className="space-y-2 text-[11px] text-slate-500">
              <p className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
                No network, no Docker socket, no package installs.
              </p>
              <p className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
                Runs as UID 1000 with all Linux capabilities dropped.
              </p>
              <p className="flex items-start gap-2">
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-400/80" />
                Results are collected from <code className="text-slate-400">/output</code> only.
              </p>
            </div>

            {estimatedCredits !== null && (
              <p className="mt-4 rounded-lg border border-white/[0.06] bg-white/[0.02] px-3 py-2 text-[11px] text-slate-500">
                Billed at most{' '}
                <span className="font-mono text-slate-300">{estimatedCredits.toFixed(3)} credits</span>{' '}
                if the job consumes its full timeout.
              </p>
            )}

            <Button
              type="submit"
              loading={submitting}
              className="mt-4 w-full"
              icon={<Rocket className="h-4 w-4" />}
            >
              Submit job
            </Button>
            <p className="mt-2 text-center text-[10px] text-slate-600">
              Uploads are scanned for traversal outside /workspace.
            </p>
          </Card>
        </div>
      </form>
    </div>
  )
}
