import { Braces, Cpu, Layers, ShieldCheck } from 'lucide-react'

/**
 * Purely decorative CSS-3D "compute stack": an isometric deck of GPU layers
 * with a glowing core and floating capability chips. No WebGL, no images — so
 * it renders instantly and never blocks the login form.
 */
export function HeroScene() {
  return (
    <div className="scene-3d relative mx-auto h-[380px] w-full max-w-[460px] select-none">
      {/* Ambient glow */}
      <div className="pointer-events-none absolute left-1/2 top-1/2 h-72 w-72 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-500/15 blur-[90px]" />
      <div className="pointer-events-none absolute left-[38%] top-[58%] h-60 w-60 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-500/15 blur-[90px]" />

      {/* Orbit rings */}
      <div className="pointer-events-none absolute inset-0 grid place-items-center">
        <div
          className="h-[300px] w-[300px] rounded-full border border-cyan-400/15"
          style={{ transform: 'rotateX(64deg)', animation: 'orbitSpin 26s linear infinite' }}
        >
          <span className="absolute left-1/2 top-0 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-300 shadow-[0_0_14px_rgba(34,211,238,0.95)]" />
        </div>
        <div
          className="absolute h-[240px] w-[240px] rounded-full border border-violet-400/15"
          style={{ transform: 'rotateX(64deg)', animation: 'orbitSpin 18s linear infinite reverse' }}
        >
          <span className="absolute left-1/2 top-0 h-1.5 w-1.5 -translate-x-1/2 -translate-y-1/2 rounded-full bg-violet-300 shadow-[0_0_12px_rgba(167,139,250,0.95)]" />
        </div>
      </div>

      {/* Isometric deck */}
      <div className="absolute inset-0 grid place-items-center">
        <div className="iso-stage relative h-56 w-56">
          {[0, 30, 60].map((z, index) => (
            <div
              key={z}
              className="iso-layer"
              style={{ transform: `translateZ(${z}px)`, opacity: 1 - index * 0.16 }}
            />
          ))}

          {/* Core die */}
          <div
            className="iso-core h-24 w-24"
            style={{ transform: 'translate(-50%, -50%) translateZ(96px) rotateZ(0deg)' }}
          >
            <Cpu className="h-9 w-9" strokeWidth={2.2} />
          </div>

          {/* Floating capability chips */}
          <div
            className="iso-chip flex items-center gap-1.5"
            style={{ left: '-112px', top: '18px', transform: 'translateZ(140px)' }}
          >
            <ShieldCheck className="h-3 w-3 text-cyan-300" /> isolated
          </div>
          <div
            className="iso-chip flex items-center gap-1.5"
            style={{ right: '-104px', top: '74px', transform: 'translateZ(118px)' }}
          >
            <Layers className="h-3 w-3 text-violet-300" /> cuda 12.4
          </div>
          <div
            className="iso-chip flex items-center gap-1.5"
            style={{ left: '-84px', bottom: '-8px', transform: 'translateZ(132px)' }}
          >
            <Braces className="h-3 w-3 text-sky-300" /> pytorch 2.5
          </div>
        </div>
      </div>

      {/* Ground reflection */}
      <div className="pointer-events-none absolute bottom-6 left-1/2 h-16 w-64 -translate-x-1/2 rounded-[100%] bg-cyan-400/10 blur-2xl" />
    </div>
  )
}
