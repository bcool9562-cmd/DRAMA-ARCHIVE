'use client'

import { useState, useMemo } from 'react'
import { Flame, Layers, Eye, Trophy, Sparkles, RotateCcw } from 'lucide-react'
import GameMatchCharacter from './GameMatchCharacter'
import GameMemoryFlip from './GameMemoryFlip'
import GameSpotlightReveal from './GameSpotlightReveal'
import type {
  ArcadeGameId,
  ArchiveScopeFilter,
  PlayCastMember,
  PlayCharacterEntry,
  PlayDrama,
  PlayScores,
} from './types'

interface ArcadeModeProps {
  dramas: PlayDrama[]
  creditsMap: Record<number, PlayCastMember[]>
  getCharacterPool: (scope: ArchiveScopeFilter) => PlayCharacterEntry[]
  scores: PlayScores
  onRecordMatch: (score: number, maxCombo: number) => void
  onRecordMemory: (grid: '4x3' | '4x4', elapsedSec: number, moves: number) => void
  onRecordSpotlight: (score: number, bestStreak: number) => void
  onResetScores: () => void
}

export default function ArcadeMode({
  dramas,
  creditsMap,
  getCharacterPool,
  scores,
  onRecordMatch,
  onRecordMemory,
  onRecordSpotlight,
  onResetScores,
}: ArcadeModeProps) {
  const [activeGame, setActiveGame] = useState<ArcadeGameId>('match')
  const [scope, setScope] = useState<ArchiveScopeFilter>('all')

  const scopedDramas = useMemo(
    () =>
      dramas.filter((d) => {
        if (scope === 'active') return d.status === 'watching' || d.status === 'watchlist'
        if (scope === 'finished') return d.status === 'finished'
        return true
      }),
    [dramas, scope]
  )

  const pool = useMemo(() => getCharacterPool(scope), [getCharacterPool, scope])

  const games = [
    {
      id: 'match' as ArcadeGameId,
      title: 'Match the Character',
      subtitle: 'Flip a character card & pick their drama before time runs out',
      icon: Flame,
      accent: 'from-rose-500/20 to-pink-500/10 border-rose-400/35 text-rose-300',
      statLabel: `Best: ${scores.matchBestScore} pts • ${scores.matchBestCombo}x`,
    },
    {
      id: 'memory' as ArcadeGameId,
      title: '3D Memory Flip',
      subtitle: 'Match 4x3 or 4x4 character & drama poster pairs in 3D space',
      icon: Layers,
      accent: 'from-purple-500/20 to-indigo-500/10 border-purple-400/35 text-purple-300',
      statLabel:
        scores.memoryBestTime4x3Sec !== null || scores.memoryBestTime4x4Sec !== null
          ? `Wins: ${scores.memoryGamesWon} • Best ${scores.memoryBestTime4x3Sec ?? scores.memoryBestTime4x4Sec}s`
          : `Wins: ${scores.memoryGamesWon}`,
    },
    {
      id: 'spotlight' as ArcadeGameId,
      title: 'Spotlight Blur Reveal',
      subtitle: 'Identify emerging dramas & cast in 10s — faster guesses score higher',
      icon: Eye,
      accent: 'from-amber-500/20 to-rose-500/10 border-amber-400/35 text-amber-300',
      statLabel: `Best: ${scores.spotlightBestScore} pts • ${scores.spotlightBestStreak}x`,
    },
  ]

  return (
    <div className="space-y-6">
      {/* ── TOP GAME PICKER CARDS ── */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {games.map((g) => {
          const Icon = g.icon
          const selected = activeGame === g.id
          return (
            <button
              key={g.id}
              type="button"
              onClick={() => setActiveGame(g.id)}
              className={`group relative overflow-hidden rounded-[22px] border p-4 text-left transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] cursor-pointer ${
                selected
                  ? 'border-pink-400/60 bg-white/[0.08] shadow-[0_12px_32px_rgba(244,114,182,0.16)]'
                  : 'border-white/[0.08] bg-white/[0.03] hover:bg-white/[0.06] hover:border-white/[0.16]'
              }`}
            >
              <div className="flex items-start justify-between gap-3">
                <div
                  className={`flex h-10 w-10 items-center justify-center rounded-xl border bg-gradient-to-br ${g.accent}`}
                >
                  <Icon size={18} />
                </div>
                <span className="rounded-full bg-black/50 border border-white/10 px-2.5 py-0.5 text-[10px] font-bold text-white/65">
                  {g.statLabel}
                </span>
              </div>
              <h3 className="mt-3 text-base font-extrabold tracking-tight text-white">
                {g.title}
              </h3>
              <p className="mt-1 text-xs text-white/50 leading-relaxed">{g.subtitle}</p>
            </button>
          )
        })}
      </div>

      {/* ── ARCHIVE DECK SCOPE & LOCAL STATS BAR ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-[#0b0b12]/80 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[11px] font-bold uppercase tracking-wider text-white/45 mr-1">
            Deck Source:
          </span>
          {(
            [
              { id: 'all', label: 'All Archive' },
              { id: 'active', label: 'Watching & Watchlist' },
              { id: 'finished', label: 'Finished' },
            ] as const
          ).map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setScope(item.id)}
              className={`rounded-full px-3 py-1 text-xs font-semibold transition-colors cursor-pointer ${
                scope === item.id
                  ? 'bg-white/15 text-white border border-white/20'
                  : 'text-white/50 hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
          <span className="text-[11px] text-white/40 ml-1 tabular-nums">
            ({scopedDramas.length} dramas • {pool.length} characters)
          </span>
        </div>

        <div className="flex items-center gap-3">
          <span className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-200">
            <Trophy size={13} className="text-amber-400" />
            <Sparkles size={11} className="text-pink-300" />
            {scores.totalXp} Local XP
          </span>
          <button
            type="button"
            onClick={onResetScores}
            title="Reset Local Browser High Scores"
            className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[10px] font-semibold text-white/50 hover:text-white hover:bg-white/[0.08] cursor-pointer"
          >
            <RotateCcw size={10} />
            Reset Scores
          </button>
        </div>
      </div>

      {/* ── ACTIVE MINI-GAME CANVAS ── */}
      <div key={`${activeGame}-${scope}`}>
        {activeGame === 'match' && (
          <GameMatchCharacter
            pool={pool}
            dramas={scopedDramas}
            creditsMap={creditsMap}
            bestScore={scores.matchBestScore}
            bestCombo={scores.matchBestCombo}
            onFinishGame={onRecordMatch}
          />
        )}
        {activeGame === 'memory' && (
          <GameMemoryFlip
            pool={pool}
            dramas={scopedDramas}
            bestTime4x3Sec={scores.memoryBestTime4x3Sec}
            bestMoves4x3={scores.memoryBestMoves4x3}
            bestTime4x4Sec={scores.memoryBestTime4x4Sec}
            bestMoves4x4={scores.memoryBestMoves4x4}
            onWinGame={onRecordMemory}
          />
        )}
        {activeGame === 'spotlight' && (
          <GameSpotlightReveal
            pool={pool}
            dramas={scopedDramas}
            bestScore={scores.spotlightBestScore}
            bestStreak={scores.spotlightBestStreak}
            onFinishGame={onRecordSpotlight}
          />
        )}
      </div>
    </div>
  )
}
