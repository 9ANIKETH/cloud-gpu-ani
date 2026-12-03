import { Loader2 } from 'lucide-react'
import { cn } from '../../utils/format'

export function Spinner({ className }: { className?: string }) {
  return (
    <div className={cn('flex items-center justify-center py-12', className)}>
      <Loader2 className="h-6 w-6 animate-spin text-cyan-400" />
    </div>
  )
}

export function PageLoader() {
  return (
    <div className="flex min-h-[50vh] items-center justify-center">
      <div className="flex flex-col items-center gap-3">
        <div className="relative">
          <div className="absolute inset-0 animate-ping rounded-full bg-cyan-400/20" />
          <Loader2 className="relative h-7 w-7 animate-spin text-cyan-300" />
        </div>
        <p className="text-xs uppercase tracking-[0.2em] text-slate-500">Loading</p>
      </div>
    </div>
  )
}
