import clsx, { type ClassValue } from 'clsx'

export function cn(...inputs: ClassValue[]) {
  return clsx(inputs)
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || Number.isNaN(seconds)) return '—'
  if (seconds < 1) return `${Math.round(seconds * 1000)} ms`
  if (seconds < 60) return `${seconds.toFixed(1)} s`
  const mins = Math.floor(seconds / 60)
  const rest = Math.round(seconds % 60)
  if (mins < 60) return `${mins}m ${rest}s`
  const hours = Math.floor(mins / 60)
  return `${hours}h ${mins % 60}m`
}

export function formatMemory(mb: number | null | undefined): string {
  if (mb === null || mb === undefined) return '—'
  if (mb >= 1024) return `${(mb / 1024).toFixed(1)} GB`
  return `${Math.round(mb)} MB`
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`
}

export function formatNumber(value: number | null | undefined, digits = 1): string {
  if (value === null || value === undefined) return '—'
  return value.toLocaleString(undefined, { maximumFractionDigits: digits })
}

export function relativeTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const stamp = iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`
  const diff = Date.now() - new Date(stamp).getTime()
  const abs = Math.abs(diff)
  const suffix = diff >= 0 ? 'ago' : 'from now'
  if (abs < 45_000) return 'just now'
  const minutes = Math.floor(abs / 60_000)
  if (minutes < 60) return `${minutes}m ${suffix}`
  const hours = Math.floor(minutes / 60)
  if (hours < 24) return `${hours}h ${suffix}`
  const days = Math.floor(hours / 24)
  if (days < 30) return `${days}d ${suffix}`
  return new Date(stamp).toLocaleDateString()
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—'
  const stamp = iso.endsWith('Z') || iso.includes('+') ? iso : `${iso}Z`
  return new Date(stamp).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  })
}

export function shortId(id: string): string {
  return id.slice(0, 8)
}

export function statusColor(status: string): string {
  switch (status) {
    case 'succeeded':
      return 'text-emerald-300 bg-emerald-500/10 border-emerald-500/30'
    case 'running':
      return 'text-cyan-300 bg-cyan-500/10 border-cyan-400/30'
    case 'queued':
      return 'text-amber-300 bg-amber-500/10 border-amber-400/30'
    case 'failed':
      return 'text-rose-300 bg-rose-500/10 border-rose-400/30'
    case 'timeout':
      return 'text-orange-300 bg-orange-500/10 border-orange-400/30'
    case 'cancelled':
      return 'text-slate-300 bg-slate-500/10 border-slate-500/30'
    default:
      return 'text-slate-300 bg-slate-500/10 border-slate-500/30'
  }
}
