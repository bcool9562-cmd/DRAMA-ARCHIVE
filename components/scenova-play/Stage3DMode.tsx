'use client'

import { useState, useEffect, useRef, useMemo, useCallback } from 'react'
import { useReducedMotion } from 'framer-motion'
import {
  ChevronLeft,
  ChevronRight,
  Search,
  X,
  Shuffle,
  Sparkles,
  Loader2,
  User,
  Star,
  MousePointerClick,
} from 'lucide-react'
import SafeImage from '@/components/ui/SafeImage'
import HolographicCharacterCard from './HolographicCharacterCard'
import { usePageVisible } from './hooks'
import type { ArchiveScopeFilter, PlayCastMember, PlayDrama } from './types'

interface Stage3DModeProps {
  dramas: PlayDrama[]
  creditsMap: Record<number, PlayCastMember[]>
  loadingDramaIds: Record<number, boolean>
  prioritizeDrama: (tmdbId: number) => void
}

const RING_CAPACITY = 12
const CARD_WIDTH = 158

export default function Stage3DMode({
  dramas,
  creditsMap,
  loadingDramaIds,
  prioritizeDrama,
}: Stage3DModeProps) {
  const shouldReduceMotion = useReducedMotion()
  const isPageVisible = usePageVisible()

  const [scope, setScope] = useState<ArchiveScopeFilter>('all')
  const [searchQuery, setSearchQuery] = useState('')
  const [deckPage, setDeckPage] = useState(0)
  const [shuffledOrder, setShuffledOrder] = useState<number[] | null>(null)
  const [focusedSlot, setFocusedSlot] = useState(0)
  const [selectedDramaId, setSelectedDramaId] = useState<number | null>(
    () => dramas[0]?.tmdbId ?? null
  )

  // Filtered drama list from READ-ONLY archive
  const filteredDramas = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    let base = dramas.filter((d) => {
      if (scope === 'active') return d.status === 'watching' || d.status === 'watchlist'
      if (scope === 'finished') return d.status === 'finished'
      return true
    })

    if (q) {
      base = base.filter(
        (d) =>
          d.title.toLowerCase().includes(q) ||
          (d.nativeTitle && d.nativeTitle.toLowerCase().includes(q))
      )
    }

    if (shuffledOrder && !q) {
      const map = new Map(base.map((d) => [d.tmdbId, d]))
      const arranged: PlayDrama[] = []
      for (const id of shuffledOrder) {
        const item = map.get(id)
        if (item) arranged.push(item)
      }
      // Include any newly loaded dramas not yet in shuffledOrder
      for (const item of base) {
        if (!shuffledOrder.includes(item.tmdbId)) arranged.push(item)
      }
      return arranged
    }

    return base
  }, [dramas, scope, searchQuery, shuffledOrder])

  const totalDecks = Math.max(1, Math.ceil(filteredDramas.length / RING_CAPACITY))
  const safeDeckPage = Math.min(deckPage, totalDecks - 1)

  const ringDramas = useMemo(() => {
    const start = safeDeckPage * RING_CAPACITY
    return filteredDramas.slice(start, start + RING_CAPACITY)
  }, [filteredDramas, safeDeckPage])

  // Ring geometry
  const ringCount = ringDramas.length
  const stepDeg = ringCount > 0 ? 360 / ringCount : 360
  const ringRadius = useMemo(() => {
    if (ringCount <= 1) return 0
    if (ringCount === 2) return 190
    return Math.max(
      230,
      Math.min(410, Math.round((CARD_WIDTH + 34) / (2 * Math.tan(Math.PI / ringCount))))
    )
  }, [ringCount])

  // Direct DOM rotation state (60/120fps without React re-renders during drag/inertia)
  const ringRef = useRef<HTMLDivElement>(null)
  const currentAngleRef = useRef(0)
  const targetAngleRef = useRef(0)
  const rafRef = useRef<number | null>(null)
  const isAnimatingRef = useRef(false)

  // Drag state with pointer capture + velocity
  const dragStateRef = useRef<{
    active: boolean
    pointerId: number | null
    startX: number
    startAngle: number
    lastX: number
    lastTime: number
    velocityDegPerMs: number
    movedPx: number
  }>({
    active: false,
    pointerId: null,
    startX: 0,
    startAngle: 0,
    lastX: 0,
    lastTime: 0,
    velocityDegPerMs: 0,
    movedPx: 0,
  })

  const applyRingTransform = useCallback(
    (angleDeg: number) => {
      currentAngleRef.current = angleDeg
      if (ringRef.current) {
        ringRef.current.style.transform = `translate3d(0, 0, -${ringRadius}px) rotateY(${angleDeg}deg)`
      }
    },
    [ringRadius]
  )

  const getNormalizedSlot = useCallback(
    (angleDeg: number) => {
      if (ringCount <= 0) return 0
      const raw = Math.round(-angleDeg / stepDeg)
      return ((raw % ringCount) + ringCount) % ringCount
    },
    [ringCount, stepDeg]
  )

  // Spring/ease loop towards targetAngleRef
  const startSettleLoop = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    isAnimatingRef.current = true

    const tick = () => {
      if (dragStateRef.current.active || !isPageVisible) {
        isAnimatingRef.current = false
        return
      }

      if (shouldReduceMotion) {
        applyRingTransform(targetAngleRef.current)
        isAnimatingRef.current = false
        return
      }

      const diff = targetAngleRef.current - currentAngleRef.current
      if (Math.abs(diff) < 0.08) {
        applyRingTransform(targetAngleRef.current)
        isAnimatingRef.current = false
        return
      }

      applyRingTransform(currentAngleRef.current + diff * 0.16)
      rafRef.current = requestAnimationFrame(tick)
    }

    rafRef.current = requestAnimationFrame(tick)
  }, [applyRingTransform, isPageVisible, shouldReduceMotion])

  // Snap to shortest rotational path to target slot
  const spinToSlot = useCallback(
    (slotIndex: number) => {
      if (ringCount === 0) return
      const normalizedSlot = ((slotIndex % ringCount) + ringCount) % ringCount
      const desiredMod = -normalizedSlot * stepDeg
      const current = currentAngleRef.current

      // Find shortest angular delta modulo 360
      const delta = ((desiredMod - current) % 360 + 540) % 360 - 180
      targetAngleRef.current = current + delta
      setFocusedSlot(normalizedSlot)

      const targetDrama = ringDramas[normalizedSlot]
      if (targetDrama) {
        setSelectedDramaId(targetDrama.tmdbId)
        prioritizeDrama(targetDrama.tmdbId)
      }

      startSettleLoop()
    },
    [ringCount, stepDeg, ringDramas, prioritizeDrama, startSettleLoop]
  )

  // Helper called by UI controls when ring deck changes
  const resetRingSelection = useCallback(() => {
    applyRingTransform(0)
    targetAngleRef.current = 0
    setFocusedSlot(0)
    setSelectedDramaId(null)
  }, [applyRingTransform])

  // Keep DOM transform and credits prioritized when deck/radius changes
  useEffect(() => {
    applyRingTransform(0)
    targetAngleRef.current = 0
    if (ringDramas[0]) {
      prioritizeDrama(ringDramas[0].tmdbId)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [safeDeckPage, scope, searchQuery, ringRadius])

  // Keyboard navigation (Left / Right arrows when not inside input)
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      const tag = (document.activeElement?.tagName || '').toLowerCase()
      if (tag === 'input' || tag === 'textarea') return
      if (ringCount === 0) return

      if (e.key === 'ArrowRight') {
        e.preventDefault()
        spinToSlot(focusedSlot + 1)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        spinToSlot(focusedSlot - 1)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [focusedSlot, ringCount, spinToSlot])

  // Pause rAF loop on unmount or hidden tab
  useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current)
    }
  }, [])

  function handlePointerDown(e: React.PointerEvent<HTMLDivElement>) {
    if (ringCount <= 1) return
    if (dragStateRef.current.active) return

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = null
    }

    e.currentTarget.setPointerCapture?.(e.pointerId)
    dragStateRef.current = {
      active: true,
      pointerId: e.pointerId,
      startX: e.clientX,
      startAngle: currentAngleRef.current,
      lastX: e.clientX,
      lastTime: performance.now(),
      velocityDegPerMs: 0,
      movedPx: 0,
    }
  }

  function handlePointerMove(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragStateRef.current
    if (!ds.active || ds.pointerId !== e.pointerId) return

    const dxTotal = e.clientX - ds.startX
    ds.movedPx = Math.max(ds.movedPx, Math.abs(dxTotal))

    const now = performance.now()
    const dt = Math.max(1, now - ds.lastTime)
    const stepX = e.clientX - ds.lastX
    const degDelta = stepX * 0.24
    ds.velocityDegPerMs = degDelta / dt
    ds.lastX = e.clientX
    ds.lastTime = now

    const nextAngle = ds.startAngle + dxTotal * 0.24
    applyRingTransform(nextAngle)
  }

  function handlePointerUp(e: React.PointerEvent<HTMLDivElement>) {
    const ds = dragStateRef.current
    if (!ds.active || ds.pointerId !== e.pointerId) return

    ds.active = false
    ds.pointerId = null

    if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }

    if (ds.movedPx < 8) return

    // Apply momentum projection on drag release
    const momentum = Math.max(-90, Math.min(90, ds.velocityDegPerMs * 160))
    const projectedAngle = currentAngleRef.current + momentum
    const snappedAngle = Math.round(projectedAngle / stepDeg) * stepDeg

    targetAngleRef.current = snappedAngle
    const slot = getNormalizedSlot(snappedAngle)
    setFocusedSlot(slot)

    const chosen = ringDramas[slot]
    if (chosen) {
      setSelectedDramaId(chosen.tmdbId)
      prioritizeDrama(chosen.tmdbId)
    }

    startSettleLoop()
  }

  // Horizontal wheel / trackpad gesture support on the 3D stage
  const wheelLockRef = useRef(0)
  function handleWheel(e: React.WheelEvent<HTMLDivElement>) {
    if (ringCount <= 1) return
    const primary = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.shiftKey ? e.deltaY : 0
    if (Math.abs(primary) < 8) return

    const now = performance.now()
    if (now - wheelLockRef.current < 160) return
    wheelLockRef.current = now
    spinToSlot(focusedSlot + (primary > 0 ? 1 : -1))
  }

  function handleShuffle() {
    const ids = filteredDramas.map((d) => d.tmdbId)
    for (let i = ids.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1))
      ;[ids[i], ids[j]] = [ids[j], ids[i]]
    }
    setShuffledOrder(ids)
    setDeckPage(0)
    resetRingSelection()
  }

  const safeFocusedSlot = ringCount > 0 ? Math.min(focusedSlot, ringCount - 1) : 0
  const activeDrama =
    ringDramas.find((d) => d.tmdbId === selectedDramaId) || ringDramas[safeFocusedSlot] || null
  const activeCast = activeDrama ? creditsMap[activeDrama.tmdbId] : undefined
  const isFetchingCast = activeDrama ? Boolean(loadingDramaIds[activeDrama.tmdbId]) : false

  const activeCount = useMemo(
    () => dramas.filter((d) => d.status === 'watching' || d.status === 'watchlist').length,
    [dramas]
  )
  const finishedCount = useMemo(
    () => dramas.filter((d) => d.status === 'finished').length,
    [dramas]
  )

  return (
    <div className="space-y-8">
      {/* ── STAGE FILTER & SEARCH TOOLBAR ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-4 py-3">
        {/* Scope Pills */}
        <div className="flex flex-wrap items-center gap-1.5">
          {[
            { id: 'all' as const, label: `All Archive (${dramas.length})` },
            { id: 'active' as const, label: `Watching & Watchlist (${activeCount})` },
            { id: 'finished' as const, label: `Finished (${finishedCount})` },
          ].map((item) => {
            const active = scope === item.id
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setScope(item.id)
                  setDeckPage(0)
                  resetRingSelection()
                }}
                className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition-colors duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] cursor-pointer ${
                  active
                    ? 'bg-gradient-to-r from-rose-500/85 to-purple-600/85 text-white border border-white/20 shadow-sm'
                    : 'bg-white/[0.05] text-white/60 border border-white/[0.08] hover:text-white hover:bg-white/[0.09]'
                }`}
              >
                {item.label}
              </button>
            )
          })}
        </div>

        {/* Search & Shuffle / Batch Pagination */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex items-center">
            <Search size={13} className="absolute left-3 text-white/40 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => {
                setSearchQuery(e.target.value)
                setDeckPage(0)
                resetRingSelection()
              }}
              placeholder="Jump to drama..."
              className="h-8 w-44 sm:w-52 rounded-full border border-white/[0.1] bg-[#0b0b12] pl-8 pr-7 text-xs text-white placeholder-white/35 outline-none transition-colors focus:border-pink-400/50"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => {
                  setSearchQuery('')
                  setDeckPage(0)
                  resetRingSelection()
                }}
                aria-label="Clear filter"
                className="absolute right-2 text-white/50 hover:text-white cursor-pointer"
              >
                <X size={12} />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={handleShuffle}
            title="Shuffle 3D Ring"
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.05] px-3 text-xs font-semibold text-white/80 hover:bg-white/[0.1] hover:text-white active:scale-[0.97] transition-transform duration-150 cursor-pointer"
          >
            <Shuffle size={12} className="text-pink-300" />
            <span>Shuffle</span>
          </button>

          {totalDecks > 1 && (
            <div className="inline-flex items-center gap-1 rounded-full border border-white/[0.1] bg-[#0b0b12] px-1.5 py-0.5 text-[11px] font-medium text-white/70">
              <button
                type="button"
                onClick={() => {
                  setDeckPage((p) => (p - 1 + totalDecks) % totalDecks)
                  resetRingSelection()
                }}
                aria-label="Previous ring batch"
                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/10 active:scale-95 cursor-pointer"
              >
                <ChevronLeft size={13} />
              </button>
              <span className="px-1.5 tabular-nums">
                Ring {safeDeckPage + 1}/{totalDecks}
              </span>
              <button
                type="button"
                onClick={() => {
                  setDeckPage((p) => (p + 1) % totalDecks)
                  resetRingSelection()
                }}
                aria-label="Next ring batch"
                className="flex h-6 w-6 items-center justify-center rounded-full hover:bg-white/10 active:scale-95 cursor-pointer"
              >
                <ChevronRight size={13} />
              </button>
            </div>
          )}
        </div>
      </div>

      {/* ── INTERACTIVE 3D DRAMA POSTER RING ── */}
      <section className="relative overflow-hidden rounded-[28px] border border-white/[0.08] bg-gradient-to-b from-[#10101a]/90 via-[#090910] to-[#06060a] pt-6 pb-8 shadow-2xl">
        {/* Subtle radial spotlight above front card */}
        <div className="pointer-events-none absolute -top-24 left-1/2 -translate-x-1/2 h-72 w-[520px] rounded-full bg-[radial-gradient(ellipse_at_center,rgba(244,114,182,0.16),rgba(168,85,247,0.08)_50%,transparent_75%)]" />

        {/* Stage Caption & Controls */}
        <div className="relative z-20 flex items-center justify-between px-6 mb-2">
          <div>
            <p className="text-[11px] font-bold uppercase tracking-[0.16em] text-pink-300/80">
              3D Archive Ring
            </p>
            <p className="text-xs text-white/45 mt-0.5">
              Drag, scroll horizontally, or use Arrow keys to spin • Click any poster to reveal cast
            </p>
          </div>
          {ringCount > 1 && (
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => spinToSlot(focusedSlot - 1)}
                aria-label="Previous drama"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.06] text-white/80 hover:bg-white/[0.14] hover:text-white active:scale-[0.95] transition-transform duration-150 cursor-pointer"
              >
                <ChevronLeft size={16} />
              </button>
              <button
                type="button"
                onClick={() => spinToSlot(focusedSlot + 1)}
                aria-label="Next drama"
                className="flex h-9 w-9 items-center justify-center rounded-full border border-white/[0.12] bg-white/[0.06] text-white/80 hover:bg-white/[0.14] hover:text-white active:scale-[0.95] transition-transform duration-150 cursor-pointer"
              >
                <ChevronRight size={16} />
              </button>
            </div>
          )}
        </div>

        {/* 3D Perspective Viewport */}
        {ringDramas.length === 0 ? (
          <div className="flex h-64 flex-col items-center justify-center text-center px-6">
            <p className="text-sm font-semibold text-white/75">
              No archive dramas match &ldquo;{searchQuery}&rdquo;.
            </p>
            <button
              type="button"
              onClick={() => setSearchQuery('')}
              className="mt-3 rounded-full bg-white/10 px-4 py-1.5 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
            >
              Reset Filter
            </button>
          </div>
        ) : (
          <div
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            onWheel={handleWheel}
            style={{ perspective: '1350px', perspectiveOrigin: '50% 48%' }}
            className="relative h-[300px] sm:h-[330px] w-full flex items-center justify-center overflow-hidden cursor-grab active:cursor-grabbing touch-pan-y select-none"
          >
            {/* Rotating 3D Cylinder */}
            <div
              ref={ringRef}
              style={{
                transformStyle: 'preserve-3d',
                transform: `translate3d(0, 0, -${ringRadius}px) rotateY(0deg)`,
              }}
              className="relative h-[240px] w-[158px]"
            >
              {ringDramas.map((drama, idx) => {
                const slotAngle = ringCount === 2 ? (idx === 0 ? 0 : 180) : idx * stepDeg
                const isSelected = drama.tmdbId === activeDrama?.tmdbId

                return (
                  <button
                    key={drama.dramaId}
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation()
                      if (dragStateRef.current.movedPx >= 8) return
                      spinToSlot(idx)
                    }}
                    style={{
                      transform:
                        ringCount <= 1
                          ? 'translate3d(0, 0, 0)'
                          : `rotateY(${slotAngle}deg) translateZ(${ringRadius}px)`,
                      backfaceVisibility: 'hidden',
                      WebkitBackfaceVisibility: 'hidden',
                    }}
                    className={`group absolute inset-0 rounded-[16px] overflow-hidden text-left outline-none transition-opacity duration-200 cursor-pointer ${
                      isSelected
                        ? 'ring-2 ring-pink-400 shadow-[0_18px_40px_rgba(244,114,182,0.3)] opacity-100'
                        : 'border border-white/15 opacity-85 hover:opacity-100'
                    }`}
                  >
                    <SafeImage
                      src={drama.posterUrl}
                      alt={drama.title}
                      size="w342"
                      fill
                      loading="eager"
                      sizes="160px"
                      className="object-cover"
                      fallbackText={drama.title.slice(0, 2)}
                    />
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/95 via-black/60 to-transparent" />
                    <div className="pointer-events-none absolute inset-x-2.5 bottom-2.5">
                      <p className="text-[11px] font-bold text-white leading-tight line-clamp-1">
                        {drama.title}
                      </p>
                      <p className="text-[9px] text-white/55 mt-0.5">
                        {drama.releaseYear || 'Drama'} •{' '}
                        {creditsMap[drama.tmdbId]?.length
                          ? `${creditsMap[drama.tmdbId].length} cast`
                          : 'Tap to load cast'}
                      </p>
                    </div>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Active Drama Spotlight Summary Bar & Slot Scrubber Dots */}
        {activeDrama && (
          <div className="relative z-20 mx-auto mt-2 flex max-w-2xl flex-col items-center gap-2.5 px-4 text-center">
            <div className="flex flex-wrap items-center justify-center gap-2.5">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] border border-white/[0.12] px-3.5 py-1 text-xs font-bold text-white">
                <Sparkles size={12} className="text-pink-400" />
                {activeDrama.title}
              </span>
              {activeDrama.nativeTitle && (
                <span className="text-xs text-white/45 font-medium">{activeDrama.nativeTitle}</span>
              )}
              {activeDrama.rating > 0 && (
                <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/15 border border-amber-400/25 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                  <Star size={10} className="fill-amber-300 text-amber-300" />
                  {activeDrama.rating.toFixed(1)}
                </span>
              )}
            </div>

            {ringCount > 1 && (
              <div className="flex items-center gap-1.5" aria-label="Ring position indicators">
                {ringDramas.map((d, idx) => {
                  const isFocused = idx === safeFocusedSlot
                  return (
                    <button
                      key={`dot-${d.dramaId}`}
                      type="button"
                      onClick={() => spinToSlot(idx)}
                      aria-label={`Spin to ${d.title}`}
                      className={`h-2 w-2 rounded-full transition-[transform,opacity,background-color] duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] cursor-pointer ${
                        isFocused
                          ? 'scale-125 bg-pink-400 opacity-100'
                          : 'scale-90 bg-white/30 opacity-75 hover:opacity-100'
                      }`}
                    />
                  )
                })}
              </div>
            )}
          </div>
        )}
      </section>

      {/* ── HOLOGRAPHIC LAYERED CHARACTER STAGE ── */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-full bg-pink-500/15 border border-pink-400/30 text-pink-300">
              <User size={15} />
            </div>
            <div>
              <h3 className="text-lg font-bold tracking-tight text-white">
                {activeDrama ? `${activeDrama.title} — Cast Stage` : 'Character Stage'}
              </h3>
              <p className="text-xs text-white/45 flex items-center gap-1.5">
                <MousePointerClick size={11} className="text-purple-300" />
                Move cursor across any card for 3D holographic glare • Click any card to flip 180°
              </p>
            </div>
          </div>

          {activeCast && activeCast.length > 0 && (
            <span className="rounded-full bg-white/[0.05] border border-white/[0.1] px-3 py-1 text-[11px] font-semibold text-white/65">
              {activeCast.length} Interactive Cards
            </span>
          )}
        </div>

        {!activeDrama ? (
          <div className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-12 text-center text-sm text-white/50">
            Select a drama on the 3D ring to summon its cast onto the holographic stage.
          </div>
        ) : activeCast === undefined || isFetchingCast ? (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((s) => (
              <div
                key={s}
                className="aspect-[3/4] rounded-[20px] border border-white/[0.08] bg-white/[0.04] flex flex-col items-center justify-center gap-2"
              >
                <Loader2 size={18} className="animate-spin text-pink-400" />
                <span className="text-[11px] text-white/45">Summoning Cast...</span>
              </div>
            ))}
          </div>
        ) : activeCast.length === 0 ? (
          <div className="rounded-3xl border border-white/[0.08] bg-white/[0.02] p-10 text-center">
            <p className="text-sm font-semibold text-white/75">
              No cast portraits are published on TMDB for &ldquo;{activeDrama.title}&rdquo; yet.
            </p>
            <p className="text-xs text-white/45 mt-1">
              Spin the 3D Drama Ring above to explore another drama in your archive.
            </p>
          </div>
        ) : (
          <div
            key={`cast-stage-${activeDrama.tmdbId}`}
            className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-4 sm:gap-5"
          >
            {activeCast.map((member, idx) => (
              <HolographicCharacterCard
                key={`${activeDrama.tmdbId}-${member.id}`}
                cast={member}
                drama={activeDrama}
                index={idx}
              />
            ))}
          </div>
        )}
      </section>
    </div>
  )
}
