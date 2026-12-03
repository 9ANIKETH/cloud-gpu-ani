import { useEffect, useRef } from 'react'

/**
 * A glowing 3D particle sphere / sparkle cluster that appears between
 * "Render" and "Network" in the hero headline, matching the Dribbble design.
 */
export function ParticleSparkle({ className = '' }: { className?: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    let animationId: number
    const dpr = Math.min(window.devicePixelRatio || 1, 2)
    const size = 38
    canvas.width = size * dpr
    canvas.height = size * dpr
    ctx.scale(dpr, dpr)

    // Generate 3D sphere points
    const count = 48
    const points: { x: number; y: number; z: number; size: number; alpha: number }[] = []
    for (let i = 0; i < count; i++) {
      const theta = Math.random() * Math.PI * 2
      const phi = Math.acos(Math.random() * 2 - 1)
      const radius = 11 + Math.random() * 4
      points.push({
        x: radius * Math.sin(phi) * Math.cos(theta),
        y: radius * Math.sin(phi) * Math.sin(theta),
        z: radius * Math.cos(phi),
        size: 0.6 + Math.random() * 1.4,
        alpha: 0.3 + Math.random() * 0.7,
      })
    }

    let angleY = 0
    let angleX = 0.2

    const render = () => {
      ctx.clearRect(0, 0, size, size)
      const cx = size / 2
      const cy = size / 2

      angleY += 0.02
      angleX += 0.008

      const cosY = Math.cos(angleY)
      const sinY = Math.sin(angleY)
      const cosX = Math.cos(angleX)
      const sinX = Math.sin(angleX)

      // Draw ambient central glow
      const glow = ctx.createRadialGradient(cx, cy, 0, cx, cy, 16)
      glow.addColorStop(0, 'rgba(165, 243, 252, 0.85)')
      glow.addColorStop(0.3, 'rgba(34, 211, 238, 0.45)')
      glow.addColorStop(0.7, 'rgba(139, 92, 246, 0.2)')
      glow.addColorStop(1, 'rgba(0, 0, 0, 0)')
      ctx.fillStyle = glow
      ctx.beginPath()
      ctx.arc(cx, cy, 16, 0, Math.PI * 2)
      ctx.fill()

      // Sort points by depth
      const projected = points.map((p) => {
        // Rotate around Y
        const x1 = p.x * cosY - p.z * sinY
        const z1 = p.z * cosY + p.x * sinY
        // Rotate around X
        const y2 = p.y * cosX - z1 * sinX
        const z2 = z1 * cosX + p.y * sinX

        const scale = 26 / (26 + z2)
        return {
          sx: cx + x1 * scale,
          sy: cy + y2 * scale,
          sz: z2,
          radius: p.size * scale,
          alpha: p.alpha * Math.max(0.15, (z2 + 15) / 30),
        }
      })

      projected.sort((a, b) => a.sz - b.sz)

      for (const p of projected) {
        ctx.beginPath()
        ctx.arc(p.sx, p.sy, Math.max(0.4, p.radius), 0, Math.PI * 2)
        ctx.fillStyle = `rgba(224, 242, 254, ${p.alpha})`
        ctx.shadowColor = '#22d3ee'
        ctx.shadowBlur = 6
        ctx.fill()
      }

      // Center bright core
      ctx.beginPath()
      ctx.arc(cx, cy, 1.8, 0, Math.PI * 2)
      ctx.fillStyle = '#ffffff'
      ctx.shadowColor = '#ffffff'
      ctx.shadowBlur = 8
      ctx.fill()

      animationId = requestAnimationFrame(render)
    }

    render()

    return () => {
      cancelAnimationFrame(animationId)
    }
  }, [])

  return (
    <span className={`inline-flex items-center justify-center align-middle mx-1.5 ${className}`}>
      <canvas
        ref={canvasRef}
        style={{ width: '38px', height: '38px' }}
        className="pointer-events-none drop-shadow-[0_0_12px_rgba(34,211,238,0.7)]"
      />
    </span>
  )
}
