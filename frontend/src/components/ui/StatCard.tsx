import type { ReactNode } from 'react'
import { cn } from '../../utils/format'

export function StatCard({
  label,
  value,
  suffix,
  hint,
  icon,
  accent = 'cyan',
  className,
  progress,
}: {
  label: string
  value: ReactNode
  suffix?: ReactNode
  hint?: ReactNode
  icon?: ReactNode
  accent?: 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose'
  className?: string
  progress?: number
}) {
  const accents = {
    cyan: 'text-cyan-300 bg-cyan-500/10 border-cyan-400/20',
    violet: 'text-violet-300 bg-violet-500/10 border-violet-400/20',
    emerald: 'text-emerald-300 bg-emerald-500/10 border-emerald-400/20',
    amber: 'text-amber-300 bg-amber-500/10 border-amber-400/20',
    rose: 'text-rose-300 bg-rose-500/10 border-rose-400/20',
  }
  const bars = {
    cyan: 'from-cyan-400 to-sky-500',
    violet: 'from-violet-400 to-fuchsia-500',
    emerald: 'from-emerald-400 to-teal-500',
    amber: 'from-amber-400 to-orange-500',
    rose: 'from-rose-400 to-pink-500',
  }

  return (
    <div className={cn('glass glass-hover animate-slide-up p-5', className)}>
      <div className="flex items-start justify-between gap-3">
        <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-slate-500">
          {label}
        </p>
        {icon && (
          <span className={cn('rounded-lg border p-1.5 shadow-[inset_0_1px_0_rgba(255,255,255,0.08),0_10px_18px_-14px_rgba(0,0,0,1)] [&>svg]:h-4 [&>svg]:w-4', accents[accent])}>
            {icon}
          </span>
        )}
      </div>
      <div className="mt-3 flex items-baseline gap-1.5">
        <span className="text-2xl font-semibold tracking-tight text-white">{value}</span>
        {suffix && <span className="text-xs font-medium text-slate-400">{suffix}</span>}
      </div>
      {typeof progress === 'number' && (
        <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-black/40 shadow-[inset_0_1px_2px_rgba(0,0,0,0.7)]">
          <div
            className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-700', bars[accent])}
            style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
          />
        </div>
      )}
      {hint && <p className="mt-2.5 text-xs text-slate-500">{hint}</p>}
    </div>
  )
}
