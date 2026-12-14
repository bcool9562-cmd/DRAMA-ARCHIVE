'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useReducedMotion } from 'framer-motion'
import { Layers, Timer, RefreshCw, Trophy, Sparkles, Check } from 'lucide-react'
import SafeImage from '@/components/ui/SafeImage'
import ParticleBurst from './ParticleBurst'
import { usePageVisible } from './hooks'
import type { PlayCharacterEntry, PlayDrama } from './types'

interface GameMemoryFlipProps {
  pool: PlayCharacterEntry[]
  dramas: PlayDrama[]
  bestTime4x3Sec: number | null
  bestMoves4x3: number | null
  bestTime4x4Sec: number | null
  bestMoves4x4: number | null
  onWinGame: (grid: '4x3' | '4x4', elapsedSec: number, moves: number) => void
}

type GridSize = '4x3' | '4x4'
type DeckVariant = 'twins' | 'char-to-drama'

interface MemoryCardItem {
  uid: string
  pairId: string
  kind: 'character' | 'poster'
  imageUrl: string
  title: string
  subtitle: string
}

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function formatDuration(sec: number): string {
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
}

function generateDeck(
  grid: GridSize,
  variant: DeckVariant,
  pool: PlayCharacterEntry[],
  dramas: PlayDrama[]
): MemoryCardItem[] {
  const pairsNeeded = grid === '4x3' ? 6 : 8

  if (variant === 'char-to-drama') {
    // 1 unique drama per pair so character ↔ drama mapping is 100% unambiguous
    const byDrama = new Map<number, PlayCharacterEntry[]>()
    for (const p of pool) {
      if (!p.profileUrl || !p.drama.posterUrl) continue
      const list = byDrama.get(p.drama.tmdbId) || []
      list.push(p)
      byDrama.set(p.drama.tmdbId, list)
    }
    const chosenDramas = shuffle(Array.from(byDrama.values())).slice(0, pairsNeeded)
    const cards: MemoryCardItem[] = []
    chosenDramas.forEach((castList, idx) => {
      const picked = castList[Math.floor(Math.random() * Math.min(3, castList.length))]
      const pairId = `pair-${picked.drama.tmdbId}-${idx}`
      cards.push({
        uid: `${pairId}-char`,
        pairId,
        kind: 'character',
        imageUrl: picked.profileUrl,
        title: picked.characterName,
        subtitle: picked.actorName,
      })
      cards.push({
        uid: `${pairId}-poster`,
        pairId,
        kind: 'poster',
        imageUrl: picked.drama.posterUrl,
        title: picked.drama.title,
        subtitle: 'Drama Poster',
      })
    })
    return shuffle(cards)
  }

  // Classic Visual Twins: blend ~50% Characters + ~50% Drama Posters
  const charPairsTarget = Math.ceil(pairsNeeded / 2)
  const posterPairsTarget = pairsNeeded - charPairsTarget

  const seenPerson = new Set<number>()
  const uniqueChars: PlayCharacterEntry[] = []
  for (const c of shuffle(pool)) {
    if (!c.profileUrl || seenPerson.has(c.personId)) continue
    seenPerson.add(c.personId)
    uniqueChars.push(c)
    if (uniqueChars.length >= charPairsTarget) break
  }

  const uniquePosters: PlayDrama[] = []
  const seenDrama = new Set<number>()
  for (const d of shuffle(dramas)) {
    if (!d.posterUrl || seenDrama.has(d.tmdbId)) continue
    seenDrama.add(d.tmdbId)
    uniquePosters.push(d)
    if (uniquePosters.length >= posterPairsTarget + Math.max(0, charPairsTarget - uniqueChars.length)) {
      break
    }
  }

  const cards: MemoryCardItem[] = []
  uniqueChars.forEach((c, idx) => {
    const pairId = `twin-char-${c.personId}-${idx}`
    for (const copy of ['a', 'b']) {
      cards.push({
        uid: `${pairId}-${copy}`,
        pairId,
        kind: 'character',
        imageUrl: c.profileUrl,
        title: c.characterName,
        subtitle: c.drama.title,
      })
    }
  })

  uniquePosters.slice(0, pairsNeeded - uniqueChars.length).forEach((d, idx) => {
    const pairId = `twin-drama-${d.tmdbId}-${idx}`
    for (const copy of ['a', 'b']) {
      cards.push({
        uid: `${pairId}-${copy}`,
        pairId,
        kind: 'poster',
        imageUrl: d.posterUrl,
        title: d.title,
        subtitle: d.releaseYear ? `${d.releaseYear}` : 'Series',
      })
    }
  })

  return shuffle(cards)
}

export default function GameMemoryFlip({
  pool,
  dramas,
  bestTime4x3Sec,
  bestMoves4x3,
  bestTime4x4Sec,
  bestMoves4x4,
  onWinGame,
}: GameMemoryFlipProps) {
  const shouldReduceMotion = useReducedMotion()
  const isPageVisible = usePageVisible()

  const [grid, setGrid] = useState<GridSize>('4x3')
  const [variant, setVariant] = useState<DeckVariant>('twins')
  const [deckSeed, setDeckSeed] = useState(1)
  const hasReadyPool = pool.length >= 6
  const hasReadyDramas = dramas.length >= 6
  const cards = useMemo(
    () => generateDeck(grid, variant, pool, dramas),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [deckSeed, grid, variant, hasReadyPool, hasReadyDramas]
  )
  const [flippedUids, setFlippedUids] = useState<string[]>([])
  const [matchedPairIds, setMatchedPairIds] = useState<string[]>([])
  const [moves, setMoves] = useState(0)
  const [elapsedSec, setElapsedSec] = useState(0)
  const [timerStarted, setTimerStarted] = useState(false)
  const [isWon, setIsWon] = useState(false)
  const [burstPairId, setBurstPairId] = useState<string | null>(null)
  const [burstTick, setBurstTick] = useState(0)

  const lockRef = useRef(false)
  const flippedRef = useRef<string[]>([])
  const flipBackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const wonRecordedRef = useRef(false)

  const startDeck = useCallback(
    (nextGrid: GridSize = grid, nextVariant: DeckVariant = variant) => {
      if (flipBackTimerRef.current) clearTimeout(flipBackTimerRef.current)
      lockRef.current = false
      flippedRef.current = []
      wonRecordedRef.current = false
      setGrid(nextGrid)
      setVariant(nextVariant)
      setDeckSeed((s) => s + 1)
      setFlippedUids([])
      setMatchedPairIds([])
      setMoves(0)
      setElapsedSec(0)
      setTimerStarted(false)
      setIsWon(false)
      setBurstPairId(null)
    },
    [grid, variant]
  )

  // Game stopwatch — pauses cleanly when tab is hidden
  useEffect(() => {
    if (!timerStarted || isWon || !isPageVisible) return
    const id = setInterval(() => {
      setElapsedSec((s) => s + 1)
    }, 1000)
    return () => clearInterval(id)
  }, [isPageVisible, isWon, timerStarted])

  useEffect(() => {
    return () => {
      if (flipBackTimerRef.current) clearTimeout(flipBackTimerRef.current)
    }
  }, [])

  function handleCardClick(card: MemoryCardItem) {
    if (lockRef.current || isWon) return
    if (flippedRef.current.includes(card.uid) || matchedPairIds.includes(card.pairId)) return

    if (!timerStarted) setTimerStarted(true)

    const nextFlipped = [...flippedRef.current, card.uid]
    flippedRef.current = nextFlipped
    setFlippedUids(nextFlipped)

    if (nextFlipped.length < 2) return

    const firstCard = cards.find((c) => c.uid === nextFlipped[0])
    const secondCard = card
    if (!firstCard) return

    const nextMoves = moves + 1
    setMoves(nextMoves)

    if (firstCard.pairId === secondCard.pairId) {
      const nextMatched = [...matchedPairIds, card.pairId]
      flippedRef.current = []
      setMatchedPairIds(nextMatched)
      setFlippedUids([])
      setBurstPairId(card.pairId)
      setBurstTick((t) => t + 1)

      if (nextMatched.length === cards.length / 2) {
        setIsWon(true)
        if (!wonRecordedRef.current) {
          wonRecordedRef.current = true
          onWinGame(grid, elapsedSec, nextMoves)
        }
      }
    } else {
      lockRef.current = true
      flipBackTimerRef.current = setTimeout(() => {
        flippedRef.current = []
        setFlippedUids([])
        lockRef.current = false
      }, 760)
    }
  }

  const activeBestTime = grid === '4x3' ? bestTime4x3Sec : bestTime4x4Sec
  const activeBestMoves = grid === '4x3' ? bestMoves4x3 : bestMoves4x4
  const totalPairs = Math.floor(cards.length / 2)

  if (cards.length < 12) {
    return (
      <div className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-12 text-center">
        <p className="text-sm font-semibold text-white/80">
          Preparing your Memory Flip deck...
        </p>
        <p className="text-xs text-white/45 mt-1">
          Requires at least 6 dramas with indexed cast portraits in your archive.
        </p>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* ── CONTROLS & LIVE HUD ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-3.5">
        {/* Left: Grid Size + Mode Pills */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-full border border-white/10 bg-[#0b0b12] p-0.5">
            {(['4x3', '4x4'] as const).map((g) => (
              <button
                key={g}
                type="button"
                onClick={() => {
                  setGrid(g)
                  startDeck(g, variant)
                }}
                className={`rounded-full px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                  grid === g ? 'bg-white/15 text-white' : 'text-white/50 hover:text-white'
                }`}
              >
                {g} Grid
              </button>
            ))}
          </div>

          <div className="inline-flex rounded-full border border-white/10 bg-[#0b0b12] p-0.5">
            {[
              { id: 'twins' as const, label: 'Visual Pairs' },
              { id: 'char-to-drama' as const, label: 'Character ↔ Drama' },
            ].map((v) => (
              <button
                key={v.id}
                type="button"
                onClick={() => {
                  setVariant(v.id)
                  startDeck(grid, v.id)
                }}
                className={`rounded-full px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                  variant === v.id ? 'bg-pink-500/30 text-pink-200' : 'text-white/50 hover:text-white'
                }`}
              >
                {v.label}
              </button>
            ))}
          </div>
        </div>

        {/* Right: Stats & Reset */}
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-white tabular-nums">
            <Layers size={14} className="text-purple-300" />
            <span>
              {matchedPairIds.length}/{totalPairs} Pairs
            </span>
          </div>
          <div className="text-xs font-bold text-white/80 tabular-nums">
            Moves: <span className="text-pink-300">{moves}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-3 py-1 text-xs font-bold text-white tabular-nums">
            <Timer size={13} className="text-pink-300" />
            <span>{formatDuration(elapsedSec)}</span>
          </div>
          {activeBestTime !== null && (
            <span className="hidden sm:inline text-[11px] font-semibold text-white/45 tabular-nums">
              Best: {formatDuration(activeBestTime)} ({activeBestMoves}m)
            </span>
          )}
          <button
            type="button"
            onClick={() => startDeck(grid, variant)}
            className="inline-flex h-8 items-center gap-1.5 rounded-full border border-white/15 bg-white/[0.06] px-3 text-xs font-semibold text-white hover:bg-white/[0.14] active:scale-[0.97] transition-transform duration-150 cursor-pointer"
          >
            <RefreshCw size={12} />
            Reset
          </button>
        </div>
      </div>

      {/* ── WIN BANNER ── */}
      {isWon && (
        <div className="relative overflow-hidden rounded-3xl border border-emerald-400/35 bg-gradient-to-r from-emerald-500/15 via-purple-500/15 to-pink-500/15 p-6 text-center shadow-xl">
          <ParticleBurst burstKey={burstTick + 100} palette="celebration" />
          <div className="flex flex-wrap items-center justify-center gap-4">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/20 border border-emerald-400/35 text-emerald-300">
              <Trophy size={24} />
            </div>
            <div className="text-left">
              <div className="flex items-center gap-2">
                <h4 className="text-lg font-extrabold text-white">Board Cleared!</h4>
                {activeBestTime !== null && elapsedSec <= activeBestTime && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/35 px-2.5 py-0.5 text-[10px] font-bold text-amber-200">
                    <Sparkles size={10} /> Personal Best Time
                  </span>
                )}
              </div>
              <p className="text-xs text-white/70 mt-0.5">
                Cleared {grid} in <strong>{formatDuration(elapsedSec)}</strong> with{' '}
                <strong>{moves} moves</strong>.
              </p>
            </div>
            <button
              type="button"
              onClick={() => startDeck(grid, variant)}
              className="ml-auto inline-flex h-9 items-center gap-1.5 rounded-full bg-white text-black px-5 text-xs font-bold hover:bg-white/90 active:scale-[0.97] transition-transform duration-150 cursor-pointer"
            >
              <RefreshCw size={13} />
              Play Again
            </button>
          </div>
        </div>
      )}

      {/* ── 4x3 / 4x4 3D FLIPPING CARD GRID ── */}
      <div className="mx-auto max-w-4xl grid grid-cols-4 gap-3 sm:gap-4">
        {cards.map((card) => {
          const isMatched = matchedPairIds.includes(card.pairId)
          const isRevealed = isMatched || flippedUids.includes(card.uid)

          return (
            <div key={card.uid} style={{ perspective: '900px' }} className="relative aspect-[3/4]">
              {burstPairId === card.pairId && isMatched && (
                <ParticleBurst burstKey={burstTick} palette="emerald" />
              )}

              <button
                type="button"
                onClick={() => handleCardClick(card)}
                disabled={isRevealed}
                aria-label={isRevealed ? `${card.title} (${card.subtitle})` : 'Hidden memory card'}
                style={{
                  transformStyle: 'preserve-3d',
                  transform: shouldReduceMotion
                    ? undefined
                    : isRevealed
                    ? 'rotateY(180deg)'
                    : 'rotateY(0deg)',
                  transition: 'transform 380ms cubic-bezier(0.23, 1, 0.32, 1)',
                }}
                className="relative h-full w-full cursor-pointer disabled:cursor-default outline-none focus-visible:ring-2 focus-visible:ring-pink-400 rounded-[18px]"
              >
                {/* Face Down Card Back */}
                <div
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    opacity: shouldReduceMotion && isRevealed ? 0 : 1,
                    transition: shouldReduceMotion ? 'opacity 180ms ease-out' : undefined,
                  }}
                  className="absolute inset-0 flex flex-col items-center justify-center rounded-[18px] border border-white/[0.12] bg-gradient-to-br from-[#141320] via-[#0c0c14] to-[#191122] shadow-lg hover:border-pink-400/45 transition-colors"
                >
                  <div className="flex h-11 w-11 items-center justify-center rounded-2xl border border-white/10 bg-white/[0.04] text-pink-300/75 font-[family-name:var(--font-unbounded)] text-sm font-black">
                    S
                  </div>
                  <span className="mt-2 text-[9px] font-bold uppercase tracking-[0.18em] text-white/30">
                    Scenova
                  </span>
                </div>

                {/* Face Up Portrait / Poster */}
                <div
                  style={{
                    backfaceVisibility: 'hidden',
                    WebkitBackfaceVisibility: 'hidden',
                    transform: shouldReduceMotion ? undefined : 'rotateY(180deg)',
                    opacity: shouldReduceMotion ? (isRevealed ? 1 : 0) : 1,
                    transition: shouldReduceMotion ? 'opacity 180ms ease-out' : undefined,
                  }}
                  className={`absolute inset-0 overflow-hidden rounded-[18px] border bg-[#0f0f17] text-left shadow-xl ${
                    isMatched
                      ? 'border-emerald-400/70 ring-2 ring-emerald-400/30'
                      : 'border-pink-400/40'
                  }`}
                >
                  <SafeImage
                    src={card.imageUrl}
                    alt={card.title}
                    size="w342"
                    fill
                    sizes="(max-width: 1024px) 22vw, 180px"
                    className={`object-cover ${card.kind === 'character' ? 'object-top' : ''}`}
                    fallbackText={card.title.slice(0, 2)}
                  />
                  <div className="pointer-events-none absolute inset-x-0 bottom-0 h-20 bg-gradient-to-t from-black/95 via-black/65 to-transparent" />

                  <div className="absolute top-2 left-2 right-2 flex items-center justify-between">
                    <span className="rounded-full bg-black/70 border border-white/15 px-2 py-0.5 text-[9px] font-bold uppercase text-white/80">
                      {card.kind === 'character' ? 'Cast' : 'Poster'}
                    </span>
                    {isMatched && (
                      <span className="flex h-5 w-5 items-center justify-center rounded-full bg-emerald-500 text-black">
                        <Check size={11} strokeWidth={3} />
                      </span>
                    )}
                  </div>

                  <div className="absolute inset-x-2.5 bottom-2.5 pointer-events-none">
                    <p className="text-[11px] font-extrabold text-white leading-tight line-clamp-1">
                      {card.title}
                    </p>
                    <p className="text-[9px] text-white/60 truncate mt-0.5">{card.subtitle}</p>
                  </div>
                </div>
              </button>
            </div>
          )
        })}
      </div>
    </div>
  )
}
