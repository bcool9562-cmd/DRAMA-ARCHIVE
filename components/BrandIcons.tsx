'use client'

interface ScenovaLogoProps {
  className?: string
  size?: 'sm' | 'md' | 'lg'
}

/**
 * SCENOVA Brand Emblem + Heavy Unbounded Wordmark
 *
 * Crisp circular cinema-lens aperture emblem paired with bold Unbounded display typography.
 */
export function ScenovaLogo({ className = '', size = 'md' }: ScenovaLogoProps) {
  const iconSize = size === 'lg' ? 'w-9 h-9' : size === 'sm' ? 'w-7 h-7' : 'w-8 h-8'
  const svgSize = size === 'lg' ? 'w-5 h-5' : size === 'sm' ? 'w-4 h-4' : 'w-[18px] h-[18px]'
  const textSize =
    size === 'lg'
      ? 'text-[26px] xl:text-[28px]'
      : size === 'sm'
      ? 'text-[18px]'
      : 'text-[22px]'

  return (
    <span className={`inline-flex items-center gap-3 select-none ${className}`}>
      <span
        className={`${iconSize} rounded-full bg-gradient-to-tr from-[#e11d48] to-[#f472b6] flex items-center justify-center flex-shrink-0 shadow-sm`}
      >
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
          className={`${svgSize} text-white`}
          aria-hidden="true"
        >
          <path d="M 6.5 11.5 A 5.5 5.5 0 1 1 17.5 12" />
          <path d="M 17.5 12.5 A 5.5 5.5 0 1 1 6.5 12" />
          <path d="M 7.5 16.5 L 16.5 7.5" />
        </svg>
      </span>
      <span
        className={`font-[family-name:var(--font-unbounded)] ${textSize} font-black tracking-tight leading-none text-white`}
      >
        SCENOVA
      </span>
    </span>
  )
}
