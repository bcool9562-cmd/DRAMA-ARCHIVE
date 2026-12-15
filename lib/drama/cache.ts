import type { Drama } from '@/lib/tmdb'

/** Global client-side Drama detail cache shared across cards, hover prefetcher, and NavStackModal. */
export const dramaDetailCache = new Map<number, Drama>()

const inFlightDetailFetches = new Map<number, Promise<Drama | null>>()
const prefetchTimers = new Map<number, ReturnType<typeof setTimeout>>()

export function getCachedDramaDetail(tmdbId: number): Drama | undefined {
  return dramaDetailCache.get(tmdbId)
}

export function setCachedDramaDetail(tmdbId: number, drama: Drama): void {
  dramaDetailCache.set(tmdbId, drama)
}

export function isDramaDetailComplete(drama?: Drama | null): boolean {
  if (!drama || !drama.title) return false
  return Boolean(
    (drama.cast && drama.cast.length > 0) ||
    (drama.genres && drama.genres.length > 0) ||
    drama.synopsis
  )
}

/**
 * Fetch and cache full Drama details, deduplicating concurrent requests for the same tmdbId.
 */
export async function fetchDramaDetailCached(tmdbId: number): Promise<Drama | null> {
  if (!tmdbId || Number.isNaN(tmdbId)) return null

  const cached = dramaDetailCache.get(tmdbId)
  if (cached && isDramaDetailComplete(cached)) {
    return cached
  }

  const existing = inFlightDetailFetches.get(tmdbId)
  if (existing) {
    return existing
  }

  const promise = fetch(`/api/drama/${tmdbId}`)
    .then(async (res) => {
      if (!res.ok) return null
      const data = (await res.json()) as Drama | null
      if (data && data.title) {
        dramaDetailCache.set(tmdbId, data)
        return data
      }
      return null
    })
    .catch(() => null)
    .finally(() => {
      inFlightDetailFetches.delete(tmdbId)
    })

  inFlightDetailFetches.set(tmdbId, promise)
  return promise
}

/**
 * Debounced card-hover prefetcher (default 120ms) so clicking a hovered drama renders complete details instantly.
 */
export function schedulePrefetchDrama(tmdbId?: number | null, delayMs = 120): void {
  if (!tmdbId || Number.isNaN(tmdbId) || typeof window === 'undefined') return
  const cached = dramaDetailCache.get(tmdbId)
  if ((cached && isDramaDetailComplete(cached)) || inFlightDetailFetches.has(tmdbId)) {
    return
  }
  if (prefetchTimers.has(tmdbId)) return

  const timer = setTimeout(() => {
    prefetchTimers.delete(tmdbId)
    void fetchDramaDetailCached(tmdbId)
  }, delayMs)
  prefetchTimers.set(tmdbId, timer)
}

export function cancelPrefetchDrama(tmdbId?: number | null): void {
  if (!tmdbId) return
  const timer = prefetchTimers.get(tmdbId)
  if (timer) {
    clearTimeout(timer)
    prefetchTimers.delete(tmdbId)
  }
}
