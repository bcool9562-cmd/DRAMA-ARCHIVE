'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { useReducedMotion } from 'framer-motion'
import { Flame, Trophy, RefreshCw, Sparkles, Timer, Eye, ArrowRight } from 'lucide-react'
import SafeImage from '@/components/ui/SafeImage'
import ParticleBurst from './ParticleBurst'
import { usePageVisible } from './hooks'
import type { PlayCastMember, PlayCharacterEntry, PlayDrama } from './types'

interface GameMatchCharacterProps {
  pool: PlayCharacterEntry[]
  dramas: PlayDrama[]
  creditsMap: Record<number, PlayCastMember[]>
  bestScore: number
  bestCombo: number
  onFinishGame: (score: number, maxCombo: number) => void
}

interface MatchQuestion {
  target: PlayCharacterEntry
  choices: PlayDrama[]
}

const ROUND_TIME_MS = 12000

function pickShuffled<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function buildQuestions(
  pool: PlayCharacterEntry[],
  dramas: PlayDrama[],
  creditsMap: Record<number, PlayCastMember[]>
): MatchQuestion[] {
  const validPool = pickShuffled(
    pool.filter((p) => p.profileUrl && p.drama.posterUrl && dramas.length >= 4)
  )
  const targetCount = Math.min(10, validPool.length)
  const selected = validPool.slice(0, targetCount)

  return selected.map((target) => {
    const dramasWithActor = new Set<number>()
    for (const d of dramas) {
      const cast = creditsMap[d.tmdbId]
      if (cast?.some((m) => m.id === target.personId)) {
        dramasWithActor.add(d.tmdbId)
      }
    }

    const safeDistractors = pickShuffled(
      dramas.filter((d) => d.tmdbId !== target.drama.tmdbId && d.posterUrl && !dramasWithActor.has(d.tmdbId))
    )
    const fallbackDistractors =
      safeDistractors.length >= 3
        ? safeDistractors
        : pickShuffled(dramas.filter((d) => d.tmdbId !== target.drama.tmdbId && d.posterUrl))

    const distractors = fallbackDistractors.slice(0, 3)
    const choices = pickShuffled([target.drama, ...distractors])
    return { target, choices }
  })
}

export default function GameMatchCharacter({
  pool,
  dramas,
  creditsMap,
  bestScore,
  bestCombo,
  onFinishGame,
}: GameMatchCharacterProps) {
  const shouldReduceMotion = useReducedMotion()
  const isPageVisible = usePageVisible()

  const [sessionId, setSessionId] = useState(1)
  const hasPool = pool.length > 0
  const hasDramas = dramas.length >= 4
  const questions = useMemo(
    () => buildQuestions(pool, dramas, creditsMap),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId, hasPool, hasDramas]
  )

  const [roundIdx, setRoundIdx] = useState(0)
  const [score, setScore] = useState(0)
  const [combo, setCombo] = useState(0)
  const [maxCombo, setMaxCombo] = useState(0)
  const [correctCount, setCorrectCount] = useState(0)
  const [selectedChoiceId, setSelectedChoiceId] = useState<number | null>(null)
  const [roundStatus, setRoundStatus] = useState<'playing' | 'correct' | 'wrong' | 'timeout'>('playing')
  const [hintUsed, setHintUsed] = useState(false)
  const [burstChoiceId, setBurstChoiceId] = useState<number | null>(null)
  const [burstCounter, setBurstCounter] = useState(0)
  const [timeLeftSec, setTimeLeftSec] = useState(12)
  const [isCompleted, setIsCompleted] = useState(false)

  const remainingMsRef = useRef(ROUND_TIME_MS)
  const progressBarRef = useRef<HTMLDivElement>(null)
  const lastFrameRef = useRef<number | null>(null)
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const recordedRef = useRef(false)

  const currentQuestion = questions[roundIdx] || null

  const startNewGame = useCallback(() => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
    recordedRef.current = false
    setSessionId((s) => s + 1)
    setRoundIdx(0)
    setScore(0)
    setCombo(0)
    setMaxCombo(0)
    setCorrectCount(0)
    setSelectedChoiceId(null)
    setRoundStatus('playing')
    setHintUsed(false)
    setBurstChoiceId(null)
    remainingMsRef.current = ROUND_TIME_MS
    setTimeLeftSec(12)
    setIsCompleted(false)
  }, [])

  const advanceRound = useCallback(
    (finalScore: number, finalMaxCombo: number) => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
      if (roundIdx + 1 >= questions.length) {
        setIsCompleted(true)
        if (!recordedRef.current) {
          recordedRef.current = true
          onFinishGame(finalScore, finalMaxCombo)
        }
        return
      }
      remainingMsRef.current = ROUND_TIME_MS
      setTimeLeftSec(12)
      setSelectedChoiceId(null)
      setRoundStatus('playing')
      setHintUsed(false)
      setBurstChoiceId(null)
      setRoundIdx((r) => r + 1)
    },
    [onFinishGame, questions.length, roundIdx]
  )

  const submitAnswer = useCallback(
    (dramaId: number | null) => {
      if (roundStatus !== 'playing' || !currentQuestion) return

      const isTimeout = dramaId === null
      const isCorrect = !isTimeout && dramaId === currentQuestion.target.drama.tmdbId

      setSelectedChoiceId(dramaId)

      let nextScore = score
      let nextMaxCombo = maxCombo

      if (isCorrect) {
        const nextCombo = combo + 1
        nextMaxCombo = Math.max(maxCombo, nextCombo)
        const secBonus = Math.round((remainingMsRef.current / 1000) * 14)
        const multiplier = Math.min(3, 1 + (nextCombo - 1) * 0.4)
        const rawPoints = Math.round((120 + secBonus) * multiplier * (hintUsed ? 0.7 : 1))
        nextScore = score + rawPoints

        setScore(nextScore)
        setCombo(nextCombo)
        setMaxCombo(nextMaxCombo)
        setCorrectCount((c) => c + 1)
        setRoundStatus('correct')
        setBurstChoiceId(dramaId)
        setBurstCounter((c) => c + 1)
      } else {
        setCombo(0)
        setRoundStatus(isTimeout ? 'timeout' : 'wrong')
      }

      advanceTimerRef.current = setTimeout(() => {
        advanceRound(nextScore, nextMaxCombo)
      }, 1150)
    },
    [advanceRound, combo, currentQuestion, hintUsed, maxCombo, roundStatus, score]
  )

  // Countdown loop using rAF -> writes scaleX directly to progress bar ref, pauses when hidden
  useEffect(() => {
    if (isCompleted || roundStatus !== 'playing' || !currentQuestion || !isPageVisible) {
      lastFrameRef.current = null
      return
    }

    let rafId: number
    let lastSecDisplay = Math.ceil(remainingMsRef.current / 1000)

    const tick = (now: number) => {
      if (lastFrameRef.current === null) {
        lastFrameRef.current = now
      }
      const dt = Math.min(100, now - lastFrameRef.current)
      lastFrameRef.current = now

      remainingMsRef.current = Math.max(0, remainingMsRef.current - dt)
      const ratio = remainingMsRef.current / ROUND_TIME_MS

      if (progressBarRef.current) {
        progressBarRef.current.style.transform = `scaleX(${ratio})`
      }

      const sec = Math.ceil(remainingMsRef.current / 1000)
      if (sec !== lastSecDisplay) {
        lastSecDisplay = sec
        setTimeLeftSec(sec)
      }

      if (remainingMsRef.current <= 0) {
        submitAnswer(null)
        return
      }

      rafId = requestAnimationFrame(tick)
    }

    rafId = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(rafId)
      lastFrameRef.current = null
    }
  }, [currentQuestion, isCompleted, isPageVisible, roundStatus, submitAnswer])

  // Keyboard shortcuts 1-4
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isCompleted || !currentQuestion || roundStatus !== 'playing') return
      const idx = ['1', '2', '3', '4'].indexOf(e.key)
      if (idx >= 0 && currentQuestion.choices[idx]) {
        e.preventDefault()
        submitAnswer(currentQuestion.choices[idx].tmdbId)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [currentQuestion, isCompleted, roundStatus, submitAnswer])

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
    }
  }, [])

  if (dramas.length < 4 || pool.length === 0 || !currentQuestion) {
    return (
      <div className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-12 text-center">
        <p className="text-sm font-semibold text-white/80">
          Preparing characters from your drama archive...
        </p>
        <p className="text-xs text-white/45 mt-1">
          Requires at least 4 dramas in your archive with indexed cast portraits.
        </p>
      </div>
    )
  }

  if (isCompleted) {
    const isNewBest = score > 0 && score >= bestScore
    return (
      <div className="relative overflow-hidden rounded-[28px] border border-white/[0.1] bg-gradient-to-br from-[#12101d] via-[#0b0b12] to-[#170f1e] p-8 text-center max-w-xl mx-auto shadow-2xl">
        <ParticleBurst burstKey={isNewBest ? 99 : 0} palette="celebration" />
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-tr from-rose-500/25 to-purple-500/25 border border-pink-400/30 text-pink-300">
          <Trophy size={30} />
        </div>
        {isNewBest && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/40 px-3 py-0.5 text-[11px] font-bold text-amber-200 mb-3">
            <Sparkles size={11} /> New Local High Score!
          </span>
        )}
        <h3 className="text-2xl font-extrabold tracking-tight text-white">Session Complete</h3>
        <p className="text-xs text-white/50 mt-1">Match the Character • Archive Challenge</p>

        <div className="mt-6 grid grid-cols-3 gap-3">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">Score</p>
            <p className="mt-1 text-xl font-black text-white tabular-nums">{score}</p>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">Accuracy</p>
            <p className="mt-1 text-xl font-black text-emerald-300 tabular-nums">
              {correctCount}/{questions.length}
            </p>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">Max Combo</p>
            <p className="mt-1 text-xl font-black text-amber-300 tabular-nums">{maxCombo}x</p>
          </div>
        </div>

        <button
          type="button"
          onClick={startNewGame}
          className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-rose-600 via-pink-600 to-purple-600 px-6 text-sm font-bold text-white border border-white/15 hover:brightness-110 active:scale-[0.97] transition-transform duration-150 cursor-pointer"
        >
          <RefreshCw size={15} />
          Play Again
        </button>
      </div>
    )
  }

  const cardFlipped = roundStatus !== 'playing'
  const target = currentQuestion.target

  return (
    <div className="space-y-6">
      {/* ── LIVE HUD ── */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-3.5">
        <div className="flex items-center gap-4">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Round</p>
            <p className="text-base font-extrabold text-white tabular-nums">
              {roundIdx + 1} <span className="text-white/35 text-xs">/ {questions.length}</span>
            </p>
          </div>
          <div className="h-7 w-px bg-white/10" />
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Score</p>
            <p className="text-base font-extrabold text-pink-300 tabular-nums">{score}</p>
          </div>
          <div className="h-7 w-px bg-white/10" />
          <div className="flex items-center gap-1.5">
            <Flame size={15} className={combo >= 2 ? 'text-amber-400' : 'text-white/30'} />
            <div>
              <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Combo</p>
              <p className="text-base font-extrabold text-amber-300 tabular-nums">{combo}x</p>
            </div>
          </div>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right">
            <p className="text-[10px] font-bold uppercase tracking-wider text-white/45">Best</p>
            <p className="text-xs font-bold text-white/75 tabular-nums">
              {Math.max(bestScore, score)} pts • {Math.max(bestCombo, maxCombo)}x
            </p>
          </div>
          <div className="flex items-center gap-1.5 rounded-full border border-white/15 bg-black/40 px-3 py-1.5 text-xs font-bold tabular-nums text-white">
            <Timer size={13} className={timeLeftSec <= 3 ? 'text-rose-400' : 'text-purple-300'} />
            <span className={timeLeftSec <= 3 ? 'text-rose-300' : 'text-white'}>{timeLeftSec}s</span>
          </div>
        </div>
      </div>

      {/* Timer Bar (GPU scaleX transform) */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
        <div
          ref={progressBarRef}
          style={{ transform: 'scaleX(1)', transformOrigin: 'left center' }}
          className="h-full w-full rounded-full bg-gradient-to-r from-rose-500 via-pink-500 to-purple-500"
        />
      </div>

      {/* ── STAGE: FLIPPING 3D CHARACTER + 4 POSTER CHOICES ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: Featured Character Card */}
        <div className="lg:col-span-4 flex flex-col items-center">
          <div style={{ perspective: '1000px' }} className="w-full max-w-[260px] aspect-[3/4]">
            <div
              style={{
                transformStyle: 'preserve-3d',
                transform: shouldReduceMotion
                  ? undefined
                  : cardFlipped
                  ? 'rotateY(180deg)'
                  : 'rotateY(0deg)',
                transition: 'transform 440ms cubic-bezier(0.23, 1, 0.32, 1)',
              }}
              className="relative h-full w-full"
            >
              {/* Front: Mystery Character */}
              <div
                style={{ backfaceVisibility: 'hidden', WebkitBackfaceVisibility: 'hidden' }}
                className="absolute inset-0 overflow-hidden rounded-[22px] border border-white/[0.16] bg-[#101018] shadow-2xl"
              >
                <SafeImage
                  src={target.profileUrl}
                  alt={target.characterName}
                  size="w342"
                  fill
                  sizes="260px"
                  className="object-cover object-top"
                />
                <div className="pointer-events-none absolute inset-x-0 bottom-0 h-32 bg-gradient-to-t from-[#050507] via-[#050507]/85 to-transparent" />
                <div className="absolute top-3 left-3">
                  <span className="rounded-full bg-black/70 border border-pink-400/35 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-pink-200">
                    Which Drama?
                  </span>
                </div>
                <div className="absolute inset-x-4 bottom-4">
                  <h4 className="text-lg font-extrabold text-white leading-tight drop-shadow">
                    {target.characterName}
                  </h4>
                  {hintUsed ? (
                    <p className="mt-1 text-xs font-semibold text-amber-300">
                      Actor: {target.actorName}
                    </p>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setHintUsed(true)}
                      className="mt-1.5 inline-flex items-center gap-1 rounded-full bg-white/10 border border-white/15 px-2.5 py-0.5 text-[10px] font-semibold text-white/80 hover:bg-white/20 cursor-pointer"
                    >
                      <Eye size={10} /> Hint: Show Actor (-30% pts)
                    </button>
                  )}
                </div>
              </div>

              {/* Back: Answer Reveal */}
              <div
                style={{
                  backfaceVisibility: 'hidden',
                  WebkitBackfaceVisibility: 'hidden',
                  transform: shouldReduceMotion ? undefined : 'rotateY(180deg)',
                  opacity: shouldReduceMotion ? (cardFlipped ? 1 : 0) : 1,
                }}
                className={`absolute inset-0 overflow-hidden rounded-[22px] border p-5 flex flex-col justify-between bg-[#10101a] shadow-2xl ${
                  roundStatus === 'correct' ? 'border-emerald-400/60' : 'border-rose-400/50'
                }`}
              >
                <div>
                  <span
                    className={`inline-block rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider ${
                      roundStatus === 'correct'
                        ? 'bg-emerald-500/20 text-emerald-200 border border-emerald-400/35'
                        : 'bg-rose-500/20 text-rose-200 border border-rose-400/35'
                    }`}
                  >
                    {roundStatus === 'correct'
                      ? 'Correct Match!'
                      : roundStatus === 'timeout'
                      ? "Time's Up!"
                      : 'Nice Try!'}
                  </span>
                  <h4 className="mt-3 text-lg font-extrabold text-white leading-tight">
                    {target.characterName}
                  </h4>
                  <p className="text-xs text-pink-300 font-semibold mt-0.5">{target.actorName}</p>
                </div>

                <div className="rounded-2xl border border-white/10 bg-white/[0.04] p-3">
                  <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">
                    From Drama
                  </p>
                  <p className="mt-1 text-sm font-bold text-white leading-snug">
                    {target.drama.title}
                  </p>
                  {target.drama.releaseYear > 0 && (
                    <p className="text-[11px] text-white/50 mt-0.5">{target.drama.releaseYear}</p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => advanceRound(score, maxCombo)}
                  className="inline-flex h-9 items-center justify-center gap-1.5 rounded-full bg-white/10 border border-white/15 text-xs font-semibold text-white hover:bg-white/20 cursor-pointer"
                >
                  <span>Next</span>
                  <ArrowRight size={12} />
                </button>
              </div>
            </div>
          </div>
        </div>

        {/* Right: 4 Drama Poster Choices */}
        <div className="lg:col-span-8">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3.5 sm:gap-4">
            {currentQuestion.choices.map((drama, idx) => {
              const isPicked = selectedChoiceId === drama.tmdbId
              const isAnswer = drama.tmdbId === target.drama.tmdbId
              const showOutcome = roundStatus !== 'playing'

              let borderClass = 'border-white/[0.12] hover:border-pink-400/60'
              if (showOutcome) {
                if (isAnswer) borderClass = 'border-emerald-400 ring-2 ring-emerald-400/50'
                else if (isPicked) borderClass = 'border-rose-500 ring-2 ring-rose-500/40 opacity-75'
                else borderClass = 'border-white/[0.06] opacity-45'
              }

              return (
                <button
                  key={drama.tmdbId}
                  type="button"
                  disabled={roundStatus !== 'playing'}
                  onClick={() => submitAnswer(drama.tmdbId)}
                  className={`group relative flex flex-col overflow-hidden rounded-[18px] border bg-[#0f0f17] text-left transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.97] cursor-pointer disabled:cursor-default ${borderClass}`}
                >
                  {burstChoiceId === drama.tmdbId && (
                    <ParticleBurst burstKey={burstCounter} palette="emerald" />
                  )}

                  <div className="relative aspect-[2/3] w-full overflow-hidden bg-black/50">
                    <SafeImage
                      src={drama.posterUrl}
                      alt={drama.title}
                      size="w342"
                      fill
                      sizes="(max-width: 1024px) 45vw, 180px"
                      className="object-cover"
                      fallbackText={drama.title.slice(0, 2)}
                    />
                    <span className="absolute top-2.5 left-2.5 flex h-6 w-6 items-center justify-center rounded-full bg-black/75 border border-white/20 text-[11px] font-bold text-white">
                      {idx + 1}
                    </span>
                  </div>

                  <div className="p-2.5">
                    <p className="text-xs font-bold text-white leading-snug line-clamp-2">
                      {drama.title}
                    </p>
                    {drama.releaseYear > 0 && (
                      <p className="text-[10px] text-white/45 mt-0.5">{drama.releaseYear}</p>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      </div>
    </div>
  )
}
