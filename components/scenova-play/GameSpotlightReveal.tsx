'use client'

import { useState, useEffect, useRef, useCallback, useMemo } from 'react'
import { Eye, Flame, Trophy, RefreshCw, Sparkles, Zap, ArrowRight } from 'lucide-react'
import SafeImage from '@/components/ui/SafeImage'
import ParticleBurst from './ParticleBurst'
import { usePageVisible } from './hooks'
import type { PlayCharacterEntry, PlayDrama } from './types'

interface GameSpotlightRevealProps {
  pool: PlayCharacterEntry[]
  dramas: PlayDrama[]
  bestScore: number
  bestStreak: number
  onFinishGame: (score: number, bestStreak: number) => void
}

type RevealFilter = 'mixed' | 'characters' | 'posters'

interface SpotlightChoice {
  id: string
  primary: string
  secondary: string
}

interface SpotlightQuestion {
  kind: 'character' | 'poster'
  imageUrl: string
  correctId: string
  choices: SpotlightChoice[]
  clueTag: string
}

const REVEAL_DURATION_MS = 10000
const MAX_POINTS = 1000
const MIN_POINTS = 150

function shuffle<T>(arr: T[]): T[] {
  const copy = [...arr]
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    ;[copy[i], copy[j]] = [copy[j], copy[i]]
  }
  return copy
}

function buildSpotlightQuestions(
  filter: RevealFilter,
  pool: PlayCharacterEntry[],
  dramas: PlayDrama[]
): SpotlightQuestion[] {
  const validDramas = dramas.filter((d) => Boolean(d.posterUrl))
  const uniqueCharPool: PlayCharacterEntry[] = []
  const seenPersons = new Set<number>()
  for (const c of shuffle(pool)) {
    if (!c.profileUrl || seenPersons.has(c.personId)) continue
    seenPersons.add(c.personId)
    uniqueCharPool.push(c)
  }

  const questions: SpotlightQuestion[] = []
  const ROUND_TOTAL = 8

  for (let r = 0; r < ROUND_TOTAL; r++) {
    const wantChar =
      filter === 'characters'
        ? true
        : filter === 'posters'
        ? false
        : r % 2 === 0

    if (wantChar && uniqueCharPool.length >= 4) {
      const target = uniqueCharPool.pop()!
      const distractors = shuffle(
        uniqueCharPool.filter((c) => c.personId !== target.personId)
      ).slice(0, 3)

      const choices: SpotlightChoice[] = shuffle([
        {
          id: `char-${target.personId}`,
          primary: target.characterName,
          secondary: `${target.actorName} • ${target.drama.title}`,
        },
        ...distractors.map((d) => ({
          id: `char-${d.personId}`,
          primary: d.characterName,
          secondary: `${d.actorName} • ${d.drama.title}`,
        })),
      ])

      questions.push({
        kind: 'character',
        imageUrl: target.profileUrl,
        correctId: `char-${target.personId}`,
        choices,
        clueTag: target.drama.releaseYear
          ? `Character • ${target.drama.releaseYear}`
          : 'Character Portrait',
      })
    } else if (validDramas.length >= 4) {
      const shuffledDramas = shuffle(validDramas)
      const target = shuffledDramas[r % shuffledDramas.length]
      const distractors = shuffle(
        shuffledDramas.filter((d) => d.tmdbId !== target.tmdbId)
      ).slice(0, 3)

      const choices: SpotlightChoice[] = shuffle([
        {
          id: `drama-${target.tmdbId}`,
          primary: target.title,
          secondary: `${target.country || 'Drama'}${
            target.releaseYear ? ` • ${target.releaseYear}` : ''
          }`,
        },
        ...distractors.map((d) => ({
          id: `drama-${d.tmdbId}`,
          primary: d.title,
          secondary: `${d.country || 'Drama'}${d.releaseYear ? ` • ${d.releaseYear}` : ''}`,
        })),
      ])

      questions.push({
        kind: 'poster',
        imageUrl: target.posterUrl,
        correctId: `drama-${target.tmdbId}`,
        choices,
        clueTag: target.releaseYear ? `Drama Poster • ${target.releaseYear}` : 'Drama Poster',
      })
    }
  }

  return questions
}

export default function GameSpotlightReveal({
  pool,
  dramas,
  bestScore,
  bestStreak,
  onFinishGame,
}: GameSpotlightRevealProps) {
  const isPageVisible = usePageVisible()

  const [filter, setFilter] = useState<RevealFilter>('mixed')
  const [sessionId, setSessionId] = useState(1)
  const hasPool = pool.length >= 4
  const hasDramas = dramas.length >= 4

  const questions = useMemo(
    () => buildSpotlightQuestions(filter, pool, dramas),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [sessionId, filter, hasPool, hasDramas]
  )

  const [roundIdx, setRoundIdx] = useState(0)
  const [score, setScore] = useState(0)
  const [streak, setStreak] = useState(0)
  const [maxStreak, setMaxStreak] = useState(0)
  const [potentialPts, setPotentialPts] = useState(MAX_POINTS)
  const [status, setStatus] = useState<'revealing' | 'correct' | 'wrong'>('revealing')
  const [pickedId, setPickedId] = useState<string | null>(null)
  const [lastEarned, setLastEarned] = useState<{ pts: number; sec: string } | null>(null)
  const [burstTick, setBurstTick] = useState(0)
  const [isCompleted, setIsCompleted] = useState(false)

  const elapsedMsRef = useRef(0)
  const lastFrameRef = useRef<number | null>(null)
  const imageWrapRef = useRef<HTMLDivElement>(null)
  const scrimRef = useRef<HTMLDivElement>(null)
  const barRef = useRef<HTMLDivElement>(null)
  const advanceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const recordedRef = useRef(false)

  const currentQuestion = questions[roundIdx] || null

  const applyClarification = useCallback((progress01: number) => {
    const clamped = Math.max(0, Math.min(1, progress01))
    // Keep blur under 20px for smooth GPU compositing (18px -> 0px)
    const blurPx = (1 - clamped) * 18
    const brightness = 0.42 + clamped * 0.58
    const scrimOpacity = Math.max(0, (1 - clamped) * 0.82)

    if (imageWrapRef.current) {
      imageWrapRef.current.style.filter = `blur(${blurPx.toFixed(2)}px) brightness(${brightness.toFixed(
        2
      )})`
    }
    if (scrimRef.current) {
      scrimRef.current.style.opacity = `${scrimOpacity.toFixed(2)}`
    }
    if (barRef.current) {
      barRef.current.style.transform = `scaleX(${Math.max(0, 1 - clamped)})`
    }
  }, [])

  const startNewGame = useCallback((nextFilter: RevealFilter = filter) => {
    if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
    recordedRef.current = false
    setFilter(nextFilter)
    setSessionId((s) => s + 1)
    setRoundIdx(0)
    setScore(0)
    setStreak(0)
    setMaxStreak(0)
    setPotentialPts(MAX_POINTS)
    elapsedMsRef.current = 0
    setStatus('revealing')
    setPickedId(null)
    setLastEarned(null)
    setIsCompleted(false)
  }, [filter])

  const advanceRound = useCallback(
    (finalScore: number, finalBestStreak: number) => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
      if (roundIdx + 1 >= questions.length) {
        setIsCompleted(true)
        if (!recordedRef.current) {
          recordedRef.current = true
          onFinishGame(finalScore, finalBestStreak)
        }
        return
      }
      elapsedMsRef.current = 0
      setPotentialPts(MAX_POINTS)
      setPickedId(null)
      setLastEarned(null)
      setStatus('revealing')
      setRoundIdx((r) => r + 1)
    },
    [onFinishGame, questions.length, roundIdx]
  )

  const handleGuess = useCallback(
    (choiceId: string) => {
      if (status !== 'revealing' || !currentQuestion) return
      setPickedId(choiceId)

      // Snap spotlight clear immediately
      applyClarification(1)

      const isCorrect = choiceId === currentQuestion.correctId
      const reactionSec = (elapsedMsRef.current / 1000).toFixed(1)

      let nextScore = score
      let nextMaxStreak = maxStreak

      if (isCorrect) {
        const ratio = Math.max(0, 1 - elapsedMsRef.current / REVEAL_DURATION_MS)
        const basePts = Math.round(MIN_POINTS + ratio * (MAX_POINTS - MIN_POINTS))
        const nextStreak = streak + 1
        nextMaxStreak = Math.max(maxStreak, nextStreak)
        const earned = Math.round(basePts * Math.min(1.5, 1 + (nextStreak - 1) * 0.1))

        nextScore = score + earned
        setScore(nextScore)
        setStreak(nextStreak)
        setMaxStreak(nextMaxStreak)
        setLastEarned({ pts: earned, sec: reactionSec })
        setStatus('correct')
        setBurstTick((t) => t + 1)
      } else {
        setStreak(0)
        setLastEarned({ pts: 0, sec: reactionSec })
        setStatus('wrong')
      }

      advanceTimerRef.current = setTimeout(() => {
        advanceRound(nextScore, nextMaxStreak)
      }, 1300)
    },
    [advanceRound, applyClarification, currentQuestion, maxStreak, score, status, streak]
  )

  // Continuous 10-second sharpening rAF loop (DOM-only per frame; throttled React updates)
  useEffect(() => {
    if (isCompleted || status !== 'revealing' || !currentQuestion) {
      lastFrameRef.current = null
      return
    }

    if (!isPageVisible) {
      lastFrameRef.current = null
      return
    }

    applyClarification(elapsedMsRef.current / REVEAL_DURATION_MS)

    let rafId: number
    let lastPtsDisplay = potentialPts

    const tick = (now: number) => {
      if (lastFrameRef.current === null) lastFrameRef.current = now
      const dt = Math.min(100, now - lastFrameRef.current)
      lastFrameRef.current = now

      elapsedMsRef.current = Math.min(REVEAL_DURATION_MS, elapsedMsRef.current + dt)
      const progress = elapsedMsRef.current / REVEAL_DURATION_MS
      applyClarification(progress)

      const currentPts = Math.round(
        MIN_POINTS + (1 - progress) * (MAX_POINTS - MIN_POINTS)
      )
      if (Math.abs(currentPts - lastPtsDisplay) >= 15 || currentPts === MIN_POINTS) {
        lastPtsDisplay = currentPts
        setPotentialPts(currentPts)
      }

      if (elapsedMsRef.current < REVEAL_DURATION_MS) {
        rafId = requestAnimationFrame(tick)
      }
    }

    rafId = requestAnimationFrame(tick)
    return () => {
      cancelAnimationFrame(rafId)
      lastFrameRef.current = null
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [applyClarification, currentQuestion, isCompleted, isPageVisible, status])

  // Keyboard shortcuts 1-4
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (isCompleted || !currentQuestion || status !== 'revealing') return
      const idx = ['1', '2', '3', '4'].indexOf(e.key)
      if (idx >= 0 && currentQuestion.choices[idx]) {
        e.preventDefault()
        handleGuess(currentQuestion.choices[idx].id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [currentQuestion, handleGuess, isCompleted, status])

  useEffect(() => {
    return () => {
      if (advanceTimerRef.current) clearTimeout(advanceTimerRef.current)
    }
  }, [])

  if (questions.length === 0 || !currentQuestion) {
    return (
      <div className="rounded-3xl border border-white/[0.08] bg-white/[0.03] p-12 text-center">
        <p className="text-sm font-semibold text-white/80">
          Preparing Spotlight Reveal deck...
        </p>
        <p className="text-xs text-white/45 mt-1">
          Requires at least 4 dramas or 4 characters indexed from your archive.
        </p>
      </div>
    )
  }

  if (isCompleted) {
    const isNewBest = score > 0 && score >= bestScore
    return (
      <div className="relative overflow-hidden rounded-[28px] border border-white/[0.1] bg-gradient-to-br from-[#12101d] via-[#0b0b12] to-[#170f1e] p-8 text-center max-w-xl mx-auto shadow-2xl">
        <ParticleBurst burstKey={isNewBest ? 99 : 0} palette="celebration" />
        <div className="mx-auto mb-4 flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-tr from-pink-500/25 to-amber-500/25 border border-pink-400/30 text-pink-300">
          <Trophy size={30} />
        </div>
        {isNewBest && (
          <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 border border-amber-400/40 px-3 py-0.5 text-[11px] font-bold text-amber-200 mb-3">
            <Sparkles size={11} /> New Spotlight High Score!
          </span>
        )}
        <h3 className="text-2xl font-extrabold tracking-tight text-white">Spotlight Complete</h3>
        <p className="text-xs text-white/50 mt-1">Fastest Eye • Archive Blur Challenge</p>

        <div className="mt-6 grid grid-cols-2 gap-3">
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">
              Final Score
            </p>
            <p className="mt-1 text-xl font-black text-white tabular-nums">{score}</p>
          </div>
          <div className="rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3">
            <p className="text-[10px] uppercase tracking-wider text-white/45 font-semibold">
              Best Streak
            </p>
            <p className="mt-1 text-xl font-black text-amber-300 tabular-nums">{maxStreak}x</p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => startNewGame(filter)}
          className="mt-6 inline-flex h-11 items-center gap-2 rounded-full bg-gradient-to-r from-rose-600 via-pink-600 to-purple-600 px-6 text-sm font-bold text-white border border-white/15 hover:brightness-110 active:scale-[0.97] transition-transform duration-150 cursor-pointer"
        >
          <RefreshCw size={15} />
          Play Again
        </button>
      </div>
    )
  }

  return (
    <div className="space-y-6">
      {/* ── HUD & MODE FILTER ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-white/[0.08] bg-white/[0.03] px-5 py-3.5">
        <div className="flex flex-wrap items-center gap-3">
          <div className="inline-flex rounded-full border border-white/10 bg-[#0b0b12] p-0.5">
            {(
              [
                { id: 'mixed', label: 'Mixed' },
                { id: 'characters', label: 'Characters' },
                { id: 'posters', label: 'Posters' },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => startNewGame(opt.id)}
                className={`rounded-full px-3 py-1 text-xs font-bold transition-colors cursor-pointer ${
                  filter === opt.id
                    ? 'bg-pink-500/30 text-pink-200'
                    : 'text-white/50 hover:text-white'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          <span className="text-xs font-bold text-white/75 tabular-nums">
            Round {roundIdx + 1}/{questions.length}
          </span>
        </div>

        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5 text-xs font-bold text-amber-300 tabular-nums">
            <Flame size={14} className={streak >= 2 ? 'text-amber-400' : 'text-white/30'} />
            <span>{streak}x</span>
          </div>
          <div className="text-sm font-extrabold text-white tabular-nums">
            Score: <span className="text-pink-300">{score}</span>
          </div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/30 bg-amber-500/15 px-3 py-1 text-xs font-bold text-amber-200 tabular-nums">
            <Zap size={12} className="text-amber-300" />
            {status === 'revealing'
              ? `+${potentialPts} pts`
              : status === 'correct'
              ? `Earned +${lastEarned?.pts ?? 0}`
              : '+0 pts'}
          </div>
          <span className="hidden sm:inline text-[11px] font-semibold text-white/45 tabular-nums">
            Best: {Math.max(bestScore, score)} (Streak {Math.max(bestStreak, maxStreak)}x)
          </span>
        </div>
      </div>

      {/* 10s Clarifying Progress Bar */}
      <div className="h-1.5 w-full overflow-hidden rounded-full bg-white/[0.08]">
        <div
          ref={barRef}
          style={{ transform: 'scaleX(1)', transformOrigin: 'left center' }}
          className="h-full w-full rounded-full bg-gradient-to-r from-amber-400 via-pink-500 to-purple-500"
        />
      </div>

      {/* ── STAGE: BLUR SPOTLIGHT CANVAS + 4 EARLY GUESS CHOICES ── */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        {/* Left: Spotlight Canvas */}
        <div className="lg:col-span-5 flex flex-col items-center">
          <div className="relative w-full max-w-[290px] aspect-[3/4] overflow-hidden rounded-[24px] border border-white/[0.14] bg-[#08080e] shadow-2xl">
            <ParticleBurst burstKey={burstTick} palette="emerald" />

            {/* Image with GPU-safe <=18px blur — key per round prevents 1-frame unblurred flash */}
            <div
              key={`spot-wrap-${sessionId}-${roundIdx}`}
              ref={imageWrapRef}
              style={{
                filter:
                  status === 'revealing'
                    ? 'blur(18px) brightness(0.42)'
                    : 'blur(0px) brightness(1)',
              }}
              className="relative h-full w-full"
            >
              <SafeImage
                key={`spot-img-${roundIdx}-${currentQuestion.correctId}`}
                src={currentQuestion.imageUrl}
                alt="Spotlight Reveal"
                size="w342"
                fill
                sizes="290px"
                className={`object-cover ${
                  currentQuestion.kind === 'character' ? 'object-top' : ''
                }`}
              />
            </div>

            {/* Dark Spotlight Vignette Scrim */}
            <div
              key={`spot-scrim-${sessionId}-${roundIdx}`}
              ref={scrimRef}
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                opacity: status === 'revealing' ? 0.82 : 0,
                background:
                  'radial-gradient(circle at 50% 42%, rgba(5,5,7,0.32) 15%, rgba(5,5,7,0.92) 80%)',
              }}
            />

            {/* Top Tag */}
            <div className="absolute top-3 left-3 right-3 flex items-center justify-between z-10">
              <span className="inline-flex items-center gap-1 rounded-full bg-black/75 border border-white/15 px-3 py-1 text-[10px] font-bold uppercase tracking-wider text-pink-200">
                <Eye size={11} />
                {currentQuestion.clueTag}
              </span>
            </div>

            {/* Feedback Banner on Answer */}
            {status !== 'revealing' && lastEarned && (
              <div className="absolute inset-x-3 bottom-3 z-20 rounded-2xl border border-white/15 bg-black/80 px-4 py-3 flex items-center justify-between">
                <div>
                  <p
                    className={`text-xs font-extrabold ${
                      status === 'correct' ? 'text-emerald-300' : 'text-rose-300'
                    }`}
                  >
                    {status === 'correct'
                      ? `Spot On in ${lastEarned.sec}s! (+${lastEarned.pts} pts)`
                      : 'Wrong Guess!'}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => advanceRound(score, maxStreak)}
                  className="inline-flex items-center gap-1 rounded-full bg-white/15 px-3 py-1 text-[11px] font-bold text-white hover:bg-white/25 cursor-pointer"
                >
                  Next <ArrowRight size={11} />
                </button>
              </div>
            )}
          </div>
        </div>

        {/* Right: 4 Fast Guess Buttons */}
        <div className="lg:col-span-7 space-y-3">
          <div className="mb-2">
            <h4 className="text-lg font-bold tracking-tight text-white">
              {currentQuestion.kind === 'character'
                ? 'Who is this character?'
                : 'Which drama poster is emerging?'}
            </h4>
            <p className="text-xs text-white/45">
              Guess early while it&apos;s still shrouded in darkness for up to 1,000 points!
            </p>
          </div>

          <div className="grid grid-cols-1 gap-2.5">
            {currentQuestion.choices.map((choice, idx) => {
              const isPicked = pickedId === choice.id
              const isAnswer = choice.id === currentQuestion.correctId
              const showOutcome = status !== 'revealing'

              let cls =
                'border-white/[0.1] bg-white/[0.04] hover:bg-white/[0.09] hover:border-pink-400/50'
              if (showOutcome) {
                if (isAnswer) {
                  cls = 'border-emerald-400 bg-emerald-500/15 ring-1 ring-emerald-400/50'
                } else if (isPicked) {
                  cls = 'border-rose-500 bg-rose-500/15 opacity-80'
                } else {
                  cls = 'border-white/[0.06] bg-white/[0.02] opacity-45'
                }
              }

              return (
                <button
                  key={choice.id}
                  type="button"
                  disabled={status !== 'revealing'}
                  onClick={() => handleGuess(choice.id)}
                  className={`flex items-center gap-3.5 rounded-2xl border px-4 py-3.5 text-left transition-transform duration-150 ease-[cubic-bezier(0.23,1,0.32,1)] active:scale-[0.98] cursor-pointer disabled:cursor-default ${cls}`}
                >
                  <span className="flex h-7 w-7 flex-shrink-0 items-center justify-center rounded-full border border-white/15 bg-black/50 text-xs font-bold text-white/80">
                    {idx + 1}
                  </span>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-bold text-white truncate">{choice.primary}</p>
                    <p className="text-xs text-white/50 truncate">{choice.secondary}</p>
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
