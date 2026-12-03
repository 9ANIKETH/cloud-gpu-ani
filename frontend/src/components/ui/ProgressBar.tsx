import { cn } from '../../utils/format'

export function ProgressBar({
  value,
  max = 100,
  tone = 'cyan',
  className,
  showLabel,
}: {
  value: number
  max?: number
  tone?: 'cyan' | 'violet' | 'emerald' | 'amber' | 'rose'
  className?: string
  showLabel?: boolean
}) {
  const percent = max <= 0 ? 0 : Math.min(100, Math.max(0, (value / max) * 100))
  const tones = {
    cyan: 'from-cyan-400 to-sky-500',
    violet: 'from-violet-400 to-fuchsia-500',
    emerald: 'from-emerald-400 to-teal-500',
    amber: 'from-amber-400 to-orange-500',
    rose: 'from-rose-400 to-pink-500',
  }
  return (
    <div className={cn('flex items-center gap-3', className)}>
      <div className="h-2 flex-1 overflow-hidden rounded-full bg-white/[0.06]">
        <div
          className={cn('h-full rounded-full bg-gradient-to-r transition-all duration-700', tones[tone])}
          style={{ width: `${percent}%` }}
        />
      </div>
      {showLabel && (
        <span className="w-12 text-right font-mono text-xs text-slate-400">
          {percent.toFixed(0)}%
        </span>
      )}
    </div>
  )
}
