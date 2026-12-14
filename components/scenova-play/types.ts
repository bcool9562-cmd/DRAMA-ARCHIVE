import type { DramaStatus } from '@/lib/supabase/archive'

export interface PlayCastMember {
  id: number
  name: string
  originalName?: string
  character: string
  profilePath: string
  order: number
}

export interface PlayDrama {
  dramaId: string
  tmdbId: number
  title: string
  nativeTitle: string
  posterUrl: string
  country: string
  releaseYear: number
  totalEpisodes: number
  rating: number
  status: DramaStatus
}

export interface PlayCharacterEntry {
  key: string
  personId: number
  actorName: string
  originalActorName?: string
  characterName: string
  profileUrl: string
  order: number
  drama: PlayDrama
}

export interface PlayScores {
  matchBestScore: number
  matchBestCombo: number
  matchGamesPlayed: number
  memoryBestTime4x3Sec: number | null
  memoryBestMoves4x3: number | null
  memoryBestTime4x4Sec: number | null
  memoryBestMoves4x4: number | null
  memoryGamesWon: number
  spotlightBestScore: number
  spotlightBestStreak: number
  spotlightGamesPlayed: number
  totalXp: number
}

export type PlayMainMode = 'stage' | 'arcade'
export type ArcadeGameId = 'match' | 'memory' | 'spotlight'
export type ArchiveScopeFilter = 'all' | 'active' | 'finished'
