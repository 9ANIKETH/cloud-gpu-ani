import { useMemo } from 'react'

/**
 * Circuit board schematic traces & grid lines matching the Dribbble screenshot background.
 */
export function CircuitBackground() {
  const traces = useMemo(
    () => [
      // Left side circuit traces
      'M 40 120 L 140 120 L 180 160 L 180 320 L 120 380 L 60 380',
      'M 10 240 L 90 240 L 130 280 L 130 520 L 220 610',
      'M 80 40 L 80 180 L 120 220 L 200 220',
      'M 20 460 L 110 460 L 160 510 L 160 700',
      'M 180 80 L 260 80 L 300 120 L 300 200',

      // Right side circuit traces
      'M 1240 100 L 1120 100 L 1080 140 L 1080 300 L 1160 380',
      'M 1280 280 L 1180 280 L 1140 320 L 1140 560 L 1060 640',
      'M 1200 480 L 1120 480 L 1070 530 L 1070 720',
      'M 1100 60 L 1040 60 L 1000 100 L 1000 220',
      'M 1260 620 L 1190 620 L 1140 670 L 1140 800',
    ],
    []
  )

  const nodes = useMemo(
    () => [
      { cx: 140, cy: 120 },
      { cx: 180, cy: 320 },
      { cx: 90, cy: 240 },
      { cx: 130, cy: 520 },
      { cx: 120, cy: 220 },
      { cx: 110, cy: 460 },
      { cx: 260, cy: 80 },
      { cx: 1120, cy: 100 },
      { cx: 1080, cy: 300 },
      { cx: 1180, cy: 280 },
      { cx: 1140, cy: 560 },
      { cx: 1120, cy: 480 },
      { cx: 1040, cy: 60 },
    ],
    []
  )

  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden select-none">
      {/* Deep dark backdrop gradient */}
      <div className="absolute inset-0 bg-[#06080d]" />

      {/* Cyber ambient glow orbs */}
      <div className="absolute -left-40 top-1/4 h-[550px] w-[550px] rounded-full bg-cyan-600/[0.08] blur-[140px]" />
      <div className="absolute -right-40 top-1/3 h-[600px] w-[600px] rounded-full bg-blue-600/[0.09] blur-[150px]" />
      <div className="absolute left-1/2 bottom-0 h-[450px] w-[900px] -translate-x-1/2 rounded-full bg-cyan-500/[0.12] blur-[160px]" />

      {/* Subtle perspective grid */}
      <div
        className="absolute inset-0 opacity-[0.25]"
        style={{
          backgroundImage: `
            linear-gradient(rgba(255, 255, 255, 0.05) 1px, transparent 1px),
            linear-gradient(90deg, rgba(255, 255, 255, 0.05) 1px, transparent 1px)
          `,
          backgroundSize: '72px 72px',
          maskImage: 'radial-gradient(ellipse 90% 80% at 50% 45%, black 40%, transparent 85%)',
        }}
      />

      {/* Circuit lines SVG */}
      <svg
        className="absolute inset-0 h-full w-full opacity-40"
        viewBox="0 0 1280 800"
        preserveAspectRatio="xMidYMid slice"
        fill="none"
      >
        <defs>
          <linearGradient id="traceGlow" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#22d3ee" stopOpacity="0.6" />
            <stop offset="100%" stopColor="#3b82f6" stopOpacity="0.2" />
          </linearGradient>
        </defs>

        {traces.map((d, index) => (
          <path
            key={index}
            d={d}
            stroke="url(#traceGlow)"
            strokeWidth="1.2"
            strokeDasharray="4 6"
            strokeLinecap="round"
          />
        ))}

        {nodes.map((node, index) => (
          <g key={index}>
            <circle cx={node.cx} cy={node.cy} r="3" fill="#22d3ee" fillOpacity="0.8" />
            <circle
              cx={node.cx}
              cy={node.cy}
              r="6"
              stroke="#22d3ee"
              strokeWidth="0.8"
              strokeOpacity="0.4"
            />
          </g>
        ))}
      </svg>
    </div>
  )
}
