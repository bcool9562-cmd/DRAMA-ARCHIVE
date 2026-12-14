'use client'

import { useState, useLayoutEffect, useEffect } from 'react'
import Link from 'next/link'
import { ArrowLeft, Gamepad2, Sparkles, Loader2, CheckCircle2, Lock } from 'lucide-react'
import AuthScreen from '@/components/auth/AuthScreen'
import ScenovaLogo from '@/components/brand/ScenovaLogo'
import { useArchiveCredits } from './useArchiveCredits'
import { usePlayScores } from './usePlayScores'
import Stage3DMode from './Stage3DMode'
import ArcadeMode from './ArcadeMode'
import type { PlayMainMode } from './types'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export default function ScenovaPlayRoot() {
  const [isLockChecked, setIsLockChecked] = useState(false)
  const [isLocked, setIsLocked] = useState(true)
  const [mode, setMode] = useState<PlayMainMode>('stage')

  // Strictly READ-ONLY archive & lock check matching AppShell
  useIsomorphicLayoutEffect(() => {
    try {
      const pin = localStorage.getItem('scenova_pin')
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768
      const isSessionUnlocked =
        typeof window !== 'undefined' &&
        sessionStorage.getItem('scenova_unlocked_session') === 'true'

      if (pin) {
        if (isDesktop && isSessionUnlocked) {
          setIsLocked(false)
        } else {
          setIsLocked(true)
        }
      } else {
        setIsLocked(false)
      }
    } catch {
      setIsLocked(false)
    }
    setIsLockChecked(true)
  }, [])

  const {
    dramas,
    archiveLoading,
    creditsMap,
    loadingDramaIds,
    prioritizeDrama,
    getCharacterPool,
    indexedDramasCount,
    totalCharactersCount,
  } = useArchiveCredits()

  const {
    scores,
    recordMatchResult,
    recordMemoryWin,
    recordSpotlightResult,
    resetScores,
  } = usePlayScores()

  function handleLockNow() {
    setIsLocked(true)
    try {
      sessionStorage.removeItem('scenova_unlocked_session')
      localStorage.setItem('drama_archive_unlocked', 'false')
    } catch { /* ignore */ }
  }

  if (!isLockChecked) {
    return <div className="fixed inset-0 bg-[#050507] z-[9999]" />
  }

  if (isLocked) {
    return (
      <AuthScreen
        onAuthenticated={() => {
          try {
            sessionStorage.setItem('scenova_unlocked_session', 'true')
            localStorage.setItem('drama_archive_unlocked', 'true')
          } catch { /* ignore */ }
          setIsLocked(false)
        }}
      />
    )
  }

  const allIndexed = dramas.length > 0 && indexedDramasCount >= dramas.length

  return (
    <div className="relative min-h-screen bg-[#050507] text-white overflow-x-hidden selection:bg-pink-500/30">
      {/* Ambient Stage Radial Glows */}
      <div className="pointer-events-none fixed -top-32 left-1/2 -translate-x-1/2 h-[480px] w-[960px] bg-[radial-gradient(ellipse_at_top,rgba(236,72,153,0.18),rgba(139,92,246,0.10)_45%,transparent_75%)] z-0" />

      {/* ── TOP HEADER BAR ── */}
      <header className="sticky top-0 z-40 h-16 w-full border-b border-white/[0.08] bg-[#050507]/85 backdrop-blur-xl">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-3">
          {/* Left: Back + Brand */}
          <div className="flex items-center gap-3">
            <Link
              href="/"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-3.5 text-xs font-semibold text-white/85 hover:bg-white/[0.14] hover:text-white active:scale-[0.97] transition-transform duration-150"
            >
              <ArrowLeft size={14} />
              <span>Archive</span>
            </Link>

            <div className="flex items-center gap-2 select-none">
              <ScenovaLogo className="w-7 h-7 flex-shrink-0" />
              <span className="font-[family-name:var(--font-unbounded)] text-[17px] sm:text-[19px] font-black tracking-tight text-white">
                SCEN<span className="text-[#F472B6]">OVA</span>
              </span>
              <span className="rounded-full bg-gradient-to-r from-rose-500/25 to-purple-500/25 border border-pink-400/35 px-2.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-pink-200">
                Play
              </span>
            </div>
          </div>

          {/* Center: Mode Switcher Pill */}
          <div className="hidden sm:inline-flex items-center rounded-full border border-white/[0.12] bg-[#0d0d15] p-1">
            <button
              type="button"
              onClick={() => setMode('stage')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                mode === 'stage'
                  ? 'bg-gradient-to-r from-rose-600 to-purple-600 text-white shadow-sm'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              <Sparkles size={13} />
              <span>3D Character Stage</span>
            </button>
            <button
              type="button"
              onClick={() => setMode('arcade')}
              className={`inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-bold transition-colors cursor-pointer ${
                mode === 'arcade'
                  ? 'bg-gradient-to-r from-rose-600 to-purple-600 text-white shadow-sm'
                  : 'text-white/55 hover:text-white'
              }`}
            >
              <Gamepad2 size={13} />
              <span>Mini-Game Arcade</span>
            </button>
          </div>

          {/* Right: Index Status + Lock */}
          <div className="flex items-center gap-2">
            <div className="hidden md:inline-flex items-center gap-1.5 rounded-full border border-white/[0.1] bg-white/[0.04] px-3 py-1 text-[11px] font-medium text-white/65 tabular-nums">
              {allIndexed ? (
                <CheckCircle2 size={12} className="text-emerald-400" />
              ) : (
                <Loader2 size={12} className="animate-spin text-pink-300" />
              )}
              <span>
                {indexedDramasCount}/{dramas.length} shows • {totalCharactersCount} cast
              </span>
            </div>

            <button
              type="button"
              onClick={handleLockNow}
              title="Lock Archive"
              className="inline-flex h-9 items-center gap-1.5 rounded-full border border-white/[0.12] bg-white/[0.06] px-3 text-xs font-semibold text-white/80 hover:bg-white/[0.14] active:scale-[0.97] transition-transform duration-150 cursor-pointer"
            >
              <Lock size={13} />
              <span className="hidden sm:inline">Lock</span>
            </button>
          </div>
        </div>
      </header>

      {/* Mobile Mode Switcher (fallback if user visits /play directly) */}
      <div className="sm:hidden px-4 pt-4">
        <div className="grid grid-cols-2 rounded-full border border-white/[0.12] bg-[#0d0d15] p-1">
          <button
            type="button"
            onClick={() => setMode('stage')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-bold cursor-pointer ${
              mode === 'stage' ? 'bg-gradient-to-r from-rose-600 to-purple-600 text-white' : 'text-white/55'
            }`}
          >
            <Sparkles size={13} /> 3D Stage
          </button>
          <button
            type="button"
            onClick={() => setMode('arcade')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-full py-1.5 text-xs font-bold cursor-pointer ${
              mode === 'arcade' ? 'bg-gradient-to-r from-rose-600 to-purple-600 text-white' : 'text-white/55'
            }`}
          >
            <Gamepad2 size={13} /> Arcade
          </button>
        </div>
      </div>

      {/* ── MAIN WORKSPACE ── */}
      <main className="relative z-10 max-w-6xl mx-auto px-4 sm:px-6 py-7 pb-16">
        {archiveLoading && dramas.length === 0 ? (
          <div className="flex min-h-[55vh] flex-col items-center justify-center gap-3 text-center">
            <Loader2 size={28} className="animate-spin text-pink-400" />
            <p className="text-sm font-semibold text-white/75">
              Reading your SCENOVA archive...
            </p>
          </div>
        ) : dramas.length === 0 ? (
          <div className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-12 text-center max-w-lg mx-auto mt-10">
            <h2 className="text-lg font-bold text-white">Your Archive is Empty</h2>
            <p className="mt-2 text-xs text-white/50 leading-relaxed">
              Add dramas to your Watchlist, Watching, or Finished lists first, and SCENOVA Play will automatically summon their 3D character cards and mini-games.
            </p>
            <Link
              href="/"
              className="mt-5 inline-flex h-10 items-center gap-2 rounded-full bg-white text-black px-5 text-xs font-bold hover:bg-white/90"
            >
              Explore Dramas
            </Link>
          </div>
        ) : mode === 'stage' ? (
          <Stage3DMode
            dramas={dramas}
            creditsMap={creditsMap}
            loadingDramaIds={loadingDramaIds}
            prioritizeDrama={prioritizeDrama}
          />
        ) : (
          <ArcadeMode
            dramas={dramas}
            creditsMap={creditsMap}
            getCharacterPool={getCharacterPool}
            scores={scores}
            onRecordMatch={recordMatchResult}
            onRecordMemory={recordMemoryWin}
            onRecordSpotlight={recordSpotlightResult}
            onResetScores={resetScores}
          />
        )}
      </main>
    </div>
  )
}
