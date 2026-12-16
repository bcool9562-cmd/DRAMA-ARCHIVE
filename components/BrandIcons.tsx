'use client'

import React from 'react'

interface IconProps {
  className?: string
}

/**
 * Editorial tri-lens cinema mark + SCENOVA wordmark (Letterboxd / MUBI inspired flat tri-color overlap).
 */
export function ScenovaLogo({ className = '' }: IconProps) {
  return (
    <span className={`inline-flex items-center gap-2.5 select-none ${className}`}>
      <svg
        viewBox="0 0 36 20"
        fill="none"
        className="w-8 h-[18px] shrink-0"
        style={{ isolation: 'isolate' }}
        aria-hidden="true"
      >
        <circle cx="9.5" cy="10" r="6.5" fill="#FF4D5A" />
        <circle
          cx="18"
          cy="10"
          r="6.5"
          fill="#FF9F1C"
          style={{ mixBlendMode: 'screen' }}
        />
        <circle
          cx="26.5"
          cy="10"
          r="6.5"
          fill="#38BDF8"
          style={{ mixBlendMode: 'screen' }}
        />
      </svg>
      <span className="text-[18px] font-extrabold tracking-[0.06em] text-white uppercase leading-none">
        SCENOVA
      </span>
    </span>
  )
}

/** Flat duotone coral-amber compass ring & needle icon for Explore. */
export function ExploreIcon({ className = 'w-8 h-8' }: IconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={`${className} shrink-0 select-none`}
      aria-hidden="true"
    >
      <path
        fillRule="evenodd"
        clipRule="evenodd"
        d="M16 3C8.82 3 3 8.82 3 16s5.82 13 13 13 13-5.82 13-13S23.18 3 16 3zm0 21.5a8.5 8.5 0 1 1 0-17 8.5 8.5 0 0 1 0 17z"
        fill="#FF4D5A"
      />
      <path d="M21.4 10.6l-3.1 7.7-7.7 3.1 3.1-7.7 7.7-3.1z" fill="#FF9F1C" />
      <circle cx="16" cy="16" r="1.5" fill="#09090b" />
    </svg>
  )
}

/** Flat duotone sapphire-sky folded bookmark ribbon icon for Watchlist. */
export function WatchlistIcon({ className = 'w-8 h-8' }: IconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={`${className} shrink-0 select-none`}
      aria-hidden="true"
    >
      <path
        d="M7.5 5.5A2.5 2.5 0 0 1 10 3h12a2.5 2.5 0 0 1 2.5 2.5v22.9a.9.9 0 0 1-1.42.73L16 24.1l-7.08 5.03a.9.9 0 0 1-1.42-.73V5.5z"
        fill="#38BDF8"
      />
      <path
        d="M19.5 3H22a2.5 2.5 0 0 1 2.5 2.5v4.5H22a2.5 2.5 0 0 1-2.5-2.5V3z"
        fill="#0284C7"
      />
      <path
        d="M16 24.1l7.08 5.03a.9.9 0 0 0 1.42-.73V15.5l-8.5 8.6z"
        fill="#0284C7"
      />
    </svg>
  )
}

/** Flat duotone violet-indigo layered cinema frame icon for Currently Watching. */
export function WatchingIcon({ className = 'w-8 h-8' }: IconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={`${className} shrink-0 select-none`}
      aria-hidden="true"
    >
      <rect x="6" y="7" width="23" height="20" rx="5.5" fill="#6366F1" />
      <rect x="3" y="4" width="23" height="20" rx="5.5" fill="#A78BFA" />
      <path
        d="M12.1 10.2a.9.9 0 0 1 1.37-.77l6.2 3.8a.9.9 0 0 1 0 1.54l-6.2 3.8a.9.9 0 0 1-1.37-.77v-7.6z"
        fill="#09090b"
      />
    </svg>
  )
}

/** Flat duotone emerald-mint layered seal & checkmark icon for Finished. */
export function FinishedIcon({ className = 'w-8 h-8' }: IconProps) {
  return (
    <svg
      viewBox="0 0 32 32"
      fill="none"
      className={`${className} shrink-0 select-none`}
      aria-hidden="true"
    >
      <rect x="4" y="4" width="24" height="24" rx="7" fill="#059669" />
      <circle cx="16" cy="16" r="9.5" fill="#34D399" />
      <path
        d="M12 16.2l2.7 2.7 5.3-5.6"
        stroke="#09090b"
        strokeWidth="2.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )
}
