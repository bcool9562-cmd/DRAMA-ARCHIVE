'use client'

import dynamic from 'next/dynamic'
import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import MascotDrawer from './MascotDrawer'
import type { GuwonAnimState, MascotArchiveContext, MascotMood } from './types'

const LazyGuwon3DCanvas = dynamic(() => import('./Guwon3DCanvas'), {
  ssr: false,
  loading: () => null,
})

const PREFS_STORAGE_KEY = 'scenova_mascot_prefs_v3'
const CANVAS_W = 180

const CHATTY_QUIPS = [
  'Fresh Weibo melon just dropped…',
  'Still queueing romance dramas?',
  'Iced Americano break.',
  'Any drama worthy of a demon?',
  'Casting rumors are swirling today.',
]

interface MascotDockProps {
  context: MascotArchiveContext
}

export default function MascotDock({ context }: MascotDockProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<'ask' | 'tea'>('ask')
  const [mood, setMood] = useState<MascotMood>('idle')
  const [isHovered, setIsHovered] = useState(false)
  const [isDragging, setIsDragging] = useState(false)
  const [isTabHidden, setIsTabHidden] = useState(false)
  const [prefersReducedMotion, setPrefersReducedMotion] = useState(false)

  const [roamEnabled, setRoamEnabled] = useState<boolean>(() => {
    if (typeof window === 'undefined') return true
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY)
      if (!raw) return true
      const parsed = JSON.parse(raw)
      return typeof parsed?.roamEnabled === 'boolean' ? parsed.roamEnabled : true
    } catch {
      return true
    }
  })

  const [isHidden, setIsHidden] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY)
      if (!raw) return false
      return Boolean(JSON.parse(raw)?.hidden)
    } catch {
      return false
    }
  })

  // Autonomous roaming animation state (never mutated in 60fps useFrame)
  const [roamAnim, setRoamAnim] = useState<GuwonAnimState>('Idle')
  const [autoBubble, setAutoBubble] = useState<string | null>(null)

  const walkerRef = useRef<HTMLDivElement>(null)
  const posXRef = useRef<number>(typeof window !== 'undefined' ? Math.max(40, window.innerWidth - 210) : 1180)
  const preOpenPosXRef = useRef<number | null>(null)
  const dirRef = useRef<-1 | 1>(-1)
  const targetYawRef = useRef<number>(0)
  const pointerNormRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 })

  const dragStateRef = useRef<{
    active: boolean
    moved: boolean
    startClientX: number
    startPosX: number
  }>({ active: false, moved: false, startClientX: 0, startPosX: 0 })

  // Restore saved X & silently warm Hot Tea cache
  useEffect(() => {
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY)
      const savedX = raw ? JSON.parse(raw)?.posX : null
      if (typeof savedX === 'number' && Number.isFinite(savedX)) {
        posXRef.current = Math.max(20, Math.min(window.innerWidth - CANVAS_W - 12, savedX))
      } else {
        posXRef.current = Math.max(40, window.innerWidth - CANVAS_W - 24)
      }
      if (walkerRef.current) {
        walkerRef.current.style.transform = `translate3d(${posXRef.current}px, 0, 0)`
      }
    } catch {
      // Ignore storage parse error
    }

    const warmTimer = window.setTimeout(() => {
      try {
        const cachedRaw = sessionStorage.getItem('scenova_mascot_hot_v2')
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw)
          if (parsed?.ts && Date.now() - parsed.ts < 10 * 60 * 1000) return
        }
        fetch('/api/mascot?feed=hot')
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (Array.isArray(data?.items)) {
              sessionStorage.setItem(
                'scenova_mascot_hot_v2',
                JSON.stringify({ items: data.items, ts: Date.now() })
              )
            }
          })
          .catch(() => {})
      } catch {
        // Ignore silent warm failures
      }
    }, 1800)

    return () => window.clearTimeout(warmTimer)
  }, [])

  const savePrefs = useCallback(
    (overrides?: { roam?: boolean; hidden?: boolean; posX?: number }) => {
      try {
        localStorage.setItem(
          PREFS_STORAGE_KEY,
          JSON.stringify({
            roamEnabled: overrides?.roam ?? roamEnabled,
            hidden: overrides?.hidden ?? isHidden,
            posX: Math.round(overrides?.posX ?? posXRef.current),
          })
        )
      } catch {
        // Ignore storage errors
      }
    },
    [roamEnabled, isHidden]
  )

  useEffect(() => {
    savePrefs()
  }, [savePrefs])

  // Track pointer normalized to Gu-won's center for subtle head look-tracking
  useEffect(() => {
    const onPointerMoveWindow = (e: MouseEvent) => {
      const charCenterX = posXRef.current + CANVAS_W / 2
      const charHeadY = window.innerHeight - 175
      pointerNormRef.current = {
        x: Math.max(-1, Math.min(1, (e.clientX - charCenterX) / 420)),
        y: Math.max(-1, Math.min(1, (e.clientY - charHeadY) / 320)),
      }
    }
    window.addEventListener('mousemove', onPointerMoveWindow, { passive: true })
    return () => window.removeEventListener('mousemove', onPointerMoveWindow)
  }, [])

  // Tab visibility, reduced-motion, and viewport resize clamping
  useEffect(() => {
    const syncVisibility = () => setIsTabHidden(document.visibilityState === 'hidden')
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)

    const rm = window.matchMedia('(prefers-reduced-motion: reduce)')
    const syncRm = () => setPrefersReducedMotion(rm.matches)
    syncRm()
    rm.addEventListener('change', syncRm)

    const onResize = () => {
      const maxX = Math.max(40, window.innerWidth - CANVAS_W - 16)
      const clamped = Math.max(16, Math.min(maxX, posXRef.current))
      posXRef.current = clamped
      if (walkerRef.current) {
        walkerRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`
      }
    }
    window.addEventListener('resize', onResize)

    return () => {
      document.removeEventListener('visibilitychange', syncVisibility)
      rm.removeEventListener('change', syncRm)
      window.removeEventListener('resize', onResize)
    }
  }, [])

  // Smoothly park beside the open drawer when drawer toggles open, keeping one WebGL Canvas alive
  useEffect(() => {
    if (!walkerRef.current) return
    if (isOpen) {
      if (preOpenPosXRef.current === null) {
        preOpenPosXRef.current = posXRef.current
      }
      // Position Gu-won cleanly beside the 388px drawer (`right-6` -> starts at innerWidth - 412)
      const besideDrawerX = Math.max(16, window.innerWidth - 424 - CANVAS_W)
      posXRef.current = besideDrawerX
      walkerRef.current.style.transition = 'transform 360ms cubic-bezier(0.22, 1, 0.36, 1)'
      walkerRef.current.style.transform = `translate3d(${besideDrawerX}px, 0, 0)`
      targetYawRef.current = 0
    } else {
      walkerRef.current.style.transition = ''
      if (preOpenPosXRef.current !== null) {
        const clamped = Math.max(20, Math.min(window.innerWidth - CANVAS_W - 16, preOpenPosXRef.current))
        posXRef.current = clamped
        walkerRef.current.style.transform = `translate3d(${clamped}px, 0, 0)`
        preOpenPosXRef.current = null
      }
    }
  }, [isOpen])

  // Hover or parked state turns smoothly toward user
  useEffect(() => {
    if (isOpen || isHovered || !roamEnabled || isDragging) {
      targetYawRef.current = 0
    }
  }, [isOpen, isHovered, roamEnabled, isDragging])

  // Autonomous GPU-transform Roaming Loop (switches every 7–14s cleanly)
  useEffect(() => {
    if (
      !roamEnabled ||
      isOpen ||
      isHidden ||
      isHovered ||
      isDragging ||
      isTabHidden ||
      prefersReducedMotion
    ) {
      return
    }

    let rafId = 0
    let lastTs = performance.now()
    let mode: 'walk' | 'pause' = 'walk'
    let modeEndsAt = lastTs + 7200 + Math.random() * 5800
    let bubbleTimer: number | undefined

    setRoamAnim('Walk')
    targetYawRef.current = dirRef.current === 1 ? Math.PI / 2.4 : -Math.PI / 2.4

    const enterPause = () => {
      mode = 'pause'
      modeEndsAt = performance.now() + 4200 + Math.random() * 2800
      targetYawRef.current = 0

      const showBubble = Math.random() < 0.6
      setRoamAnim(showBubble ? 'Idle Talking' : 'Idle')

      if (showBubble) {
        const pool = context.currentDrama?.title
          ? [`Tea on ${context.currentDrama.title}?`, ...CHATTY_QUIPS]
          : CHATTY_QUIPS
        setAutoBubble(pool[Math.floor(Math.random() * pool.length)])
        if (bubbleTimer) window.clearTimeout(bubbleTimer)
        bubbleTimer = window.setTimeout(() => {
          setAutoBubble(null)
          setRoamAnim('Idle')
        }, 4200)
      }
    }

    const enterWalk = () => {
      mode = 'walk'
      modeEndsAt = performance.now() + 7000 + Math.random() * 6800
      if (Math.random() < 0.35) {
        dirRef.current = dirRef.current === 1 ? -1 : 1
      }
      setAutoBubble(null)
      setRoamAnim('Walk')
      targetYawRef.current = dirRef.current === 1 ? Math.PI / 2.4 : -Math.PI / 2.4
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
      lastTs = now

      if (now >= modeEndsAt) {
        if (mode === 'walk') enterPause()
        else enterWalk()
      }

      if (mode === 'walk') {
        const minX = 18
        const maxX = Math.max(180, window.innerWidth - CANVAS_W - 18)
        let nextX = posXRef.current + dirRef.current * 44 * dt

        if (nextX <= minX) {
          nextX = minX
          dirRef.current = 1
          targetYawRef.current = Math.PI / 2.4
        } else if (nextX >= maxX) {
          nextX = maxX
          dirRef.current = -1
          targetYawRef.current = -Math.PI / 2.4
        }

        posXRef.current = nextX
        if (walkerRef.current) {
          walkerRef.current.style.transform = `translate3d(${nextX.toFixed(1)}px, 0, 0)`
        }
      }

      rafId = window.requestAnimationFrame(tick)
    }

    rafId = window.requestAnimationFrame(tick)
    return () => {
      window.cancelAnimationFrame(rafId)
      if (bubbleTimer) window.clearTimeout(bubbleTimer)
    }
  }, [
    roamEnabled,
    isOpen,
    isHidden,
    isHovered,
    isDragging,
    isTabHidden,
    prefersReducedMotion,
    context.currentDrama?.title,
  ])

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragStateRef.current = {
      active: true,
      moved: false,
      startClientX: e.clientX,
      startPosX: posXRef.current,
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active || isOpen) return
    const dx = e.clientX - dragStateRef.current.startClientX
    if (!dragStateRef.current.moved && Math.abs(dx) > 6) {
      dragStateRef.current.moved = true
      setIsDragging(true)
      setAutoBubble(null)
    }
    if (dragStateRef.current.moved) {
      const clamped = Math.max(12, Math.min(window.innerWidth - CANVAS_W - 12, dragStateRef.current.startPosX + dx))
      if (Math.abs(clamped - posXRef.current) > 0.5) {
        dirRef.current = dx < 0 ? -1 : 1
      }
      posXRef.current = clamped
      if (walkerRef.current) {
        walkerRef.current.style.transform = `translate3d(${clamped.toFixed(1)}px, 0, 0)`
      }
    }
  }

  const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return
    try {
      e.currentTarget.releasePointerCapture(e.pointerId)
    } catch {
      // Ignore if capture already released
    }
    const wasDragged = dragStateRef.current.moved
    dragStateRef.current.active = false
    dragStateRef.current.moved = false
    setIsDragging(false)

    if (wasDragged) {
      savePrefs({ posX: posXRef.current })
    } else {
      setAutoBubble(null)
      setIsOpen((prev) => !prev)
    }
  }

  const activeAnimState: GuwonAnimState = isOpen
    ? mood === 'tea'
      ? 'Idle Talking'
      : 'Idle'
    : isDragging
      ? 'Idle'
      : isHovered
        ? 'Idle Talking'
        : roamEnabled && !prefersReducedMotion
          ? roamAnim
          : 'Idle'

  const hoverBubbleText = context.currentDrama?.title
    ? `Tea on ${context.currentDrama.title}?`
    : 'Got fresh K-drama tea?'

  const speechText = isOpen ? null : isHovered && !isDragging ? hoverBubbleText : autoBubble
  const dockZ = isOpen ? 'z-[160]' : context.currentDrama ? 'z-[150]' : 'z-[45]'

  return (
    <>
      <style>{`
        @keyframes mascotDrawerEnter {
          0% { opacity: 0; transform: translate3d(0, 12px, 0) scale(0.96); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        @keyframes mascotBubbleEnter {
          0% { opacity: 0; transform: translate3d(0, 6px, 0) scale(0.95); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        .mascot-drawer-enter {
          animation: mascotDrawerEnter 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
          will-change: transform, opacity;
        }
        .mascot-bubble-enter {
          animation: mascotBubbleEnter 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
          will-change: transform, opacity;
        }
        .mascot-scroll {
          scrollbar-width: thin;
          scrollbar-color: rgba(255, 255, 255, 0.14) transparent;
        }
        .mascot-scroll::-webkit-scrollbar {
          width: 5px;
        }
        .mascot-scroll::-webkit-scrollbar-track {
          background: transparent;
        }
        .mascot-scroll::-webkit-scrollbar-thumb {
          background: rgba(255, 255, 255, 0.14);
          border-radius: 9999px;
        }
        .mascot-scroll::-webkit-scrollbar-thumb:hover {
          background: rgba(255, 255, 255, 0.25);
        }
        @media (prefers-reduced-motion: reduce) {
          .mascot-drawer-enter,
          .mascot-bubble-enter {
            animation-duration: 1ms !important;
          }
        }
      `}</style>

      {/* Hidden State: Compact Restore Pill */}
      {isHidden && (
        <div className={`hidden lg:flex fixed bottom-6 right-6 ${dockZ}`}>
          <button
            type="button"
            onClick={() => {
              setIsHidden(false)
              setIsOpen(true)
              savePrefs({ hidden: false })
            }}
            aria-label="Show Jeong Gu-won 3D companion"
            className="group flex items-center gap-2 rounded-full bg-[#0f0f14]/94 backdrop-blur-xl border border-white/[0.12] pl-1.5 pr-3.5 py-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.7)] hover:border-rose-400/35 active:scale-[0.97] transition cursor-pointer"
          >
            <div className="w-6 h-6 rounded-full overflow-hidden ring-1 ring-rose-400/30 shrink-0">
              <img
                src="/mascot/guwon-avatar.webp"
                alt=""
                className="w-full h-full object-cover select-none"
                draggable={false}
              />
            </div>
            <span className="text-[12px] font-medium text-white/85 group-hover:text-white tracking-tight">
              Gu-won
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-r from-rose-400 to-amber-300 shrink-0" />
          </button>
        </div>
      )}

      {/* Persistent Single Real-3D WebGL Character Stage (never remounted while visible) */}
      {!isHidden && (
        <div
          ref={walkerRef}
          style={{ transform: `translate3d(${posXRef.current}px, 0, 0)` }}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`hidden lg:flex fixed bottom-2 left-0 ${dockZ} flex-col items-center select-none touch-none group will-change-transform ${
            isOpen ? 'cursor-pointer' : 'cursor-grab active:cursor-grabbing'
          }`}
        >
          {/* Cheeky Dismissible Speech Bubble / Hover Whisper */}
          {speechText && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className="mascot-bubble-enter -mb-2 z-20 max-w-[225px] rounded-2xl bg-[#111116]/95 backdrop-blur-xl border border-rose-400/25 px-3 py-1.5 shadow-[0_12px_30px_rgba(0,0,0,0.75)] flex items-center gap-1.5"
            >
              <button
                type="button"
                onClick={() => {
                  setAutoBubble(null)
                  setIsOpen(true)
                }}
                className="text-[11.5px] font-medium text-white/92 hover:text-white text-left leading-snug whitespace-nowrap cursor-pointer"
              >
                {speechText}
              </button>
              {autoBubble && !isHovered && (
                <button
                  type="button"
                  onClick={() => setAutoBubble(null)}
                  aria-label="Dismiss bubble"
                  className="text-white/40 hover:text-white p-0.5 shrink-0 cursor-pointer"
                >
                  <X className="w-2.5 h-2.5" />
                </button>
              )}
            </div>
          )}

          {/* Subtle Hover Hide Control */}
          {!isOpen && (
            <button
              type="button"
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => {
                e.stopPropagation()
                setIsHidden(true)
                savePrefs({ hidden: true })
              }}
              aria-label="Hide Gu-won companion"
              title="Hide Gu-won"
              className="absolute top-9 right-3 z-20 w-5 h-5 rounded-full bg-[#18181f]/90 border border-white/[0.15] text-white/60 hover:text-white hover:bg-[#24242c] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity active:scale-[0.92] cursor-pointer shadow-md"
            >
              <X className="w-3 h-3" />
            </button>
          )}

          {/* Interactive Click Wrapper Around 180x240 Three.js Canvas */}
          <div
            role="button"
            tabIndex={0}
            aria-label="Toggle Jeong Gu-won companion drawer"
            aria-expanded={isOpen}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                setIsOpen((v) => !v)
              }
            }}
            className="focus:outline-none rounded-2xl"
          >
            <LazyGuwon3DCanvas
              animState={activeAnimState}
              targetYawRef={targetYawRef}
              pointerNormRef={pointerNormRef}
              paused={isTabHidden}
              className="w-[180px] h-[240px]"
            />
          </div>
        </div>
      )}

      {/* Clean Ask / Hot Tea Drawer (zero clipped sprite on top) */}
      {!isHidden && isOpen && (
        <div className={`hidden lg:flex fixed bottom-6 right-6 ${dockZ} pointer-events-none`}>
          <MascotDrawer
            context={context}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onMoodChange={setMood}
            currentMood={mood}
            roamEnabled={roamEnabled}
            onToggleRoam={() => {
              const next = !roamEnabled
              setRoamEnabled(next)
              savePrefs({ roam: next })
            }}
            onClose={() => setIsOpen(false)}
            onHideMascot={() => {
              setIsOpen(false)
              setIsHidden(true)
              savePrefs({ hidden: true })
            }}
          />
        </div>
      )}
    </>
  )
}
