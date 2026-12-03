/**
 * Fixed studio backdrop for the console: ambient light, a perspective
 * floor grid and a soft vignette. Gives every dashboard surface a sense
 * of being staged in a physical space instead of floating on flat black.
 */
export function AppBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 -z-10 overflow-hidden bg-[#04070d]"
    >
      <div className="absolute inset-0 bg-[radial-gradient(75%_55%_at_50%_-12%,#0d1725_0%,#070b13_55%,#04070d_100%)]" />
      <div className="stage-glow -left-40 top-1/4 h-[520px] w-[520px] bg-cyan-500/[0.10]" />
      <div className="stage-glow -right-40 top-1/3 h-[560px] w-[560px] bg-violet-600/[0.10]" />
      <div className="stage-floor" />
      <div className="absolute inset-0 bg-[radial-gradient(120%_90%_at_50%_45%,transparent_38%,#04070d_90%)]" />
      <div className="absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-white/[0.08] to-transparent" />
    </div>
  )
}
