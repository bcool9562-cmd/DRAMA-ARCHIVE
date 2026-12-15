import type { UserDrama } from '@/lib/supabase/archive'

export type AiringAlertRecord = UserDrama & {
  alert_type?: 'episode' | 'premiere'
  backdrop_url?: string | null
  poster?: string | null
  backdrop?: string | null
  logo_url?: string | null
  network?: string | null
  network_logo_url?: string | null
}

interface AiringStoreEntry {
  data: AiringAlertRecord[]
  ts: number
  sig: string
}

const SESSION_KEY = 'scenova_airing_swr_v1'
const LEGACY_LOCAL_KEY = 'scenova_airing_cache'
const FRESH_MS = 3 * 60 * 1000
const MAX_STALE_MS = 30 * 60 * 1000
const EXCLUDED_AIRING_STATUS = new Set(['completed', 'ended', 'canceled', 'cancelled'])

let memoryEntry: AiringStoreEntry | null = null
let lastNetworkSig: string | null = null
const inFlightRequests = new Map<string, Promise<AiringAlertRecord[]>>()
const listeners = new Set<(alerts: AiringAlertRecord[]) => void>()

function getDramaKey(d: { tmdb_id?: number; drama_id?: string | number }): string {
  return String(d.tmdb_id || d.drama_id || '')
}

export function computeAiringSignature(savedDramas: UserDrama[]): string {
  return savedDramas
    .filter((d) => d.status === 'watching' || d.status === 'watchlist')
    .map((d) => {
      const id = getDramaKey(d)
      return `${id}:${d.status}:${d.airing_status || ''}:${d.next_episode_date || ''}:${d.first_air_date || ''}`
    })
    .sort()
    .join('|')
}

export function filterAlertsToSaved(
  alerts: AiringAlertRecord[],
  savedDramas: UserDrama[]
): AiringAlertRecord[] {
  const watchingById = new Map<string, UserDrama>()
  const watchlistById = new Map<string, UserDrama>()

  for (const d of savedDramas) {
    const id = getDramaKey(d)
    if (!id) continue
    if (d.status === 'watching') watchingById.set(id, d)
    else if (d.status === 'watchlist') watchlistById.set(id, d)
  }

  return alerts.filter((alert) => {
    const id = getDramaKey(alert)
    if (!id) return false
    const airingStatus = String(alert.airing_status || '').toLowerCase()
    if (EXCLUDED_AIRING_STATUS.has(airingStatus)) return false
    if (alert.status === 'watching') return watchingById.has(id)
    if (alert.status === 'watchlist') return watchlistById.has(id)
    return false
  })
}

export function splitAlertsForNotifications(
  alerts: AiringAlertRecord[],
  savedDramas: UserDrama[]
): { nextEpisodes: AiringAlertRecord[]; upcomingPremieres: AiringAlertRecord[] } {
  const activeWatchingIds = new Set(
    savedDramas.filter((d) => d.status === 'watching').map((d) => getDramaKey(d))
  )
  const activeWatchlistIds = new Set(
    savedDramas.filter((d) => d.status === 'watchlist').map((d) => getDramaKey(d))
  )

  const nextEpisodes = alerts.filter(
    (d) =>
      d.status === 'watching' &&
      d.alert_type !== 'premiere' &&
      activeWatchingIds.has(getDramaKey(d))
  )
  const upcomingPremieres = alerts.filter(
    (d) =>
      d.status === 'watchlist' &&
      d.alert_type !== 'episode' &&
      activeWatchlistIds.has(getDramaKey(d))
  )

  return { nextEpisodes, upcomingPremieres }
}

function readStoredEntry(): AiringStoreEntry | null {
  if (memoryEntry) return memoryEntry
  if (typeof window === 'undefined') return null

  try {
    const sessionRaw = sessionStorage.getItem(SESSION_KEY)
    if (sessionRaw) {
      const parsed = JSON.parse(sessionRaw) as Partial<AiringStoreEntry>
      if (Array.isArray(parsed.data) && typeof parsed.ts === 'number') {
        if (Date.now() - parsed.ts <= MAX_STALE_MS) {
          memoryEntry = {
            data: parsed.data,
            ts: parsed.ts,
            sig: typeof parsed.sig === 'string' ? parsed.sig : '',
          }
          return memoryEntry
        }
      }
    }
  } catch {
    // ignore storage errors
  }

  try {
    const legacyRaw = localStorage.getItem(LEGACY_LOCAL_KEY)
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw)
      if (Array.isArray(parsed)) {
        memoryEntry = {
          data: parsed,
          ts: Date.now() - FRESH_MS, // trigger background SWR refresh once
          sig: '',
        }
        return memoryEntry
      }
    }
  } catch {
    // ignore storage errors
  }

  return null
}

function writeStoredEntry(data: AiringAlertRecord[], sig: string) {
  memoryEntry = { data, ts: Date.now(), sig }
  if (typeof window !== 'undefined') {
    try {
      sessionStorage.setItem(SESSION_KEY, JSON.stringify(memoryEntry))
    } catch {
      // ignore
    }
    try {
      localStorage.setItem(LEGACY_LOCAL_KEY, JSON.stringify(data))
    } catch {
      // ignore
    }
  }
  for (const listener of listeners) {
    listener(data)
  }
}

export function subscribeAiringAlerts(
  listener: (alerts: AiringAlertRecord[]) => void
): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/**
 * Synchronous 0ms cache lookup strictly filtered against the user's current Watchlist & Watching lists.
 */
export function getCachedAiringAlertsSync(savedDramas: UserDrama[]): {
  alerts: AiringAlertRecord[]
  hasCache: boolean
  isFresh: boolean
  sigMatch: boolean
} {
  const hasActive = savedDramas.some(
    (d) => d.status === 'watching' || d.status === 'watchlist'
  )
  if (!hasActive) {
    return { alerts: [], hasCache: true, isFresh: true, sigMatch: true }
  }

  const entry = readStoredEntry()
  if (!entry) {
    return { alerts: [], hasCache: false, isFresh: false, sigMatch: false }
  }

  const currentSig = computeAiringSignature(savedDramas)
  const filtered = filterAlertsToSaved(entry.data, savedDramas)
  const sigMatch = Boolean(entry.sig && entry.sig === currentSig)
  const isFresh = sigMatch && Date.now() - entry.ts < FRESH_MS

  return {
    alerts: filtered,
    hasCache: true,
    isFresh,
    sigMatch,
  }
}

/**
 * Stale-while-revalidate fetcher shared across AppShell, ReleaseRadarCard, NotificationSheet, and TopNavbar.
 */
export async function ensureAiringAlerts(
  savedDramas: UserDrama[],
  options: { force?: boolean } = {}
): Promise<AiringAlertRecord[]> {
  const activeDramas = savedDramas.filter(
    (d) => d.status === 'watching' || d.status === 'watchlist'
  )

  if (activeDramas.length === 0) {
    memoryEntry = { data: [], ts: Date.now(), sig: '' }
    if (typeof window !== 'undefined') {
      try {
        sessionStorage.removeItem(SESSION_KEY)
        localStorage.removeItem(LEGACY_LOCAL_KEY)
      } catch {
        // ignore
      }
    }
    for (const listener of listeners) {
      listener([])
    }
    return []
  }

  const sig = computeAiringSignature(activeDramas)
  const existing = readStoredEntry()
  if (
    !options.force &&
    existing &&
    existing.sig === sig &&
    Date.now() - existing.ts < FRESH_MS
  ) {
    return filterAlertsToSaved(existing.data, activeDramas)
  }

  const pending = inFlightRequests.get(sig)
  if (pending) {
    return pending
  }

  // Use Edge-cached GET on initial load; POST directly on archive mutation so added/moved shows appear immediately.
  const shouldPostLive =
    Boolean(options.force) || (lastNetworkSig !== null && lastNetworkSig !== sig)

  const request = (async () => {
    try {
      const res = shouldPostLive
        ? await fetch('/api/airing', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ dramas: activeDramas, includeWatchlistAiring: true }),
          })
        : await fetch('/api/airing?includeWatchlistAiring=1')

      if (!res.ok) {
        return existing ? filterAlertsToSaved(existing.data, activeDramas) : []
      }

      const raw = await res.json()
      const alerts: AiringAlertRecord[] = Array.isArray(raw) ? raw : []
      lastNetworkSig = sig
      writeStoredEntry(alerts, sig)
      return filterAlertsToSaved(alerts, activeDramas)
    } catch {
      return existing ? filterAlertsToSaved(existing.data, activeDramas) : []
    } finally {
      inFlightRequests.delete(sig)
    }
  })()

  inFlightRequests.set(sig, request)
  return request
}
