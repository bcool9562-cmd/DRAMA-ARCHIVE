'use client'

import { useCallback, useEffect, useState } from 'react'
import { X } from 'lucide-react'
import MascotDrawer from './MascotDrawer'
import MascotSprite, { preloadMascotSprites } from './MascotSprite'
import type { MascotArchiveContext, MascotMood } from './types'

const PREFS_STORAGE_KEY = 'scenova_mascot_prefs_v1'

interface MascotDockProps {
  context: MascotArchiveContext
}

export default function MascotDock({ context }: MascotDockProps) {
  const [isOpen, setIsOpen] = useState(false)
  const [activeTab, setActiveTab] = useState<'ask' | 'tea'>('ask')
  const [mood, setMood] = useState<MascotMood>('idle')
  const [isHovered, setIsHovered] = useState(false)
  const [isTabHidden, setIsTabHidden] = useState(false)
  const [isMinimized, setIsMinimized] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    try {
      const raw = localStorage.getItem(PREFS_STORAGE_KEY)
      if (!raw) return false
      return Boolean(JSON.parse(raw)?.minimized)
    } catch {
      return false
    }
  })

  // Preload all 4 sprites & quietly warm Hot Tea feed on desktop mount only
  useEffect(() => {
    preloadMascotSprites()
    const timer = window.setTimeout(() => {
      try {
        const cachedRaw = sessionStorage.getItem('scenova_mascot_hot_v1')
        if (cachedRaw) {
          const parsed = JSON.parse(cachedRaw)
          if (parsed?.ts && Date.now() - parsed.ts < 10 * 60 * 1000) return
        }
        fetch('/api/mascot?feed=hot')
          .then((r) => (r.ok ? r.json() : null))
          .then((data) => {
            if (Array.isArray(data?.items)) {
              sessionStorage.setItem(
                'scenova_mascot_hot_v1',
                JSON.stringify({ items: data.items, updatedAt: data.updatedAt || null, ts: Date.now() })
              )
            }
          })
          .catch(() => {})
      } catch {
        // Ignore silent warm failures
      }
    }, 1800)
    return () => window.clearTimeout(timer)
  }, [])

  // Pause idle CSS animation when browser tab is backgrounded
  useEffect(() => {
    const syncVisibility = () => {
      setIsTabHidden(document.visibilityState === 'hidden')
    }
    syncVisibility()
    document.addEventListener('visibilitychange', syncVisibility)
    return () => document.removeEventListener('visibilitychange', syncVisibility)
  }, [])

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify({ minimized: isMinimized }))
    } catch {
      // Ignore storage errors
    }
  }, [isMinimized])

  const handleMinimizeToEdge = useCallback(() => {
    setIsOpen(false)
    setIsHovered(false)
    setIsMinimized(true)
  }, [])

  const handleRestoreFromEdge = useCallback(() => {
    setIsMinimized(false)
    setIsOpen(true)
  }, [])

  const whisperText = context.currentDrama?.title
    ? `Tea on ${context.currentDrama.title}?`
    : 'Got fresh K-drama tea?'

  const floatingMood: MascotMood = isOpen ? mood : isHovered ? 'tea' : 'idle'

  return (
    <>
      <style>{`
        @keyframes mascotIdleFloat {
          0%, 100% { transform: translate3d(0, 0, 0); }
          50% { transform: translate3d(0, -6px, 0); }
        }
        @keyframes mascotDrawerEnter {
          0% { opacity: 0; transform: translate3d(0, 12px, 0) scale(0.96); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        @keyframes mascotWhisperEnter {
          0% { opacity: 0; transform: translate3d(8px, 0, 0) scale(0.96); }
          100% { opacity: 1; transform: translate3d(0, 0, 0) scale(1); }
        }
        .mascot-idle-float {
          animation: mascotIdleFloat 4s ease-in-out infinite;
          will-change: transform;
        }
        .mascot-idle-float[data-paused="true"] {
          animation-play-state: paused;
        }
        .mascot-drawer-enter {
          animation: mascotDrawerEnter 220ms cubic-bezier(0.22, 1, 0.36, 1) both;
          will-change: transform, opacity;
        }
        .mascot-whisper-enter {
          animation: mascotWhisperEnter 180ms cubic-bezier(0.22, 1, 0.36, 1) both;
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
          .mascot-idle-float {
            animation: none !important;
          }
          .mascot-drawer-enter,
          .mascot-whisper-enter {
            animation-duration: 1ms !important;
          }
        }
      `}</style>

      <div className="hidden lg:flex fixed bottom-6 right-6 z-40 flex-col items-end gap-3 pointer-events-none">
        {isOpen && !isMinimized && (
          <MascotDrawer
            context={context}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onMoodChange={setMood}
            currentMood={mood}
            onClose={() => setIsOpen(false)}
            onMinimizeToEdge={handleMinimizeToEdge}
          />
        )}

        {isMinimized ? (
          <button
            type="button"
            onClick={handleRestoreFromEdge}
            aria-label="Open Gu-won drama companion"
            className="pointer-events-auto group flex items-center gap-2 rounded-full bg-[#111115]/92 backdrop-blur-xl border border-white/[0.1] pl-1.5 pr-3.5 py-1.5 shadow-[0_14px_34px_rgba(0,0,0,0.65)] hover:bg-[#1a1a20] hover:border-white/[0.18] active:scale-[0.97] transition cursor-pointer"
          >
            <div className="w-6 h-6 rounded-full bg-white/[0.06] overflow-hidden flex items-center justify-center shrink-0">
              <MascotSprite mood="idle" className="w-6 h-6" />
            </div>
            <span className="text-[12px] font-medium text-white/85 group-hover:text-white tracking-tight">
              Gu-won
            </span>
            <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
          </button>
        ) : (
          <div
            className="pointer-events-auto relative flex items-center group"
            onMouseEnter={() => setIsHovered(true)}
            onMouseLeave={() => setIsHovered(false)}
          >
            {/* Hover Whisper Tooltip */}
            {!isOpen && isHovered && (
              <div className="mascot-whisper-enter mr-2.5 max-w-[230px] rounded-2xl rounded-br-md bg-[#111115]/95 backdrop-blur-xl border border-white/[0.1] px-3.5 py-2 shadow-[0_12px_32px_rgba(0,0,0,0.7)] pointer-events-none">
                <p className="text-[12px] font-medium text-white/92 truncate">{whisperText}</p>
              </div>
            )}

            {/* Minimize Control on Hover */}
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation()
                handleMinimizeToEdge()
              }}
              aria-label="Minimize Gu-won to edge tab"
              title="Minimize Gu-won (or double-click)"
              className="absolute -top-1 -right-1 z-20 w-5 h-5 rounded-full bg-[#18181c] border border-white/[0.14] text-white/60 hover:text-white hover:bg-[#24242a] flex items-center justify-center opacity-0 group-hover:opacity-100 transition-opacity active:scale-[0.92] cursor-pointer shadow-md"
            >
              <X className="w-3 h-3" />
            </button>

            {/* Floating Mascot Button */}
            <button
              type="button"
              onClick={() => setIsOpen((v) => !v)}
              onDoubleClick={handleMinimizeToEdge}
              aria-label={isOpen ? 'Close Gu-won companion' : 'Open Gu-won companion'}
              aria-expanded={isOpen}
              className="mascot-idle-float relative w-[78px] h-[78px] flex items-center justify-center rounded-full cursor-pointer focus:outline-none active:scale-[0.95] transition-transform duration-150 ease-out"
              data-paused={isTabHidden || isOpen ? 'true' : 'false'}
            >
              <MascotSprite
                mood={floatingMood}
                className="w-[78px] h-[78px] drop-shadow-[0_12px_22px_rgba(0,0,0,0.85)] transition-transform duration-200 ease-out group-hover:scale-[1.04]"
              />
            </button>
          </div>
        )}
      </div>
    </>
  )
}
