'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { X } from 'lucide-react'
import MascotDrawer from './MascotDrawer'
import MascotSprite, { preloadMascotSprites } from './MascotSprite'
import type { MascotArchiveContext, MascotMood, MascotPose } from './types'

const PREFS_STORAGE_KEY = 'scenova_mascot_prefs_v2'

const CHATTY_QUIPS = [
  'Fresh Weibo melon just dropped…',
  'Still queueing romance dramas?',
  'Iced Americano break.',
  'Any drama Worthy of a demon?',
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

  // Autonomous roaming state
  const [roamPose, setRoamPose] = useState<MascotPose>('idle')
  const [facingLeft, setFacingLeft] = useState(false)
  const [walkBob, setWalkBob] = useState(false)
  const [autoBubble, setAutoBubble] = useState<string | null>(null)

  const walkerRef = useRef<HTMLDivElement>(null)
  const posXRef = useRef<number>(typeof window !== 'undefined' ? Math.max(48, window.innerWidth - 156) : 1180)
  const dirRef = useRef<-1 | 1>(-1)
  const dragStateRef = useRef<{
    active: boolean
    moved: boolean
    startClientX: number
    startPosX: number
  }>({ active: false, moved: false, startClientX: 0, startPosX: 0 })

  // Preload all 7 sprites & quietly warm Hot Tea feed on desktop mount only
  useEffect(() => {
    preloadMascotSprites()
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY)
      const savedX = raw ? JSON.parse(raw)?.posX : null
      if (typeof savedX === 'number' && Number.isFinite(savedX)) {
        posXRef.current = Math.max(32, Math.min(window.innerWidth - 120, savedX))
      } else {
        posXRef.current = Math.max(48, window.innerWidth - 156)
      }
      if (walkerRef.current) {
        walkerRef.current.style.transform = `translate3d(${posXRef.current}px, 0, 0)`
      }
    } catch {
      // Ignore parse errors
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

  // Persist user preferences in localStorage only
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

  // Track tab visibility & reduced motion preference
  useEffect(() => {
    const syncVisibility = () => setIsTabHidden(document.visibilityState === 'hidden')
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)

    const rm = window.matchMedia('(prefers-reduced-motion: reduce)')
    const syncRm = () => setPrefersReducedMotion(rm.matches)
    syncRm()
    rm.addEventListener('change', syncRm)

    const onResize = () => {
      const clamped = Math.max(32, Math.min(window.innerWidth - 120, posXRef.current))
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

  // Autonomous GPU-transform Roaming Loop (pauses cleanly when hovered/dragging/open/hidden/parked)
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
    let modeEndsAt = lastTs + 6800 + Math.random() * 4200
    let lastStrideToggle = lastTs
    let strideFrame = 0
    let bubbleTimer: number | undefined

    setRoamPose('walk1')
    setFacingLeft(dirRef.current === -1)

    const pickPausePose = () => {
      const r = Math.random()
      const pose: MascotPose = r < 0.4 ? 'idle' : r < 0.72 ? 'sit' : 'thinking'
      setRoamPose(pose)
      setWalkBob(false)

      // Occasionally pop up a cheeky dismissible speech bubble
      if (Math.random() < 0.55) {
        const pool = context.currentDrama?.title
          ? [`Tea on ${context.currentDrama.title}?`, ...CHATTY_QUIPS]
          : CHATTY_QUIPS
        setAutoBubble(pool[Math.floor(Math.random() * pool.length)])
        if (bubbleTimer) window.clearTimeout(bubbleTimer)
        bubbleTimer = window.setTimeout(() => setAutoBubble(null), 4200)
      }
    }

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTs) / 1000))
      lastTs = now

      if (now >= modeEndsAt) {
        if (mode === 'walk') {
          mode = 'pause'
          modeEndsAt = now + 3500 + Math.random() * 2800
          pickPausePose()
        } else {
          mode = 'walk'
          modeEndsAt = now + 6200 + Math.random() * 5200
          if (Math.random() < 0.35) {
            dirRef.current = dirRef.current === 1 ? -1 : 1
            setFacingLeft(dirRef.current === -1)
          }
          setAutoBubble(null)
          strideFrame = 0
          setRoamPose('walk1')
        }
      }

      if (mode === 'walk') {
        const minX = 36
        const maxX = Math.max(180, window.innerWidth - 122)
        let nextX = posXRef.current + dirRef.current * 44 * dt

        if (nextX <= minX) {
          nextX = minX
          dirRef.current = 1
          setFacingLeft(false)
        } else if (nextX >= maxX) {
          nextX = maxX
          dirRef.current = -1
          setFacingLeft(true)
        }

        posXRef.current = nextX
        if (walkerRef.current) {
          walkerRef.current.style.transform = `translate3d(${nextX.toFixed(1)}px, 0, 0)`
        }

        if (now - lastStrideToggle >= 330) {
          lastStrideToggle = now
          strideFrame = (strideFrame + 1) % 2
          setRoamPose(strideFrame === 0 ? 'walk1' : 'walk2')
          setWalkBob(strideFrame === 1)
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
    if (e.button !== 0 || isOpen) return
    e.currentTarget.setPointerCapture(e.pointerId)
    dragStateRef.current = {
      active: true,
      moved: false,
      startClientX: e.clientX,
      startPosX: posXRef.current,
    }
  }

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStateRef.current.active) return
    const dx = e.clientX - dragStateRef.current.startClientX
    if (!dragStateRef.current.moved && Math.abs(dx) > 6) {
      dragStateRef.current.moved = true
      setIsDragging(true)
      setAutoBubble(null)
    }
    if (dragStateRef.current.moved) {
      const clamped = Math.max(24, Math.min(window.innerWidth - 110, dragStateRef.current.startPosX + dx))
      if (Math.abs(clamped - posXRef.current) > 0.5) {
        setFacingLeft(dx < 0)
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
      // Ignore if capture was released
    }
    const wasDragged = dragStateRef.current.moved
    dragStateRef.current.active = false
    dragStateRef.current.moved = false
    setIsDragging(false)

    if (wasDragged) {
      savePrefs({ posX: posXRef.current })
    } else {
      setAutoBubble(null)
      setIsOpen(true)
    }
  }

  const displayedRoamPose: MascotPose = isDragging
    ? 'idle'
    : isHovered
      ? 'tea'
      : roamEnabled
        ? roamPose
        : 'idle'

  const hoverBubbleText = context.currentDrama?.title
    ? `Tea on ${context.currentDrama.title}?`
    : 'Got fresh K-drama tea?'

  const speechText = isHovered && !isDragging ? hoverBubbleText : autoBubble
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

      {/* Hidden State: Sleek Bottom-Right Restore Pill */}
      {isHidden && (
        <div className={`hidden lg:flex fixed bottom-6 right-6 ${dockZ}`}>
          <button
            type="button"
            onClick={() => {
              setIsHidden(false)
              setIsOpen(true)
              savePrefs({ hidden: false })
            }}
            aria-label="Show Jeong Gu-won drama companion"
            className="group flex items-center gap-2 rounded-full bg-[#0f0f14]/94 backdrop-blur-xl border border-white/[0.12] pl-1.5 pr-3.5 py-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.7)] hover:border-rose-400/35 active:scale-[0.97] transition cursor-pointer"
          >
            <div className="w-6 h-6 rounded-full overflow-hidden ring-1 ring-rose-400/30 shrink-0">
              <MascotSprite pose="avatar" className="w-full h-full object-cover" />
            </div>
            <span className="text-[12px] font-medium text-white/85 group-hover:text-white tracking-tight">
              Gu-won
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-r from-rose-400 to-amber-300 shrink-0" />
          </button>
        </div>
      )}

      {/* Roaming / Parked Full-Body 3D Mascot along Bottom Edge (when drawer is closed) */}
      {!isHidden && !isOpen && (
        <div
          ref={walkerRef}
          style={{ transform: `translate3d(${posXRef.current}px, 0, 0)` }}
          onMouseEnter={() => setIsHovered(true)}
          onMouseLeave={() => setIsHovered(false)}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className={`hidden lg:flex fixed bottom-3 left-0 ${dockZ} flex-col items-center select-none touch-none group cursor-grab active:cursor-grabbing will-change-transform`}
        >
          {/* Floating Speech Bubble */}
          {speechText && (
            <div
              onPointerDown={(e) => e.stopPropagation()}
              className={`mascot-bubble-enter mb-2 max-w-[215px] rounded-2xl bg-[#111116]/95 backdrop-blur-xl border border-rose-400/25 px-3 py-1.5 shadow-[0_12px_30px_rgba(0,0,0,0.75)] flex items-center gap-1.5 ${
                facingLeft ? 'self-end' : 'self-center'
              }`}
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

          {/* Accessible Full-Body Mascot Button + Hover Hide + Ground Shadow */}
          <div className="relative flex flex-col items-center">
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
              className="absolute -top-1 -right-2 z-20 w-5 h-5 rounded-full bg-[#18181f] border border-white/[0.15] text-white/60 hover:text-white hover:bg-[#24242c] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity active:scale-[0.92] cursor-pointer shadow-md"
            >
              <X className="w-3 h-3" />
            </button>

            <button
              type="button"
              aria-label="Open Gu-won companion"
              aria-expanded={false}
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  setIsOpen(true)
                }
              }}
              className="relative flex flex-col items-center focus:outline-none cursor-grab active:cursor-grabbing"
            >
              <div
                style={{
                  transform: walkBob ? 'translate3d(0, -2.5px, 0)' : 'translate3d(0, 0, 0)',
                }}
                className="transition-transform duration-150 ease-out"
              >
                <MascotSprite
                  pose={displayedRoamPose}
                  flipX={facingLeft && displayedRoamPose !== 'tea'}
                  className="h-[128px] w-auto drop-shadow-[0_10px_24px_rgba(0,0,0,0.85)] drop-shadow-[0_0_16px_rgba(225,29,72,0.16)]"
                />
              </div>

              {/* Grounded Elliptical Floor Shadow */}
              <div
                aria-hidden="true"
                className="w-14 h-2.5 -mt-1.5 rounded-full bg-black/65 blur-sm pointer-events-none"
              />
            </button>
          </div>
        </div>
      )}

      {/* Open Drawer with Seated 3D Gu-won Perched on Top-Right Edge */}
      {!isHidden && isOpen && (
        <div className={`hidden lg:flex fixed bottom-6 right-6 ${dockZ} flex-col items-end pointer-events-none`}>
          <div className="relative pointer-events-auto">
            {/* Perched Sitting 3D Gu-won overlapping the drawer top-right corner */}
            <button
              type="button"
              onClick={() => setIsOpen(false)}
              title="Click to return Gu-won to deck"
              aria-label="Open Gu-won companion"
              aria-expanded={true}
              className="absolute -top-[96px] right-4 z-30 cursor-pointer focus:outline-none group transition-transform duration-150 hover:-translate-y-0.5 active:scale-[0.97]"
            >
              <MascotSprite
                pose="sit"
                className="h-[116px] w-auto drop-shadow-[0_10px_20px_rgba(0,0,0,0.85)]"
              />
            </button>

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
        </div>
      )}
    </>
  )
}
