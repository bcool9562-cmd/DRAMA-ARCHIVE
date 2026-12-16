'use client'

interface ScenovaLogoProps {
  className?: string
}

/**
 * SCENOVA Monochrome & Crimson-Accent Cinema Aperture Brand Mark
 *
 * Geometric angled S-frame mark framed by viewfinder brackets with a subtle crimson corner accent.
 */
export function ScenovaLogo({ className = '' }: ScenovaLogoProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 24 24"
        fill="none"
        className="w-6 h-6 shrink-0 text-white"
        aria-hidden="true"
      >
        {/* Top-right crimson cinema-aperture bracket */}
        <path
          d="M16.5 4H19a1.5 1.5 0 0 1 1.5 1.5V8"
          stroke="#E11D48"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {/* Bottom-left muted monochrome viewfinder bracket */}
        <path
          d="M7.5 20H5a1.5 1.5 0 0 1-1.5-1.5V16"
          stroke="currentColor"
          strokeWidth="1.9"
          strokeLinecap="round"
          strokeLinejoin="round"
          strokeOpacity="0.45"
        />
        {/* Crisp stylized geometric S cinema blade */}
        <path
          d="M6.25 7.4A2.4 2.4 0 0 1 8.65 5h7.6l-1.75 2.25h-5.7a.45.45 0 0 0-.45.45v1.9c0 .2.13.37.32.43l7.75 2.45a2.5 2.5 0 0 1 1.73 2.38v1.14a2.4 2.4 0 0 1-2.4 2.4H8l1.75-2.25h5.7a.45.45 0 0 0 .45-.45v-1.7a.45.45 0 0 0-.31-.43l-7.75-2.44A2.5 2.5 0 0 1 6.25 8.8V7.4z"
          fill="currentColor"
        />
      </svg>
      <span className="text-[16px] font-bold tracking-[0.14em] text-white uppercase leading-none">
        SCENOVA
      </span>
    </span>
  )
}
