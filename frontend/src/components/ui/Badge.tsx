import { CheckCircle2, CircleDashed, Loader2, XCircle, Ban, TimerOff } from 'lucide-react'
import { cn, statusColor } from '../../utils/format'

const icons: Record<string, typeof CheckCircle2> = {
  succeeded: CheckCircle2,
  running: Loader2,
  queued: CircleDashed,
  failed: XCircle,
  cancelled: Ban,
  timeout: TimerOff,
}

export function StatusBadge({ status, className }: { status: string; className?: string }) {
  const Icon = icons[status] ?? CircleDashed
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold capitalize',
        statusColor(status),
        className,
      )}
    >
      <Icon className={cn('h-3 w-3', status === 'running' && 'animate-spin')} />
      {status}
    </span>
  )
}

export function Badge({
  children,
  tone = 'slate',
  className,
}: {
  children: React.ReactNode
  tone?: 'slate' | 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose'
  className?: string
}) {
  const tones = {
    slate: 'border-slate-500/30 bg-slate-500/10 text-slate-300',
    cyan: 'border-cyan-400/30 bg-cyan-500/10 text-cyan-300',
    violet: 'border-violet-400/30 bg-violet-500/10 text-violet-300',
    emerald: 'border-emerald-400/30 bg-emerald-500/10 text-emerald-300',
    amber: 'border-amber-400/30 bg-amber-500/10 text-amber-300',
    rose: 'border-rose-400/30 bg-rose-500/10 text-rose-300',
  }
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[11px] font-medium',
        tones[tone],
        className,
      )}
    >
      {children}
    </span>
  )
}
