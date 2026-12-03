import { Link } from 'react-router-dom'
import { BrandMark } from './BrandMark'
import { cn } from '../../utils/format'

export function Logo({ compact = false, to = '/' }: { compact?: boolean; to?: string }) {
  return (
    <Link to={to} className="group flex items-center gap-3">
      <span className="relative flex h-10 w-10 items-center justify-center rounded-xl border border-white/[0.12] bg-gradient-to-b from-slate-600/30 to-slate-950/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_16px_26px_-18px_rgba(0,0,0,1)]">
        <BrandMark className="h-5 w-5 text-slate-200 transition-colors group-hover:text-white" />
      </span>
      {!compact && (
        <div className="leading-tight">
          <p className="text-sm font-semibold tracking-[0.14em] text-white">
            CLOUD<span className="text-slate-500">-</span>GPU
          </p>
          <p className="text-[10px] font-medium uppercase tracking-[0.22em] text-slate-500">
            Provider Platform
          </p>
        </div>
      )}
    </Link>
  )
}

export function LogoMark({ className }: { className?: string }) {
  return (
    <div
      className={cn(
        'flex h-11 w-11 items-center justify-center rounded-2xl border border-white/[0.12] bg-gradient-to-b from-slate-600/30 to-slate-950/40 shadow-[inset_0_1px_0_rgba(255,255,255,0.14),0_16px_26px_-18px_rgba(0,0,0,1)]',
        className,
      )}
    >
      <BrandMark className="h-5 w-5 text-slate-200" />
    </div>
  )
}
