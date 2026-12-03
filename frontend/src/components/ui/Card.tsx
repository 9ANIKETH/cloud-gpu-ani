import type { HTMLAttributes, ReactNode } from 'react'
import { cn } from '../../utils/format'

interface CardProps extends HTMLAttributes<HTMLDivElement> {
  children: ReactNode
  hover?: boolean
  glow?: 'cyan' | 'violet' | 'none'
}

export function Card({ children, className, hover, glow = 'none', ...props }: CardProps) {
  return (
    <div
      className={cn(
        'glass p-5',
        hover && 'glass-hover',
        glow === 'cyan' && 'border-cyan-400/[0.14] shadow-[0_40px_100px_-52px_rgba(34,211,238,0.4)]',
        glow === 'violet' && 'border-violet-400/[0.14] shadow-[0_40px_100px_-52px_rgba(139,92,246,0.4)]',
        className,
      )}
      {...props}
    >
      {children}
    </div>
  )
}

export function CardHeader({
  title,
  subtitle,
  action,
  className,
}: {
  title: ReactNode
  subtitle?: ReactNode
  action?: ReactNode
  className?: string
}) {
  return (
    <div className={cn('mb-5 flex items-start justify-between gap-4', className)}>
      <div>
        <h3 className="text-sm font-semibold text-slate-100">{title}</h3>
        {subtitle && <p className="mt-1 text-xs text-slate-500">{subtitle}</p>}
      </div>
      {action}
    </div>
  )
}
