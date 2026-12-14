'use client'

import { useState, useRef } from 'react'
import { motion, useMotionValue, useSpring, useTransform, useReducedMotion } from 'framer-motion'
import { RotateCw, Star, Film } from 'lucide-react'
import SafeImage from '@/components/ui/SafeImage'
import { resolveImageUrl } from '@/lib/image-utils'
import { useSupportsFineHover } from './hooks'
import type { PlayCastMember, PlayDrama } from './types'

interface HolographicCharacterCardProps {
  cast: PlayCastMember
  drama: PlayDrama
  index: number
}

const REGION_LABEL: Record<string, string> = {
  KR: 'K-Drama',
  CN: 'C-Drama',
  JP: 'J-Drama',
  TW: 'TW-Drama',
  HK: 'HK-Drama',
  TH: 'Thai Drama',
}

export default function HolographicCharacterCard({
  cast,
  drama,
  index,
}: HolographicCharacterCardProps) {
  const [isFlipped, setIsFlipped] = useState(false)
  const shouldReduceMotion = useReducedMotion()
  const fineHover = useSupportsFineHover()

  const cardRef = useRef<HTMLDivElement>(null)
  const glareRef = useRef<HTMLDivElement>(null)
  const foilRef = useRef<HTMLDivElement>(null)

  // Spring physics for organic 3D mouse tilt (Emil Kowalski standard: spring interpolation)
  const rawRotateX = useMotionValue(0)
  const rawRotateY = useMotionValue(0)
  const springRotateX = useSpring(rawRotateX, { stiffness: 240, damping: 22 })
  const springRotateY = useSpring(rawRotateY, { stiffness: 240, damping: 22 })

  // Use full transform string for GPU compositing
  const tiltTransform = useTransform(
    [springRotateX, springRotateY],
    ([rx, ry]) => `rotateX(${rx}deg) rotateY(${ry}deg)`
  )

  const profileUrl = resolveImageUrl(cast.profilePath, 'w342')

  function handleMouseMove(e: React.MouseEvent<HTMLDivElement>) {
    if (!fineHover || shouldReduceMotion || !cardRef.current) return
    const rect = cardRef.current.getBoundingClientRect()
    const px = (e.clientX - rect.left) / rect.width // 0..1
    const py = (e.clientY - rect.top) / rect.height // 0..1

    const rx = (0.5 - py) * 18 // -9deg..+9deg
    const ry = (px - 0.5) * 18 // -9deg..+9deg
    rawRotateX.set(rx)
    rawRotateY.set(ry)

    // Move specular spotlight directly on glare node (avoids inheriting CSS vars onto children)
    if (glareRef.current) {
      const gx = px * rect.width - 110
      const gy = py * rect.height - 110
      glareRef.current.style.transform = `translate3d(${gx}px, ${gy}px, 0)`
      glareRef.current.style.opacity = '0.9'
    }
    if (foilRef.current) {
      const shiftX = (px - 0.5) * 28
      const shiftY = (py - 0.5) * 28
      foilRef.current.style.transform = `translate3d(${shiftX}px, ${shiftY}px, 0) scale(1.18)`
      foilRef.current.style.opacity = isFlipped ? '0.25' : '0.45'
    }
  }

  function handleMouseLeave() {
    rawRotateX.set(0)
    rawRotateY.set(0)
    if (glareRef.current) glareRef.current.style.opacity = '0'
    if (foilRef.current) foilRef.current.style.opacity = '0'
  }

  const entranceInitial = shouldReduceMotion
    ? { opacity: 0 }
    : { opacity: 0, transform: 'translate3d(0, 14px, 0) scale(0.95)' }

  const entranceAnimate = shouldReduceMotion
    ? { opacity: 1 }
    : { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }

  return (
    <motion.div
      initial={entranceInitial}
      animate={entranceAnimate}
      transition={{
        duration: shouldReduceMotion ? 0.16 : 0.28,
        delay: shouldReduceMotion ? 0 : Math.min(index * 0.04, 0.24),
        ease: [0.23, 1, 0.32, 1],
      }}
      style={{ perspective: 950 }}
      className="w-full"
    >
      <div
        ref={cardRef}
        role="button"
        tabIndex={0}
        aria-pressed={isFlipped}
        aria-label={`${cast.character} played by ${cast.name}. Click to flip card.`}
        onClick={() => setIsFlipped((prev) => !prev)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            setIsFlipped((prev) => !prev)
          }
        }}
        onMouseMove={handleMouseMove}
        onMouseLeave={handleMouseLeave}
        className="group relative aspect-[3/4] w-full cursor-pointer select-none outline-none transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] focus-visible:ring-2 focus-visible:ring-pink-400 rounded-[20px]"
      >
        {/* Outer spring tilt wrapper */}
        <motion.div
          style={{
            transform: fineHover && !shouldReduceMotion ? tiltTransform : undefined,
            transformStyle: 'preserve-3d',
          }}
          className="relative h-full w-full"
        >
          {/* Inner 180-degree 3D flip wrapper */}
          <div
            style={{
              transformStyle: 'preserve-3d',
              transform: shouldReduceMotion
                ? undefined
                : isFlipped
                ? 'rotateY(180deg)'
                : 'rotateY(0deg)',
              transition: 'transform 460ms cubic-bezier(0.23, 1, 0.32, 1)',
            }}
            className="relative h-full w-full"
          >
            {/* ── FRONT FACE: HOLOGRAPHIC CHARACTER CARD ── */}
            <div
              style={{
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                opacity: shouldReduceMotion && isFlipped ? 0 : 1,
                transition: shouldReduceMotion ? 'opacity 180ms ease-out' : undefined,
                pointerEvents: isFlipped ? 'none' : 'auto',
              }}
              className="absolute inset-0 overflow-hidden rounded-[20px] border border-white/[0.16] bg-[#101018] shadow-[0_18px_40px_rgba(0,0,0,0.6)]"
            >
              {/* Actor Portrait */}
              <SafeImage
                src={profileUrl}
                alt={cast.name}
                size="w342"
                fill
                sizes="(max-width: 1024px) 45vw, 220px"
                className="object-cover object-top"
                fallbackText={cast.name.slice(0, 2)}
              />

              {/* Shifting Iridescent Holo Foil Sheen */}
              <div
                ref={foilRef}
                aria-hidden="true"
                className="pointer-events-none absolute -inset-6 opacity-0 transition-opacity duration-200 mix-blend-color-dodge"
                style={{
                  background:
                    'linear-gradient(125deg, transparent 15%, rgba(244,114,182,0.42) 32%, rgba(168,85,247,0.42) 48%, rgba(56,189,248,0.42) 64%, transparent 82%)',
                }}
              />

              {/* Direct-Positioned Specular Radial Glare */}
              <div
                ref={glareRef}
                aria-hidden="true"
                className="pointer-events-none absolute top-0 left-0 h-[220px] w-[220px] rounded-full opacity-0 transition-opacity duration-200"
                style={{
                  background:
                    'radial-gradient(circle, rgba(255,255,255,0.28) 0%, rgba(244,114,182,0.12) 35%, transparent 70%)',
                }}
              />

              {/* Subtle Top Rim Vignette */}
              <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/70 via-black/20 to-transparent" />

              {/* Bottom Dark Glass Gradient Scrim */}
              <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#050507] via-[#050507]/85 to-transparent" />

              {/* Top Billing Badge */}
              <div
                style={{ transform: 'translateZ(20px)' }}
                className="absolute top-3 left-3 right-3 flex items-center justify-between gap-2 pointer-events-none"
              >
                <span className="inline-flex items-center gap-1 rounded-full bg-black/65 border border-white/15 px-2.5 py-0.5 text-[10px] font-bold tracking-wide text-pink-200 uppercase">
                  {index < 2 ? 'Lead' : `#${index + 1}`}
                </span>
                <span className="flex h-6 w-6 items-center justify-center rounded-full bg-black/55 border border-white/15 text-white/70 opacity-0 group-hover:opacity-100 transition-opacity duration-200">
                  <RotateCw size={11} />
                </span>
              </div>

              {/* Floating Foreground Character Name Plate (Z-lifted) */}
              <div
                style={{ transform: 'translateZ(28px)' }}
                className="absolute inset-x-3 bottom-3 pointer-events-none"
              >
                <p className="text-[10px] font-semibold uppercase tracking-wider text-pink-300/85 truncate">
                  {cast.name}
                </p>
                <h4 className="mt-0.5 text-[15px] font-extrabold tracking-tight text-white leading-snug line-clamp-2 drop-shadow-[0_2px_6px_rgba(0,0,0,0.9)]">
                  {cast.character}
                </h4>
              </div>
            </div>

            {/* ── BACK FACE: ROLE DOSSIER (180° FLIPPED) ── */}
            <div
              style={{
                backfaceVisibility: 'hidden',
                WebkitBackfaceVisibility: 'hidden',
                transform: shouldReduceMotion ? undefined : 'rotateY(180deg)',
                opacity: shouldReduceMotion ? (isFlipped ? 1 : 0) : 1,
                transition: shouldReduceMotion ? 'opacity 180ms ease-out' : undefined,
                pointerEvents: isFlipped ? 'auto' : 'none',
              }}
              className="absolute inset-0 overflow-hidden rounded-[20px] border border-pink-400/35 bg-gradient-to-br from-[#161423] via-[#0e0d15] to-[#1a1021] p-4 flex flex-col justify-between shadow-[0_18px_40px_rgba(0,0,0,0.7)]"
            >
              {/* Subtle top holographic rim */}
              <div className="pointer-events-none absolute -top-12 inset-x-0 h-32 bg-[radial-gradient(ellipse_at_top,rgba(244,114,182,0.28),transparent_70%)]" />

              {/* Header: Mini Avatar & Character */}
              <div className="relative z-10 flex items-center gap-3">
                <div className="relative h-12 w-12 flex-shrink-0 overflow-hidden rounded-full border border-pink-400/40 bg-black/50">
                  <SafeImage
                    src={profileUrl}
                    alt={cast.name}
                    size="w185"
                    fill
                    sizes="48px"
                    className="object-cover object-top"
                  />
                </div>
                <div className="min-w-0">
                  <p className="text-[10px] font-bold uppercase tracking-wider text-pink-300">
                    Character Profile
                  </p>
                  <h4 className="text-sm font-extrabold text-white leading-tight line-clamp-2">
                    {cast.character}
                  </h4>
                </div>
              </div>

              {/* Center Details */}
              <div className="relative z-10 space-y-2.5 my-2 text-left">
                <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2">
                  <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">
                    Portrayed By
                  </p>
                  <p className="text-xs font-bold text-white truncate mt-0.5">{cast.name}</p>
                  {cast.originalName && (
                    <p className="text-[11px] text-white/50 truncate">{cast.originalName}</p>
                  )}
                </div>

                <div className="rounded-xl bg-white/[0.04] border border-white/[0.08] px-3 py-2">
                  <div className="flex items-center gap-1.5 text-[10px] uppercase tracking-wider text-white/45 font-semibold">
                    <Film size={10} className="text-purple-300" />
                    <span>Drama</span>
                  </div>
                  <p className="text-xs font-bold text-white line-clamp-2 mt-0.5">{drama.title}</p>
                  <div className="mt-1 flex items-center gap-2 text-[10px] text-white/55">
                    <span>{REGION_LABEL[drama.country] || drama.country}</span>
                    {drama.releaseYear > 0 && <span>• {drama.releaseYear}</span>}
                    {drama.rating > 0 && (
                      <span className="inline-flex items-center gap-0.5 text-amber-300 font-semibold">
                        <Star size={9} className="fill-amber-300" />
                        {drama.rating.toFixed(1)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Footer */}
              <div className="relative z-10 flex items-center justify-between text-[10px] text-white/50 font-medium pt-1 border-t border-white/[0.08]">
                <span>Cast Order #{index + 1}</span>
                <span className="inline-flex items-center gap-1 text-pink-300 font-semibold">
                  <RotateCw size={10} /> Flip
                </span>
              </div>
            </div>
          </div>
        </motion.div>
      </div>
    </motion.div>
  )
}
