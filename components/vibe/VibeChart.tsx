'use client'

import React, { useState } from 'react'
import type { Drama } from '@/lib/tmdb'
import type { UserDrama } from '@/lib/supabase/archive'

export interface VibeItem {
  name: string
  pct: number
  color: string
}

export const MOCTALE_PALETTE = [
  '#c24816', // Burnt Orange
  '#0047ab', // Royal Cobalt Blue
  '#784b37', // Warm Espresso Brown
  '#c80815', // Crimson Red
  '#ff4069', // Vibrant Rose Pink
]

export const DEFAULT_VIBES: VibeItem[] = [
  { name: 'Romance', pct: 32, color: MOCTALE_PALETTE[0] },
  { name: 'Melodrama', pct: 24, color: MOCTALE_PALETTE[1] },
  { name: 'Thriller', pct: 20, color: MOCTALE_PALETTE[2] },
  { name: 'Youth', pct: 14, color: MOCTALE_PALETTE[3] },
  { name: 'Fantasy', pct: 10, color: MOCTALE_PALETTE[4] },
]

const VIBE_CATEGORIES = [
  { name: 'Romance', keywords: ['romance', 'love', 'romantic', 'couple', 'marriage', 'dating'] },
  { name: 'Melodrama', keywords: ['drama', 'melodrama', 'family', 'emotional', 'tragedy', 'tearjerker'] },
  { name: 'Thriller', keywords: ['thriller', 'crime', 'mystery', 'suspense', 'investigation', 'detective', 'murder'] },
  { name: 'Youth', keywords: ['youth', 'school', 'college', 'student', 'coming of age', 'friendship', 'teen'] },
  { name: 'Fantasy', keywords: ['fantasy', 'supernatural', 'magic', 'reincarnation', 'time travel', 'mythology'] },
  { name: 'Comedy', keywords: ['comedy', 'humor', 'sitcom', 'funny', 'hilarious'] },
  { name: 'Historical', keywords: ['historical', 'period', 'costume', 'dynasty', 'joseon', 'palace'] },
  { name: 'Action', keywords: ['action', 'martial arts', 'fighting', 'revenge', 'adventure'] },
]

/**
 * Calculates a dynamic 5-vibe distribution (totaling 100%) for a single drama.
 */
export function calculateDramaVibes(drama: Partial<Drama>): VibeItem[] {
  const scores: Record<string, number> = {}
  VIBE_CATEGORIES.forEach(v => { scores[v.name] = 10 })

  const textToScan = [
    drama.title || '',
    drama.synopsis || '',
    ...(drama.genres || []),
    ...(drama.tags || []),
  ].join(' ').toLowerCase()

  VIBE_CATEGORIES.forEach(v => {
    v.keywords.forEach(kw => {
      if (textToScan.includes(kw)) {
        scores[v.name] += 25
      }
    })
  })

  const sorted = Object.entries(scores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)

  const totalScore = sorted.reduce((sum, item) => sum + item[1], 0)
  let allocated = 0

  const items: VibeItem[] = sorted.map(([name, score], idx) => {
    let pct = Math.round((score / totalScore) * 100)
    if (idx === 4) {
      pct = Math.max(5, 100 - allocated)
    } else {
      pct = Math.max(10, pct)
    }
    allocated += pct
    return {
      name,
      pct,
      color: MOCTALE_PALETTE[idx % MOCTALE_PALETTE.length],
    }
  })

  const sum = items.reduce((acc, it) => acc + it.pct, 0)
  if (sum !== 100) {
    items[0].pct += (100 - sum)
  }

  return items
}

/**
 * Calculates Subho's personal archive taste 5-vibe distribution from all saved dramas.
 */
export function calculateArchiveVibes(savedDramas: UserDrama[]): VibeItem[] {
  if (!savedDramas || savedDramas.length === 0) {
    return DEFAULT_VIBES
  }

  const scores: Record<string, number> = {
    Romance: 15,
    Melodrama: 12,
    Thriller: 10,
    Youth: 8,
    Fantasy: 8,
    Historical: 6,
    Comedy: 6,
    Action: 5,
  }

  savedDramas.forEach(d => {
    const titleAndCountry = `${d.title} ${d.native_title || ''}`.toLowerCase()
    VIBE_CATEGORIES.forEach(v => {
      v.keywords.forEach(kw => {
        if (titleAndCountry.includes(kw)) {
          scores[v.name] += 12
        }
      })
    })
  })

  const sorted = Object.entries(scores)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 5)

  const totalScore = sorted.reduce((sum, item) => sum + item[1], 0)
  let allocated = 0

  const items: VibeItem[] = sorted.map(([name, score], idx) => {
    let pct = Math.round((score / totalScore) * 100)
    if (idx === 4) {
      pct = Math.max(5, 100 - allocated)
    } else {
      pct = Math.max(10, pct)
    }
    allocated += pct
    return {
      name,
      pct,
      color: MOCTALE_PALETTE[idx % MOCTALE_PALETTE.length],
    }
  })

  const sum = items.reduce((acc, it) => acc + it.pct, 0)
  if (sum !== 100) {
    items[0].pct += (100 - sum)
  }

  return items
}

function polarToCartesian(cx: number, cy: number, radius: number, angleRad: number) {
  return {
    x: cx + radius * Math.cos(angleRad),
    y: cy + radius * Math.sin(angleRad),
  }
}

/**
 * Builds a rounded annular sector SVG path with clean gaps between slices
 * (avoids overlapping round stroke caps).
 */
function buildRoundedArcPath(
  cx: number,
  cy: number,
  rInner: number,
  rOuter: number,
  startDeg: number,
  endDeg: number,
  cornerRadius = 2
): string {
  const spanDeg = endDeg - startDeg
  if (spanDeg <= 0.5) return ''

  const toRad = (deg: number) => ((deg - 90) * Math.PI) / 180
  const a1 = toRad(startDeg)
  const a2 = toRad(endDeg)
  const sweepRad = a2 - a1

  const maxCorner = Math.min(cornerRadius, (rOuter - rInner) / 2.2, (rInner * sweepRad) / 2.4)
  const c = Math.max(0.2, maxCorner)

  const sinOut = Math.min(0.95, c / (rOuter - c))
  const dThetaOut = Math.asin(sinOut)
  const rMidOut = (rOuter - c) * Math.cos(dThetaOut)

  const sinIn = Math.min(0.95, c / (rInner + c))
  const dThetaIn = Math.asin(sinIn)
  const rMidIn = (rInner + c) * Math.cos(dThetaIn)

  const a1Out = a1 + dThetaOut
  const a2Out = a2 - dThetaOut
  const a1In = a1 + dThetaIn
  const a2In = a2 - dThetaIn

  const p1 = polarToCartesian(cx, cy, rMidOut, a1)
  const p2 = polarToCartesian(cx, cy, rOuter, a1Out)
  const p3 = polarToCartesian(cx, cy, rOuter, a2Out)
  const p4 = polarToCartesian(cx, cy, rMidOut, a2)
  const p5 = polarToCartesian(cx, cy, rMidIn, a2)
  const p6 = polarToCartesian(cx, cy, rInner, a2In)
  const p7 = polarToCartesian(cx, cy, rInner, a1In)
  const p8 = polarToCartesian(cx, cy, rMidIn, a1)

  const largeOuter = a2Out - a1Out > Math.PI ? 1 : 0
  const largeInner = a2In - a1In > Math.PI ? 1 : 0

  return [
    `M ${p8.x.toFixed(2)} ${p8.y.toFixed(2)}`,
    `L ${p1.x.toFixed(2)} ${p1.y.toFixed(2)}`,
    `A ${c.toFixed(2)} ${c.toFixed(2)} 0 0 1 ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`,
    `A ${rOuter.toFixed(2)} ${rOuter.toFixed(2)} 0 ${largeOuter} 1 ${p3.x.toFixed(2)} ${p3.y.toFixed(2)}`,
    `A ${c.toFixed(2)} ${c.toFixed(2)} 0 0 1 ${p4.x.toFixed(2)} ${p4.y.toFixed(2)}`,
    `L ${p5.x.toFixed(2)} ${p5.y.toFixed(2)}`,
    `A ${c.toFixed(2)} ${c.toFixed(2)} 0 0 1 ${p6.x.toFixed(2)} ${p6.y.toFixed(2)}`,
    `A ${rInner.toFixed(2)} ${rInner.toFixed(2)} 0 ${largeInner} 0 ${p7.x.toFixed(2)} ${p7.y.toFixed(2)}`,
    `A ${c.toFixed(2)} ${c.toFixed(2)} 0 0 1 ${p8.x.toFixed(2)} ${p8.y.toFixed(2)}`,
    'Z',
  ].join(' ')
}

interface VibeChartProps {
  vibes?: VibeItem[]
  drama?: Partial<Drama>
  savedDramas?: UserDrama[]
  title?: string
  subtitle?: string
  onSelectVibe?: (vibeName: string) => void
  selectedVibe?: string | null
  className?: string
  borderless?: boolean
  layout?: 'vertical' | 'horizontal'
}

export default function VibeChart({
  vibes,
  drama,
  savedDramas,
  title = 'Vibe Chart',
  subtitle,
  onSelectVibe,
  selectedVibe,
  className = '',
  borderless = false,
  layout = 'vertical',
}: VibeChartProps) {
  const chartVibes = React.useMemo(() => {
    if (vibes && vibes.length > 0) return vibes
    if (drama) return calculateDramaVibes(drama)
    if (savedDramas) return calculateArchiveVibes(savedDramas)
    return calculateArchiveVibes([])
  }, [vibes, drama, savedDramas])

  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null)
  const [isMounted, setIsMounted] = useState(false)
  const [displayPct, setDisplayPct] = useState(0)
  const prevPctRef = React.useRef(0)

  // Determine active item for center readout
  const activeIdx = hoveredIdx !== null
    ? hoveredIdx
    : (selectedVibe ? chartVibes.findIndex(v => v.name.toLowerCase() === selectedVibe.toLowerCase()) : 0)
  const activeItem = chartVibes[activeIdx >= 0 ? activeIdx : 0] || chartVibes[0]

  // Initial Donut sweep transition trigger
  React.useEffect(() => {
    const timer = setTimeout(() => setIsMounted(true), 40)
    return () => clearTimeout(timer)
  }, [])

  // Clean requestAnimationFrame count-up (0% to target % over 650ms)
  React.useEffect(() => {
    let startTimestamp: number | null = null
    const duration = 650
    const startVal = prevPctRef.current
    const endVal = activeItem.pct

    let animId: number
    const step = (timestamp: number) => {
      if (!startTimestamp) startTimestamp = timestamp
      const elapsed = timestamp - startTimestamp
      const progress = Math.min(elapsed / duration, 1)
      const easeProgress = 1 - Math.pow(1 - progress, 3)
      const current = Math.round(startVal + (endVal - startVal) * easeProgress)
      setDisplayPct(current)

      if (progress < 1) {
        animId = requestAnimationFrame(step)
      } else {
        prevPctRef.current = endVal
      }
    }

    animId = requestAnimationFrame(step)
    return () => cancelAnimationFrame(animId)
  }, [activeItem.pct])

  // Gapped SVG annular path geometry (3.5deg separation, 2px rounded corners)
  const viewBoxSize = 160
  const center = viewBoxSize / 2
  const gapDeg = 3.5

  let currentDeg = 0
  const segments = chartVibes.map((item, idx) => {
    const spanDeg = (item.pct / 100) * 360
    const startDeg = currentDeg + gapDeg / 2
    const endDeg = currentDeg + spanDeg - gapDeg / 2
    currentDeg += spanDeg

    const isCurrent = (hoveredIdx === idx) || (Boolean(selectedVibe) && item.name.toLowerCase() === selectedVibe?.toLowerCase())
    const rOuter = isCurrent ? 73 : 69
    const rInner = isCurrent ? 48 : 49
    const d = buildRoundedArcPath(center, center, rInner, rOuter, startDeg, endDeg, 2)

    return {
      ...item,
      d,
      isCurrent,
      idx,
    }
  })

  const donutSvg = (sizeClass: string) => (
    <div className={`relative flex items-center justify-center shrink-0 ${sizeClass}`}>
      <svg
        viewBox={`0 0 ${viewBoxSize} ${viewBoxSize}`}
        className="w-full h-full overflow-visible transition-transform duration-700 ease-[cubic-bezier(0.16,1,0.3,1)] transform-gpu"
        style={{
          transform: isMounted ? 'rotate(0deg) scale(1)' : 'rotate(-18deg) scale(0.94)',
          opacity: isMounted ? 1 : 0,
        }}
      >
        {segments.map((seg) => (
          <path
            key={seg.name}
            d={seg.d}
            fill={seg.color}
            className="cursor-pointer transition-all duration-200 ease-out"
            style={{
              opacity: hoveredIdx !== null && hoveredIdx !== seg.idx ? 0.4 : 1,
              filter: seg.isCurrent ? `drop-shadow(0 0 8px ${seg.color}66)` : undefined,
            }}
            onMouseEnter={() => setHoveredIdx(seg.idx)}
            onMouseLeave={() => setHoveredIdx(null)}
            onClick={() => {
              setHoveredIdx(seg.idx)
              onSelectVibe?.(seg.name)
            }}
          />
        ))}
      </svg>

      {/* Center Readout */}
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center select-none">
        <span className="text-xs font-medium text-white/55 truncate max-w-[92px] px-1">
          {activeItem.name}
        </span>
        <span className="text-2xl font-bold text-white tracking-tight mt-0.5 tabular-nums leading-none">
          {displayPct}%
        </span>
      </div>
    </div>
  )

  if (layout === 'horizontal') {
    const horizontalClasses = borderless
      ? `w-full ${className}`
      : `rounded-2xl bg-[#111115] border border-white/[0.07] p-6 ${className}`

    return (
      <div className={horizontalClasses}>
        <h3 className="text-[15px] font-semibold text-white tracking-tight leading-none mb-5">
          {title}
        </h3>

        <div className="flex flex-col sm:flex-row items-center gap-8">
          {donutSvg('w-40 h-40')}

          <div className="flex-1 w-full space-y-3">
            {chartVibes.map((item, idx) => {
              const isSelected = (hoveredIdx === idx) || (Boolean(selectedVibe) && item.name.toLowerCase() === selectedVibe?.toLowerCase())
              const isDimmed = hoveredIdx !== null && hoveredIdx !== idx
              return (
                <button
                  key={item.name}
                  type="button"
                  onMouseEnter={() => setHoveredIdx(idx)}
                  onMouseLeave={() => setHoveredIdx(null)}
                  onClick={() => {
                    setHoveredIdx(idx)
                    onSelectVibe?.(item.name)
                  }}
                  className={`group w-full flex items-center py-1 px-2 -mx-2 rounded-lg transition-colors duration-150 cursor-pointer touch-manipulation select-none ${
                    isSelected ? 'bg-white/[0.05]' : 'hover:bg-white/[0.03]'
                  }`}
                >
                  <span
                    className="w-2.5 h-2.5 rounded-full shrink-0 transition-transform duration-200"
                    style={{
                      backgroundColor: item.color,
                      transform: isSelected ? 'scale(1.15)' : 'scale(1)',
                    }}
                  />
                  <span
                    className={`ml-2.5 w-20 text-left text-xs sm:text-[13px] font-medium truncate transition-colors ${
                      isSelected ? 'text-white' : 'text-white/75 group-hover:text-white'
                    }`}
                  >
                    {item.name}
                  </span>
                  <div className="h-1 flex-1 mx-4 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full transition-all duration-500 ease-out"
                      style={{
                        width: `${isMounted ? item.pct : 0}%`,
                        backgroundColor: item.color,
                        opacity: isDimmed ? 0.45 : 0.95,
                      }}
                    />
                  </div>
                  <span className="tabular-nums text-sm font-semibold text-white/90 w-9 text-right">
                    {item.pct}%
                  </span>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    )
  }

  const containerClasses = borderless
    ? `w-full h-full flex flex-col justify-between ${className}`
    : `rounded-[28px] bg-[#101016] max-md:backdrop-blur-none md:bg-[#101016]/85 md:backdrop-blur-2xl border border-white/[0.08] p-6 shadow-2xl transition-all duration-200 ${className}`

  return (
    <div className={containerClasses}>
      {/* Top Header */}
      <div className="flex items-center justify-between">
        <div>
          <h3 className="text-lg font-bold text-white tracking-tight leading-tight">{title}</h3>
          {subtitle && <p className="text-xs text-white/50 mt-0.5">{subtitle}</p>}
        </div>
      </div>

      {/* Scaled Donut Ring (w-48 h-48) with Center Readout */}
      {donutSvg('w-48 h-48 mx-auto my-1')}

      {/* Legend List */}
      <div className="flex flex-col gap-1 mt-2">
        {chartVibes.map((item, idx) => {
          const isSelected = (hoveredIdx === idx) || (Boolean(selectedVibe) && item.name.toLowerCase() === selectedVibe?.toLowerCase())
          return (
            <button
              key={item.name}
              type="button"
              onMouseEnter={() => setHoveredIdx(idx)}
              onMouseLeave={() => setHoveredIdx(null)}
              onClick={() => {
                setHoveredIdx(idx)
                onSelectVibe?.(item.name)
              }}
              className={`flex items-center justify-between py-1 px-2.5 -mx-1.5 rounded-xl transition-all duration-200 cursor-pointer touch-manipulation select-none hover:translate-x-1.5 hover:bg-white/[0.05] ${
                isSelected
                  ? 'bg-white/[0.12] border border-white/20 shadow-sm translate-x-1'
                  : 'border border-transparent'
              }`}
            >
              <div className="flex items-center gap-2.5">
                <span
                  className="w-2.5 h-2.5 rounded-full flex-shrink-0 shadow-sm transition-transform duration-200"
                  style={{
                    backgroundColor: item.color,
                    transform: isSelected ? 'scale(1.2)' : 'scale(1)',
                    boxShadow: isSelected ? `0 0 8px ${item.color}` : undefined,
                  }}
                />
                <span className={`text-xs font-medium tracking-tight ${isSelected ? 'text-white font-bold' : 'text-white/80'}`}>
                  {item.name}
                </span>
              </div>
              <span className="text-xs font-bold text-white tabular-nums">
                {item.pct}%
              </span>
            </button>
          )
        })}
      </div>
    </div>
  )
}
