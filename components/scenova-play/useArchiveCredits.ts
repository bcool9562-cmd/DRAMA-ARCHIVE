'use client'

import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { getSavedDramasSync, type UserDrama } from '@/lib/supabase/archive'
import { resolveImageUrl } from '@/lib/image-utils'
import { usePageVisible } from './hooks'
import type { ArchiveScopeFilter, PlayCastMember, PlayCharacterEntry, PlayDrama } from './types'

const CREDITS_STORAGE_KEY = 'scenova_play_credits_v1'
const CREDITS_TTL_MS = 7 * 24 * 60 * 60 * 1000 // 7 days

interface StoredCreditsRecord {
  /** Timestamp stored cleanly for expiry checks */
  t: number
  /** Compact cast list: [id, name, originalName, character, profilePath, order] */
  c: [number, string, string, string, string, number][]
}

type CreditsStoragePayload = Record<string, StoredCreditsRecord>

function normalizePlayDrama(raw: UserDrama): PlayDrama | null {
  if (!raw || !raw.tmdb_id) return null
  const tmdbId = Number(raw.tmdb_id)
  if (!Number.isFinite(tmdbId) || tmdbId <= 0) return null
  return {
    dramaId: String(raw.drama_id || `tmdb-${tmdbId}`),
    tmdbId,
    title: raw.title || 'Untitled Drama',
    nativeTitle: raw.native_title || '',
    posterUrl: resolveImageUrl(raw.poster_url, 'w342'),
    country: raw.country || 'KR',
    releaseYear: Number(raw.release_year) || 0,
    totalEpisodes: Number(raw.total_episodes) || 0,
    rating: Number(raw.rating) || 0,
    status: raw.status || 'watchlist',
  }
}

function hydrateCast(rec: StoredCreditsRecord): PlayCastMember[] {
  return (rec.c || []).map(([id, name, originalName, character, profilePath, order]) => ({
    id,
    name,
    originalName,
    character,
    profilePath,
    order,
  }))
}

function serializeCast(cast: PlayCastMember[]): StoredCreditsRecord {
  return {
    t: Date.now(),
    c: cast.map((m) => [
      m.id,
      m.name,
      m.originalName || '',
      m.character || 'Featured Cast',
      m.profilePath,
      m.order ?? 0,
    ]),
  }
}

function readLocalCredits(): Record<number, PlayCastMember[]> {
  if (typeof window === 'undefined') return {}
  try {
    const raw = localStorage.getItem(CREDITS_STORAGE_KEY)
    if (!raw) return {}
    const parsed = JSON.parse(raw) as CreditsStoragePayload
    if (!parsed || typeof parsed !== 'object') return {}
    const now = Date.now()
    const map: Record<number, PlayCastMember[]> = {}
    for (const [k, rec] of Object.entries(parsed)) {
      const id = Number(k)
      if (!Number.isFinite(id) || !rec || !Array.isArray(rec.c)) continue
      if (now - (rec.t || 0) < CREDITS_TTL_MS) {
        map[id] = hydrateCast(rec)
      }
    }
    return map
  } catch {
    return {}
  }
}

function writeLocalCredits(map: Record<number, PlayCastMember[]>) {
  if (typeof window === 'undefined') return
  try {
    const payload: CreditsStoragePayload = {}
    for (const [k, cast] of Object.entries(map)) {
      if (Array.isArray(cast)) {
        payload[k] = serializeCast(cast)
      }
    }
    localStorage.setItem(CREDITS_STORAGE_KEY, JSON.stringify(payload))
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function useArchiveCredits() {
  const isPageVisible = usePageVisible()

  // Step 1: Strictly READ-ONLY archive initialization from synchronous cache
  const [dramas, setDramas] = useState<PlayDrama[]>(() => {
    const raw = getSavedDramasSync()
    const seen = new Set<number>()
    const list: PlayDrama[] = []
    for (const r of raw) {
      const item = normalizePlayDrama(r)
      if (item && !seen.has(item.tmdbId)) {
        seen.add(item.tmdbId)
        list.push(item)
      }
    }
    return list
  })

  const [archiveLoading, setArchiveLoading] = useState<boolean>(dramas.length === 0)
  const [creditsMap, setCreditsMap] = useState<Record<number, PlayCastMember[]>>(() =>
    readLocalCredits()
  )
  const [loadingDramaIds, setLoadingDramaIds] = useState<Record<number, boolean>>({})

  const creditsRef = useRef<Record<number, PlayCastMember[]>>(creditsMap)
  useEffect(() => {
    creditsRef.current = creditsMap
  }, [creditsMap])

  const isVisibleRef = useRef<boolean>(isPageVisible)
  useEffect(() => {
    isVisibleRef.current = isPageVisible
  }, [isPageVisible])

  const dramaSignature = useMemo(
    () => dramas.map((d) => `${d.tmdbId}:${d.status}`).join(','),
    [dramas]
  )

  // Step 2: Strictly READ-ONLY GET /api/archive refresh (never mutates scenova_archive_v1 or Supabase)
  useEffect(() => {
    let cancelled = false
    fetch('/api/archive', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !Array.isArray(data)) return
        const seen = new Set<number>()
        const nextList: PlayDrama[] = []
        for (const r of data as UserDrama[]) {
          const item = normalizePlayDrama(r)
          if (item && !seen.has(item.tmdbId)) {
            seen.add(item.tmdbId)
            nextList.push(item)
          }
        }
        if (nextList.length > 0) {
          const nextSig = nextList.map((d) => `${d.tmdbId}:${d.status}`).join(',')
          setDramas((prev) => {
            const prevSig = prev.map((d) => `${d.tmdbId}:${d.status}`).join(',')
            return prevSig === nextSig ? prev : nextList
          })
        }
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setArchiveLoading(false)
      })

    return () => {
      cancelled = true
    }
  }, [])

  // Step 3: Priority single-drama credits loader (when user clicks or hovers a card on the 3D ring)
  const inflightIdsRef = useRef<Set<number>>(new Set())

  const prioritizeDrama = useCallback(async (tmdbId: number) => {
    if (!tmdbId || creditsRef.current[tmdbId] !== undefined || inflightIdsRef.current.has(tmdbId)) {
      return
    }
    inflightIdsRef.current.add(tmdbId)
    setLoadingDramaIds((prev) => ({ ...prev, [tmdbId]: true }))

    try {
      const res = await fetch(`/play/api/credits?ids=${tmdbId}`)
      if (!res.ok) return
      const json = (await res.json()) as { credits?: Record<number, PlayCastMember[]> }
      if (json?.credits && json.credits[tmdbId]) {
        const nextMap = { ...creditsRef.current, [tmdbId]: json.credits[tmdbId] }
        creditsRef.current = nextMap
        setCreditsMap(nextMap)
        writeLocalCredits(nextMap)
      }
    } catch {
      // Fail gracefully
    } finally {
      inflightIdsRef.current.delete(tmdbId)
      setLoadingDramaIds((prev) => {
        const copy = { ...prev }
        delete copy[tmdbId]
        return copy
      })
    }
  }, [])

  // Step 4: Smooth background indexer for all dramas in the archive (batches of 8, pauses when tab hidden)
  useEffect(() => {
    if (dramas.length === 0) return

    let cancelled = false

    // Interleave watching + initial watchlist + initial finished first so every Arcade filter is ready fast
    const watching = dramas.filter((d) => d.status === 'watching')
    const watchlist = dramas.filter((d) => d.status === 'watchlist')
    const finished = dramas.filter((d) => d.status === 'finished')
    const ordered = [
      ...watching,
      ...watchlist.slice(0, 6),
      ...finished.slice(0, 12),
      ...watchlist.slice(6),
      ...finished.slice(12),
    ]

    async function runIndexer() {
      const BATCH_SIZE = 8
      const pending = ordered
        .map((d) => d.tmdbId)
        .filter((id) => creditsRef.current[id] === undefined)

      for (let i = 0; i < pending.length; i += BATCH_SIZE) {
        if (cancelled) return

        // Pause background fetching if tab is hidden
        while (!isVisibleRef.current && !cancelled) {
          await new Promise((r) => setTimeout(r, 500))
        }
        if (cancelled) return

        const batch = pending
          .slice(i, i + BATCH_SIZE)
          .filter((id) => creditsRef.current[id] === undefined && !inflightIdsRef.current.has(id))

        if (batch.length === 0) continue
        batch.forEach((id) => inflightIdsRef.current.add(id))

        try {
          const res = await fetch(`/play/api/credits?ids=${batch.join(',')}`)
          if (res.ok) {
            const json = (await res.json()) as { credits?: Record<number, PlayCastMember[]> }
            if (json?.credits && Object.keys(json.credits).length > 0) {
              const nextMap = { ...creditsRef.current }
              for (const [idStr, cast] of Object.entries(json.credits)) {
                nextMap[Number(idStr)] = cast
              }
              creditsRef.current = nextMap
              writeLocalCredits(nextMap)
              if (!cancelled) {
                setCreditsMap(nextMap)
              }
            }
          }
        } catch {
          // Continue to next batch cleanly
        } finally {
          batch.forEach((id) => inflightIdsRef.current.delete(id))
        }

        // Gentle pacing to keep TMDB happy and main thread completely smooth
        await new Promise((r) => setTimeout(r, 80))
      }
    }

    runIndexer()
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dramaSignature])

  // Build flat searchable character pool for Mode B mini-games
  const getCharacterPool = useCallback(
    (scope: ArchiveScopeFilter = 'all'): PlayCharacterEntry[] => {
      const entries: PlayCharacterEntry[] = []
      const filteredDramas = dramas.filter((d) => {
        if (scope === 'active') return d.status === 'watching' || d.status === 'watchlist'
        if (scope === 'finished') return d.status === 'finished'
        return true
      })

      for (const drama of filteredDramas) {
        const cast = creditsMap[drama.tmdbId]
        if (!Array.isArray(cast) || cast.length === 0) continue
        for (const member of cast) {
          if (!member.profilePath) continue
          entries.push({
            key: `${drama.tmdbId}-${member.id}`,
            personId: member.id,
            actorName: member.name,
            originalActorName: member.originalName,
            characterName: member.character || member.name,
            profileUrl: resolveImageUrl(member.profilePath, 'w342'),
            order: member.order,
            drama,
          })
        }
      }
      return entries
    },
    [dramas, creditsMap]
  )

  const indexedDramasCount = useMemo(
    () => dramas.filter((d) => creditsMap[d.tmdbId] !== undefined).length,
    [dramas, creditsMap]
  )

  const totalCharactersCount = useMemo(
    () =>
      dramas.reduce((acc, d) => {
        const c = creditsMap[d.tmdbId]
        return acc + (Array.isArray(c) ? c.length : 0)
      }, 0),
    [dramas, creditsMap]
  )

  return {
    dramas,
    archiveLoading,
    creditsMap,
    loadingDramaIds,
    prioritizeDrama,
    getCharacterPool,
    indexedDramasCount,
    totalCharactersCount,
  }
}
