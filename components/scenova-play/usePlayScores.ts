'use client'

import { useState, useCallback } from 'react'
import type { PlayScores } from './types'

const SCORES_STORAGE_KEY = 'scenova_play_scores'

const DEFAULT_SCORES: PlayScores = {
  matchBestScore: 0,
  matchBestCombo: 0,
  matchGamesPlayed: 0,
  memoryBestTime4x3Sec: null,
  memoryBestMoves4x3: null,
  memoryBestTime4x4Sec: null,
  memoryBestMoves4x4: null,
  memoryGamesWon: 0,
  spotlightBestScore: 0,
  spotlightBestStreak: 0,
  spotlightGamesPlayed: 0,
  totalXp: 0,
}

function readScores(): PlayScores {
  if (typeof window === 'undefined') return DEFAULT_SCORES
  try {
    const raw = localStorage.getItem(SCORES_STORAGE_KEY)
    if (!raw) return DEFAULT_SCORES
    const parsed = JSON.parse(raw)
    return { ...DEFAULT_SCORES, ...parsed }
  } catch {
    return DEFAULT_SCORES
  }
}

function writeScores(scores: PlayScores) {
  if (typeof window === 'undefined') return
  try {
    localStorage.setItem(SCORES_STORAGE_KEY, JSON.stringify(scores))
  } catch {
    // Ignore quota limits
  }
}

export function usePlayScores() {
  const [scores, setScores] = useState<PlayScores>(() => readScores())

  const recordMatchResult = useCallback((score: number, maxCombo: number) => {
    setScores((prev) => {
      const next: PlayScores = {
        ...prev,
        matchBestScore: Math.max(prev.matchBestScore, score),
        matchBestCombo: Math.max(prev.matchBestCombo, maxCombo),
        matchGamesPlayed: prev.matchGamesPlayed + 1,
        totalXp: prev.totalXp + Math.max(10, Math.round(score / 10)),
      }
      writeScores(next)
      return next
    })
  }, [])

  const recordMemoryWin = useCallback(
    (grid: '4x3' | '4x4', elapsedSec: number, moves: number) => {
      setScores((prev) => {
        const next: PlayScores = {
          ...prev,
          memoryGamesWon: prev.memoryGamesWon + 1,
          totalXp: prev.totalXp + (grid === '4x4' ? 180 : 120),
          ...(grid === '4x3'
            ? {
                memoryBestTime4x3Sec:
                  prev.memoryBestTime4x3Sec === null
                    ? elapsedSec
                    : Math.min(prev.memoryBestTime4x3Sec, elapsedSec),
                memoryBestMoves4x3:
                  prev.memoryBestMoves4x3 === null
                    ? moves
                    : Math.min(prev.memoryBestMoves4x3, moves),
              }
            : {
                memoryBestTime4x4Sec:
                  prev.memoryBestTime4x4Sec === null
                    ? elapsedSec
                    : Math.min(prev.memoryBestTime4x4Sec, elapsedSec),
                memoryBestMoves4x4:
                  prev.memoryBestMoves4x4 === null
                    ? moves
                    : Math.min(prev.memoryBestMoves4x4, moves),
              }),
        }
        writeScores(next)
        return next
      })
    },
    []
  )

  const recordSpotlightResult = useCallback((score: number, bestStreak: number) => {
    setScores((prev) => {
      const next: PlayScores = {
        ...prev,
        spotlightBestScore: Math.max(prev.spotlightBestScore, score),
        spotlightBestStreak: Math.max(prev.spotlightBestStreak, bestStreak),
        spotlightGamesPlayed: prev.spotlightGamesPlayed + 1,
        totalXp: prev.totalXp + Math.max(15, Math.round(score / 12)),
      }
      writeScores(next)
      return next
    })
  }, [])

  const resetScores = useCallback(() => {
    writeScores(DEFAULT_SCORES)
    setScores(DEFAULT_SCORES)
  }, [])

  return {
    scores,
    recordMatchResult,
    recordMemoryWin,
    recordSpotlightResult,
    resetScores,
  }
}
