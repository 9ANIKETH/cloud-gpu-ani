/**
 * Full-page backdrop for the auth screens: the studio GPU render supplied
 * by the product team, faded into the page with a soft elliptical mask.
 * The photo sits behind the hero copy and the auth card.
 */
export function AuthBackdrop() {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none fixed inset-0 overflow-hidden bg-[#05070b]"
    >
      {/* Studio ambient light */}
      <div className="absolute inset-0 bg-[radial-gradient(80%_60%_at_50%_0%,#0e1620_0%,#070b11_55%,#05070b_100%)]" />

      {/* Fine engineering grid */}
      <div
        className="absolute inset-0 opacity-30"
        style={{
          backgroundImage:
            'linear-gradient(rgba(148,163,184,0.05) 1px, transparent 1px), linear-gradient(90deg, rgba(148,163,184,0.05) 1px, transparent 1px)',
          backgroundSize: '96px 96px',
          maskImage: 'radial-gradient(ellipse 90% 75% at 45% 40%, black 25%, transparent 85%)',
          WebkitMaskImage:
            'radial-gradient(ellipse 90% 75% at 45% 40%, black 25%, transparent 85%)',
        }}
      />

      {/* GPU photo, blended into the page */}
      <div className="absolute inset-x-0 bottom-[-6%] flex justify-center lg:inset-auto lg:bottom-[-44px] lg:left-[-30px] lg:justify-start">
        <img
          src="/assets/gpu-rtx-5060.jpg"
          alt=""
          draggable={false}
          onError={(event) => {
            event.currentTarget.src = '/assets/gpu-rtx-5060.webp'
          }}
          className="w-[150vw] max-w-none select-none opacity-50 sm:w-[125vw] sm:opacity-70 lg:w-[1080px] lg:opacity-100 xl:w-[1180px]"
          style={{
            maskImage:
              'radial-gradient(ellipse 72% 72% at 50% 52%, black 42%, transparent 78%)',
            WebkitMaskImage:
              'radial-gradient(ellipse 72% 72% at 50% 52%, black 42%, transparent 78%)',
          }}
        />
      </div>

      {/* Edge fades only where they help legibility */}
      <div className="absolute inset-x-0 top-0 h-40 bg-gradient-to-b from-[#05070b] via-[#05070b]/70 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 h-24 bg-gradient-to-t from-[#05070b] to-transparent" />
      <div className="absolute inset-y-0 right-0 hidden w-[36%] bg-gradient-to-l from-[#05070b] via-[#05070b]/85 to-transparent lg:block" />
    </div>
  )
}
