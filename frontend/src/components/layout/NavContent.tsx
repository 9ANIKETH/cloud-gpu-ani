import { NavLink, useNavigate } from 'react-router-dom'
import {
  Activity,
  BarChart3,
  Cpu,
  Gauge,
  KeyRound,
  LayoutDashboard,
  ListChecks,
  LogOut,
  PlusCircle,
  Settings,
  ShieldCheck,
  SquareTerminal,
  Users,
  ScrollText,
  SlidersHorizontal,
} from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useLive } from '../../hooks/useLive'
import { cn, formatMemory } from '../../utils/format'
import { Logo } from '../ui/Logo'
import type { LucideIcon } from 'lucide-react'

interface NavItem {
  label: string
  to: string
  icon: LucideIcon
  end?: boolean
}

const clientNav: NavItem[] = [
  { label: 'Overview', to: '/', icon: LayoutDashboard, end: true },
  { label: 'GPU Monitor', to: '/gpu', icon: Gauge },
  { label: 'Create Job', to: '/jobs/new', icon: PlusCircle },
  { label: 'My Jobs', to: '/jobs', icon: ListChecks, end: true },
  { label: 'Terminal', to: '/terminal', icon: SquareTerminal },
]

const accountNav: NavItem[] = [
  { label: 'API Keys', to: '/keys', icon: KeyRound },
  { label: 'Usage & Credits', to: '/usage', icon: BarChart3 },
  { label: 'Account Settings', to: '/settings', icon: Settings },
]

const adminNav: NavItem[] = [
  { label: 'Overview', to: '/admin', icon: ShieldCheck, end: true },
  { label: 'Clients', to: '/admin/users', icon: Users },
  { label: 'All Jobs', to: '/admin/jobs', icon: ListChecks },
  { label: 'System Settings', to: '/admin/settings', icon: SlidersHorizontal },
  { label: 'Logs & Audit', to: '/admin/logs', icon: ScrollText },
]

function NavGroup({
  label,
  items,
  onNavigate,
}: {
  label: string
  items: NavItem[]
  onNavigate?: () => void
}) {
  return (
    <div>
      <p className="mb-2 px-3 text-[10px] font-semibold uppercase tracking-[0.2em] text-slate-600">
        {label}
      </p>
      <div className="space-y-1">
        {items.map((item) => (
          <NavLink
            key={item.to}
            to={item.to}
            end={item.end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'group flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium transition',
                isActive
                  ? 'border border-white/[0.10] bg-gradient-to-b from-white/[0.09] to-white/[0.025] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.10),0_12px_22px_-16px_rgba(0,0,0,1)]'
                  : 'border border-transparent text-slate-400 hover:border-white/[0.05] hover:bg-white/[0.035] hover:text-slate-100',
              )
            }
          >
            {({ isActive }) => (
              <>
                <item.icon
                  className={cn(
                    'h-[18px] w-[18px] transition',
                    isActive ? 'text-cyan-300' : 'text-slate-500 group-hover:text-slate-300',
                  )}
                />
                <span>{item.label}</span>
                {isActive && <span className="ml-auto h-1.5 w-1.5 rounded-full bg-cyan-300" />}
              </>
            )}
          </NavLink>
        ))}
      </div>
    </div>
  )
}

export function NavContent({
  variant = 'client',
  onNavigate,
}: {
  variant?: 'client' | 'admin'
  onNavigate?: () => void
}) {
  const { user, logout, isAdmin } = useAuth()
  const { gpu, connected } = useLive()
  const navigate = useNavigate()

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <div className="flex h-full flex-col gap-7 overflow-y-auto px-4 py-5">
      <div className="px-1">
        <Logo to={variant === 'admin' ? '/admin' : '/'} />
      </div>

      {variant === 'admin' ? (
        <NavGroup label="Administration" items={adminNav} onNavigate={onNavigate} />
      ) : (
        <>
          <NavGroup label="Platform" items={clientNav} onNavigate={onNavigate} />
          <NavGroup label="Account" items={accountNav} onNavigate={onNavigate} />
        </>
      )}

      <div className="mt-auto space-y-3">
        {variant === 'admin' ? (
          <NavLink
            to="/"
            onClick={onNavigate}
            className="flex items-center gap-3 rounded-xl border border-white/[0.06] bg-white/[0.025] px-3 py-2.5 text-xs text-slate-400 transition hover:border-cyan-400/20 hover:text-slate-200"
          >
            <Activity className="h-4 w-4 text-cyan-400/70" />
            Back to client console
          </NavLink>
        ) : (
          isAdmin && (
            <NavLink
              to="/admin"
              onClick={onNavigate}
              className="flex items-center gap-3 rounded-xl border border-violet-400/15 bg-violet-500/[0.07] px-3 py-2.5 text-xs font-medium text-violet-200 transition hover:border-violet-400/30 hover:bg-violet-500/[0.12]"
            >
              <ShieldCheck className="h-4 w-4" />
              Admin console
            </NavLink>
          )
        )}

        <div className="surface-inset p-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500">
              <Cpu className="h-3 w-3" /> GPU node
            </span>
            <span
              className={cn(
                'h-1.5 w-1.5 rounded-full',
                connected ? 'bg-emerald-400' : 'bg-amber-400',
              )}
            />
          </div>
          <p className="mt-2 truncate text-xs font-medium text-slate-200">
            {gpu?.gpu?.name ?? 'Detecting GPU…'}
          </p>
          {gpu?.gpu ? (
            <>
              <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/[0.07]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-cyan-400/80 to-sky-500/80"
                  style={{ width: `${Math.min(100, gpu.gpu.utilization_percent)}%` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between font-mono text-[10px] text-slate-500">
                <span>{gpu.gpu.utilization_percent.toFixed(0)}% util</span>
                <span>
                  {formatMemory(gpu.gpu.used_memory_mb)} / {formatMemory(gpu.gpu.total_memory_mb)}
                </span>
              </div>
            </>
          ) : (
            <p className="mt-1.5 text-[10px] text-amber-300/80">Telemetry unavailable</p>
          )}
        </div>

        <div className="surface-inset flex items-center gap-3 p-3">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-gradient-to-b from-slate-600/40 to-slate-900/60 text-xs font-bold text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
            {(user?.full_name || user?.email || 'U').slice(0, 1).toUpperCase()}
          </div>
          <div className="min-w-0 flex-1">
            <p className="truncate text-xs font-semibold text-slate-200">
              {user?.full_name || 'Account'}
            </p>
            <p className="truncate text-[10px] text-slate-500">{user?.email}</p>
          </div>
          <button
            onClick={handleLogout}
            className="rounded-lg p-1.5 text-slate-500 transition hover:bg-white/5 hover:text-rose-300"
            title="Sign out"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </div>
      </div>
    </div>
  )
}
