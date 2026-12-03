import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { AppBackdrop } from '../components/layout/AppBackdrop'
import { NavContent } from '../components/layout/NavContent'
import { TopBar } from '../components/layout/TopBar'

export default function AppLayout() {
  const [open, setOpen] = useState(false)
  const location = useLocation()

  useEffect(() => {
    setOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [location.pathname])

  return (
    <div className="relative min-h-screen">
      <AppBackdrop />

      <aside className="fixed inset-y-3 left-3 z-40 hidden w-[252px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#070b14]/80 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_40px_90px_-50px_rgba(0,0,0,1)] backdrop-blur-2xl lg:block">
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/20 to-transparent" />
        <NavContent />
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-2 left-2 w-[280px] animate-fade-in overflow-hidden rounded-2xl border border-white/10 bg-[#070b16] shadow-2xl">
            <NavContent onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-[276px]">
        <TopBar onMenu={() => setOpen(true)} title="Client Console" />
        <main className="mx-auto max-w-[1600px] px-4 py-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
        <footer className="mx-auto flex max-w-[1600px] flex-col justify-between gap-2 border-t border-white/[0.05] px-4 py-5 text-[11px] text-slate-600 sm:flex-row lg:px-8">
          <span>Cloud-GPU · RTX-class private compute</span>
          <span>VRAM is coscheduled, not hardware-isolated. Treat every workload as untrusted.</span>
        </footer>
      </div>
    </div>
  )
}
