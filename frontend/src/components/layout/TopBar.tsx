import { useEffect } from 'react'
import { Link } from 'react-router-dom'
import { Cpu, Menu, ShieldCheck, Wifi, WifiOff, Zap } from 'lucide-react'
import { useAuth } from '../../hooks/useAuth'
import { useConfig } from '../../hooks/useConfig'
import { useLive } from '../../hooks/useLive'
import { cn, formatMemory } from '../../utils/format'
import { Badge } from '../ui/Badge'

export function TopBar({
  onMenu,
  title,
  admin = false,
}: {
  onMenu: () => void
  title: string
  admin?: boolean
}) {
  const { user, refresh } = useAuth()
  const { gpu, connected, jobVersion } = useLive()
  const { config } = useConfig()

  useEffect(() => {
    if (jobVersion > 0) void refresh().catch(() => undefined)
  }, [jobVersion, refresh])

  const gpuInfo = gpu?.gpu
  const sandboxReady = config?.execution.sandbox_ready

  return (
    <header className="sticky top-3 z-30 mx-3 rounded-2xl border border-white/[0.08] bg-[#070b14]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_24px_50px_-34px_rgba(0,0,0,1)] backdrop-blur-2xl lg:mx-6">
      <div className="flex h-16 items-center justify-between gap-4 px-4 lg:px-5">
        <div className="flex items-center gap-3">
          <button
            onClick={onMenu}
            className="rounded-lg border border-white/10 p-2 text-slate-400 lg:hidden"
            aria-label="Open navigation"
          >
            <Menu className="h-4 w-4" />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-slate-100">{title}</h2>
              {admin && (
                <Badge tone="violet" className="hidden sm:inline-flex">
                  <ShieldCheck className="h-3 w-3" /> Admin
                </Badge>
              )}
            </div>
            <p className="hidden text-[11px] text-slate-500 sm:block">
              Cloud-GPU · Private compute fabric
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2 sm:gap-3">
          {sandboxReady !== undefined && (
            <span
              className={cn(
                'hidden items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider md:inline-flex',
                sandboxReady
                  ? 'border-emerald-400/20 bg-emerald-500/[0.08] text-emerald-300'
                  : 'border-amber-400/25 bg-amber-500/[0.08] text-amber-300',
              )}
              title={config?.execution.reason}
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 rounded-full',
                  sandboxReady ? 'bg-emerald-400' : 'bg-amber-400',
                )}
              />
              {sandboxReady ? 'Sandbox online' : 'Execution paused'}
            </span>
          )}

          <div className="surface-inset hidden items-center gap-3 rounded-xl px-3 py-1.5 sm:flex">
            <Cpu className="h-3.5 w-3.5 text-slate-400" />
            {gpuInfo ? (
              <div className="flex items-center gap-3 font-mono text-[11px] text-slate-400">
                <span className="text-slate-200">{gpuInfo.utilization_percent.toFixed(0)}%</span>
                <span>{formatMemory(gpuInfo.used_memory_mb)}</span>
                <span className="text-amber-300/90">
                  {gpuInfo.temperature_c ? `${gpuInfo.temperature_c.toFixed(0)}°C` : '—'}
                </span>
              </div>
            ) : (
              <span className="text-[11px] text-slate-500">No GPU</span>
            )}
          </div>

          <span
            className="surface-inset flex h-8 w-8 items-center justify-center rounded-lg"
            title={connected ? 'Live telemetry connected' : 'Reconnecting telemetry'}
          >
            {connected ? (
              <Wifi className="h-3.5 w-3.5 text-emerald-300" />
            ) : (
              <WifiOff className="h-3.5 w-3.5 text-amber-300" />
            )}
          </span>

          <Link to="/usage" className="surface-inset hidden items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs text-slate-300 transition hover:border-white/20 sm:flex">
            <Zap className="h-3.5 w-3.5 text-amber-300" />
            <span className="font-mono">{user?.credit_balance.toFixed(1) ?? '0.0'}</span>
            <span className="text-slate-500">credits</span>
          </Link>

          <div className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-gradient-to-b from-slate-600/40 to-slate-900/60 text-[11px] font-bold text-slate-100 shadow-[inset_0_1px_0_rgba(255,255,255,0.12)]">
            {(user?.full_name || user?.email || 'U').slice(0, 1).toUpperCase()}
          </div>
        </div>
      </div>
    </header>
  )
}
