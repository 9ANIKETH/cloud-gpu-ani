interface BrandMarkProps {
  className?: string
}

/**
 * Custom Lucas GPU Cloud mark: three angled heatsink fins inside a
 * machined ring, with a single node indicator. Monochrome and flat so it
 * reads as a real product logo rather than a generated neon badge.
 */
export function BrandMark({ className = '' }: BrandMarkProps) {
  return (
    <svg
      viewBox="0 0 36 36"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <rect x="1" y="1" width="34" height="34" rx="11" stroke="currentColor" strokeOpacity="0.28" />
      <path
        d="M10.5 23.5 20 9.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
      />
      <path
        d="M15.5 26 25.5 11.5"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeOpacity="0.62"
      />
      <circle cx="25.4" cy="24.4" r="1.9" fill="currentColor" fillOpacity="0.85" />
    </svg>
  )
}
