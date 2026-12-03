import { useEffect, useState } from 'react'
import { Outlet, useLocation } from 'react-router-dom'
import { AppBackdrop } from '../components/layout/AppBackdrop'
import { NavContent } from '../components/layout/NavContent'
import { TopBar } from '../components/layout/TopBar'

export default function AdminLayout() {
  const [open, setOpen] = useState(false)
  const location = useLocation()

  useEffect(() => {
    setOpen(false)
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }, [location.pathname])

  return (
    <div className="relative min-h-screen">
      <AppBackdrop />

      <aside className="fixed inset-y-3 left-3 z-40 hidden w-[252px] overflow-hidden rounded-2xl border border-violet-400/[0.12] bg-[#070a14]/85 shadow-[inset_0_1px_0_rgba(255,255,255,0.06),0_40px_90px_-50px_rgba(0,0,0,1)] backdrop-blur-2xl lg:block">
        <div className="h-1 w-full bg-gradient-to-r from-violet-500/60 via-fuchsia-400/40 to-cyan-400/40" />
        <NavContent variant="admin" />
      </aside>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => setOpen(false)} />
          <aside className="absolute inset-y-2 left-2 w-[280px] animate-fade-in overflow-hidden rounded-2xl border border-white/10 bg-[#070b16] shadow-2xl">
            <NavContent variant="admin" onNavigate={() => setOpen(false)} />
          </aside>
        </div>
      )}

      <div className="lg:pl-[276px]">
        <TopBar onMenu={() => setOpen(true)} title="Administration" admin />
        <main className="mx-auto max-w-[1600px] px-4 py-6 lg:px-8 lg:py-8">
          <Outlet />
        </main>
        <footer className="mx-auto flex max-w-[1600px] flex-col justify-between gap-2 border-t border-white/[0.05] px-4 py-5 text-[11px] text-slate-600 sm:flex-row lg:px-8">
          <span>Cloud-GPU · Administrator console</span>
          <span>All actions are audited. Suspend accounts immediately if abuse is suspected.</span>
        </footer>
      </div>
    </div>
  )
}
