import { NextRequest, NextResponse } from 'next/server'
import { tmdbFetch, type TmdbCastMember } from '@/lib/tmdb'

export interface PlayCastMember {
  id: number
  name: string
  originalName?: string
  character: string
  profilePath: string
  order: number
}

interface CacheEntry {
  cast: PlayCastMember[]
  ts: number
}

const serverCreditsCache = new Map<number, CacheEntry>()
const CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24 hours
const MAX_CACHE_ENTRIES = 1200

function setCache(tmdbId: number, cast: PlayCastMember[]) {
  if (serverCreditsCache.size >= MAX_CACHE_ENTRIES) {
    const firstKey = serverCreditsCache.keys().next().value
    if (firstKey !== undefined) serverCreditsCache.delete(firstKey)
  }
  serverCreditsCache.set(tmdbId, { cast, ts: Date.now() })
}

async function fetchSingleCredits(tmdbId: number): Promise<PlayCastMember[] | null> {
  const existing = serverCreditsCache.get(tmdbId)
  if (existing && Date.now() - existing.ts < CACHE_TTL_MS) {
    return existing.cast
  }

  let res = await tmdbFetch<{ id?: number; cast?: TmdbCastMember[] }>(`/tv/${tmdbId}/credits`, {
    language: 'en-US',
  })

  if (!res || !Array.isArray(res.cast) || res.cast.length === 0) {
    const movieRes = await tmdbFetch<{ id?: number; cast?: TmdbCastMember[] }>(
      `/movie/${tmdbId}/credits`,
      { language: 'en-US' }
    )
    if (movieRes && Array.isArray(movieRes.cast)) {
      res = movieRes
    }
  }

  if (!res) return null

  const seenPersonIds = new Set<number>()
  const cleaned: PlayCastMember[] = []

  const sorted = [...(res.cast ?? [])]
    .filter((c) => Boolean(c && c.profile_path && c.name))
    .sort((a, b) => (a.order ?? 999) - (b.order ?? 999))

  for (const member of sorted) {
    if (seenPersonIds.has(member.id)) continue
    seenPersonIds.add(member.id)
    cleaned.push({
      id: member.id,
      name: member.name,
      originalName:
        member.original_name && member.original_name !== member.name ? member.original_name : '',
      character: (member.character || '').replace(/\s+/g, ' ').trim() || 'Featured Cast',
      profilePath: member.profile_path as string,
      order: typeof member.order === 'number' ? member.order : cleaned.length,
    })
    if (cleaned.length >= 8) break
  }

  setCache(tmdbId, cleaned)
  return cleaned
}

export async function GET(req: NextRequest) {
  const rawIds = req.nextUrl.searchParams.get('ids') || req.nextUrl.searchParams.get('id') || ''
  const ids = Array.from(
    new Set(
      rawIds
        .split(',')
        .map((s) => parseInt(s.trim(), 10))
        .filter((n) => Number.isFinite(n) && n > 0)
    )
  ).slice(0, 10)

  if (ids.length === 0) {
    return NextResponse.json({ error: 'Missing valid TMDB id(s)' }, { status: 400 })
  }

  const results = await Promise.all(
    ids.map(async (tmdbId) => {
      const cast = await fetchSingleCredits(tmdbId)
      return { tmdbId, cast }
    })
  )

  const credits: Record<number, PlayCastMember[]> = {}
  const failedIds: number[] = []

  for (const { tmdbId, cast } of results) {
    if (cast === null) {
      failedIds.push(tmdbId)
    } else {
      credits[tmdbId] = cast
    }
  }

  return new NextResponse(JSON.stringify({ credits, failedIds }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
    },
  })
}
