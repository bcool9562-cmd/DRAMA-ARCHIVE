'use client'

interface ScenovaLogoProps {
  className?: string
}

/**
 * SCENOVA Monochrome Geometric Cinema Emblem
 *
 * Crisp film-frame & lens aperture vector mark rendered cleanly in monochrome white.
 */
export default function ScenovaLogo({ className = 'w-5 h-5 text-white' }: ScenovaLogoProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={`${className} flex-shrink-0 select-none`}
      aria-hidden="true"
    >
      <rect x="2.75" y="4.5" width="18.5" height="15" rx="2.75" />
      <path d="M7 4.5v15" strokeOpacity="0.45" />
      <path d="M17 4.5v15" strokeOpacity="0.45" />
      <circle cx="12" cy="12" r="2.85" />
    </svg>
  )
}

export function ScenovaBrand({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <ScenovaLogo className="w-5 h-5 text-white" />
      <span className="text-[15px] font-semibold tracking-[0.18em] text-white uppercase leading-none">
        SCENOVA
      </span>
    </span>
  )
}
