import { Link, useLocation } from 'react-router-dom'
import { Boxes, Layers, TerminalSquare, Zap } from 'lucide-react'
import { AuthBackdrop } from '../components/ui/AuthBackdrop'
import { BrandMark } from '../components/ui/BrandMark'

interface AuthLayoutProps {
  children: React.ReactNode
}

export default function AuthLayout({ children }: AuthLayoutProps) {
  const location = useLocation()
  const isRegister = location.pathname.includes('register')

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden bg-[#05070b] font-sans text-slate-100 selection:bg-cyan-500/30">
      <AuthBackdrop />

      {/* Top navigation */}
      <header className="relative z-30 mx-auto flex h-20 max-w-[1320px] items-center justify-between px-6 sm:px-8">
        <Link to="/login" className="group flex items-center gap-3">
          <BrandMark className="h-9 w-9 text-slate-200 transition-colors group-hover:text-white" />
          <span className="text-[15px] font-semibold tracking-tight text-white">
            Cloud-GPU
          </span>
        </Link>

        <div className="flex items-center gap-2.5">
          <a
            href="/docs"
            target="_blank"
            rel="noreferrer"
            className="hidden items-center gap-1.5 rounded-full border border-white/10 px-3.5 py-1.5 text-[11px] font-medium text-slate-400 transition hover:border-white/20 hover:text-slate-100 sm:inline-flex"
          >
            <TerminalSquare className="h-3.5 w-3.5" /> API
          </a>
          {isRegister ? (
            <Link
              to="/login"
              className="rounded-full border border-white/15 bg-white/[0.04] px-5 py-2 text-xs font-semibold text-white transition hover:bg-white/[0.09]"
            >
              Sign in
            </Link>
          ) : (
            <Link
              to="/register"
              className="rounded-full bg-white px-5 py-2 text-xs font-semibold text-slate-950 transition hover:bg-slate-200"
            >
              Get started
            </Link>
          )}
        </div>
      </header>

      {/* Hero + auth card */}
      <main className="relative z-20 mx-auto grid min-h-[calc(100vh-80px)] max-w-[1320px] items-center gap-12 px-6 pb-16 pt-2 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:items-start lg:gap-10 lg:pb-24 lg:pt-10">
        <section className="flex flex-col items-center text-center lg:items-start lg:text-left">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/[0.08] bg-white/[0.025] px-3.5 py-1.5 text-[11px] tracking-wide text-slate-300 backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400/80" />
            GPU compute, on demand
          </div>

          <h1 className="mt-6 text-[2.35rem] font-semibold leading-[1.04] tracking-[-0.035em] text-white sm:text-[3.1rem] lg:text-[3.65rem] xl:text-[4rem]">
            Cloud-GPU
          </h1>

          <p className="mt-4 max-w-lg text-sm leading-relaxed text-slate-400">
            {isRegister
              ? 'Create an account to request GPU capacity, containerized runtimes, and VRAM quotas across the cluster.'
              : 'Sign in to manage GPU workloads, containerized runtimes, and VRAM quotas across the cluster.'}
          </p>

          {/* Live network strip */}
          <div className="mt-5 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 font-mono text-[10.5px] tracking-wide text-slate-500 lg:justify-start">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
            <span className="text-emerald-300/80">NETWORK LIVE</span>
            <span className="text-slate-700">/</span>
            <span>12 NODES</span>
            <span className="text-slate-700">/</span>
            <span>48 GPUS</span>
            <span className="text-slate-700">/</span>
            <span>99.98% UPTIME</span>
          </div>

          {/* Feature badges */}
          <div className="mt-6 flex flex-wrap justify-center gap-2 lg:justify-start">
            <div className="flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.02] px-3 py-1.5 text-[11px] text-slate-400 backdrop-blur">
              <Boxes className="h-3.5 w-3.5 text-slate-300" /> Docker sandboxes
            </div>
            <div className="flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.02] px-3 py-1.5 text-[11px] text-slate-400 backdrop-blur">
              <Zap className="h-3.5 w-3.5 text-slate-300" /> CUDA 12.4 &amp; PyTorch 2.5
            </div>
            <div className="flex items-center gap-1.5 rounded-full border border-white/[0.07] bg-white/[0.02] px-3 py-1.5 text-[11px] text-slate-400 backdrop-blur">
              <Layers className="h-3.5 w-3.5 text-slate-300" /> Multi-tenant VRAM guard
            </div>
          </div>
        </section>

        <section className="mx-auto w-full max-w-md lg:pl-2">
          {children}
        </section>
      </main>

    </div>
  )
}
