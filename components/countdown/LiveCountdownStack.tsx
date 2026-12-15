'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { Plus } from 'lucide-react'
import type { Drama } from '@/lib/tmdb'
import { addDrama, type UserDrama } from '@/lib/supabase/archive'
import { getProxyImageUrl, resolveImageUrl } from '@/lib/image-utils'
import { haptic } from '@/lib/haptics'
import type { DiscoverData } from '@/components/tabs/SearchTab'

type AiringAlertRecord = UserDrama & {
  backdrop_url?: string | null
  poster?: string | null
  backdrop?: string | null
}

interface CountdownBannerItem {
  key: string
  tmdbId: number
  title: string
  kind: 'episode' | 'premiere' | 'continue'
  source: 'personal' | 'discover' | 'fallback'
  episodeNumber?: number
  targetMs: number | null
  backdropPathOrUrl: string
  posterPathOrUrl: string
  discoverDrama?: Drama
}

interface LiveCountdownStackProps {
  userDramas: UserDrama[]
  discoverData: DiscoverData | null
  onOpenDrama: (id: number, preview?: Drama) => void
}

const EXCLUDED_AIRING_STATUS = new Set(['completed', 'ended', 'canceled', 'cancelled'])

function getTodaySeoulStr(): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Seoul',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(new Date())
  } catch {
    return new Date().toISOString().slice(0, 10)
  }
}

function parseReleaseTimestamp(dateStr?: string | null): number | null {
  if (!dateStr || typeof dateStr !== 'string') return null
  const trimmed = dateStr.trim()
  if (!trimmed) return null

  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    const ms = new Date(`${trimmed}T21:00:00+09:00`).getTime()
    return Number.isNaN(ms) ? null : ms
  }

  const ms = new Date(trimmed).getTime()
  return Number.isNaN(ms) ? null : ms
}

function readCachedAiringAlerts(userDramas: UserDrama[]): AiringAlertRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw = localStorage.getItem('scenova_airing_cache')
    if (!raw) return []
    const parsed = JSON.parse(raw)
    if (!Array.isArray(parsed)) return []

    const activeIds = new Set(
      userDramas
        .filter((d) => d.status === 'watching' || d.status === 'watchlist')
        .map((d) => String(d.tmdb_id || d.drama_id))
    )
    return parsed.filter((p) => activeIds.has(String(p.tmdb_id || p.drama_id)))
  } catch {
    return []
  }
}

function splitCountdown(targetMs: number, nowMs: number) {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000))
  const days = Math.floor(diffSec / 86400)
  const hours = Math.floor((diffSec % 86400) / 3600)
  const minutes = Math.floor((diffSec % 3600) / 60)
  const seconds = diffSec % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return [
    { value: pad(days), label: 'DAYS' },
    { value: pad(hours), label: 'HOURS' },
    { value: pad(minutes), label: 'MINUTES' },
    { value: pad(seconds), label: 'SECONDS' },
  ]
}

export default function LiveCountdownStack({
  userDramas,
  discoverData,
  onOpenDrama,
}: LiveCountdownStackProps) {
  const [airingAlerts, setAiringAlerts] = useState<AiringAlertRecord[]>(() =>
    readCachedAiringAlerts(userDramas)
  )
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [page, setPage] = useState(0)
  const [resolvedMedia, setResolvedMedia] = useState<
    Record<number, { backdropUrl: string; posterUrl: string }>
  >({})
  const fetchedMediaRef = useRef<Set<number>>(new Set())

  // Keep airing alerts synced whenever active Watchlist or Watching dramas change
  const activeSignature = useMemo(
    () =>
      userDramas
        .filter((d) => d.status === 'watching' || d.status === 'watchlist')
        .map((d) => `${d.tmdb_id}:${d.status}:${d.next_episode_date || ''}:${d.first_air_date || ''}`)
        .sort()
        .join('|'),
    [userDramas]
  )

  useEffect(() => {
    const active = userDramas.filter((d) => d.status === 'watching' || d.status === 'watchlist')
    if (active.length === 0) {
      setAiringAlerts([])
      return
    }

    // Filter existing state immediately on optimistic removal/status change
    setAiringAlerts((prev) => {
      const validKeys = new Set(active.map((d) => `${d.status}:${d.tmdb_id || d.drama_id}`))
      return prev.filter((a) => validKeys.has(`${a.status}:${a.tmdb_id || a.drama_id}`))
    })

    let cancelled = false
    fetch('/api/airing', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled || !Array.isArray(data)) return
        setAiringAlerts(data)
        try {
          localStorage.setItem('scenova_airing_cache', JSON.stringify(data))
        } catch {
          // ignore
        }
      })
      .catch(() => {})

    return () => {
      cancelled = true
    }
  }, [activeSignature])

  // Real-time 1-second tick, paused cleanly when browser tab is hidden
  useEffect(() => {
    let intervalId: ReturnType<typeof setInterval> | null = null

    const startTick = () => {
      if (intervalId) return
      setNowMs(Date.now())
      intervalId = setInterval(() => setNowMs(Date.now()), 1000)
    }

    const stopTick = () => {
      if (intervalId) {
        clearInterval(intervalId)
        intervalId = null
      }
    }

    const onVisibility = () => {
      if (document.visibilityState === 'hidden') stopTick()
      else startTick()
    }

    if (typeof document === 'undefined' || document.visibilityState !== 'hidden') {
      startTick()
    }
    document.addEventListener('visibilitychange', onVisibility)

    return () => {
      stopTick()
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  // Discover media lookup helper by tmdbId
  const discoverById = useMemo(() => {
    const map = new Map<number, Drama>()
    if (!discoverData) return map
    const pools = [
      ...(discoverData.hero || []),
      ...(discoverData.talkOfTheTown || []),
      ...(discoverData.rows?.flatMap((r) => r.dramas) || []),
    ]
    for (const d of pools) {
      if (d?.tmdbId && !map.has(d.tmdbId)) {
        map.set(d.tmdbId, d)
      }
    }
    return map
  }, [discoverData])

  // Priority 1: Personal Watchlist & Watching countdowns strictly in the future
  const personalCountdowns = useMemo(() => {
    const currentNow = Date.now()
    const items: CountdownBannerItem[] = []
    const seenTmdb = new Set<number>()

    const activeWatchlistMap = new Map<number, UserDrama>()
    const activeWatchingMap = new Map<number, UserDrama>()
    for (const d of userDramas) {
      const id = Number(d.tmdb_id || d.drama_id)
      if (!id) continue
      if (d.status === 'watchlist') activeWatchlistMap.set(id, d)
      else if (d.status === 'watching') activeWatchingMap.set(id, d)
    }

    const pushCandidate = (rec: AiringAlertRecord, isVerifiedAlert: boolean) => {
      const tmdbId = Number(rec.tmdb_id || rec.drama_id)
      if (!tmdbId || seenTmdb.has(tmdbId)) return

      const status = String(rec.airing_status || '').toLowerCase()
      if (EXCLUDED_AIRING_STATUS.has(status)) return

      if (rec.status === 'watching') {
        if (!activeWatchingMap.has(tmdbId)) return
        // Exclude completed episode counters unless verified live episode exists
        const epNum = Number(rec.next_episode_number || rec.watched_episodes || 0) || 1
        if (!isVerifiedAlert && rec.total_episodes > 0 && epNum > rec.total_episodes) return

        const targetMs = parseReleaseTimestamp(rec.next_episode_date)
        if (!targetMs || targetMs <= currentNow) return

        const disc = discoverById.get(tmdbId)
        seenTmdb.add(tmdbId)
        items.push({
          key: `personal-ep-${tmdbId}`,
          tmdbId,
          title: rec.title,
          kind: 'episode',
          source: 'personal',
          episodeNumber: rec.next_episode_number || (rec.watched_episodes ? rec.watched_episodes + 1 : 1),
          targetMs,
          backdropPathOrUrl:
            resolvedMedia[tmdbId]?.backdropUrl ||
            rec.backdrop_url ||
            rec.backdrop ||
            disc?.backdropUrl ||
            '',
          posterPathOrUrl:
            resolvedMedia[tmdbId]?.posterUrl ||
            rec.poster_url ||
            rec.poster ||
            disc?.posterUrl ||
            '',
          discoverDrama: disc,
        })
      } else if (rec.status === 'watchlist') {
        if (!activeWatchlistMap.has(tmdbId)) return
        const targetMs = parseReleaseTimestamp(rec.first_air_date)
        if (!targetMs || targetMs <= currentNow) return

        const disc = discoverById.get(tmdbId)
        seenTmdb.add(tmdbId)
        items.push({
          key: `personal-prem-${tmdbId}`,
          tmdbId,
          title: rec.title,
          kind: 'premiere',
          source: 'personal',
          targetMs,
          backdropPathOrUrl:
            resolvedMedia[tmdbId]?.backdropUrl ||
            rec.backdrop_url ||
            rec.backdrop ||
            disc?.backdropUrl ||
            '',
          posterPathOrUrl:
            resolvedMedia[tmdbId]?.posterUrl ||
            rec.poster_url ||
            rec.poster ||
            disc?.posterUrl ||
            '',
          discoverDrama: disc,
        })
      }
    }

    // Prefer TMDB-verified /api/airing entries first
    for (const alert of airingAlerts) {
      pushCandidate(alert, true)
    }

    // Include recently-added Watchlist items immediately before /api/airing roundtrip finishes
    for (const d of userDramas) {
      if (d.status === 'watchlist' || d.status === 'watching') {
        pushCandidate(d, false)
      }
    }

    items.sort((a, b) => (a.targetMs || 0) - (b.targetMs || 0))
    return items
  }, [airingAlerts, userDramas, discoverById, resolvedMedia])

  // Priority 2: Smart backfill from /api/discover upcoming scripted East Asian dramas
  const backfillCountdowns = useMemo(() => {
    const todayStr = getTodaySeoulStr()
    const currentNow = Date.now()
    const excludedIds = new Set<number>()
    for (const p of personalCountdowns) excludedIds.add(p.tmdbId)
    for (const d of userDramas) {
      if (d.status === 'finished') {
        const id = Number(d.tmdb_id || d.drama_id)
        if (id) excludedIds.add(id)
      }
    }

    const upcomingRow = discoverData?.rows?.find((r) => r.id === 'upcoming')?.dramas || []
    const pool = [...upcomingRow, ...(discoverData?.talkOfTheTown || [])]
    const seen = new Set<number>()
    const candidates: CountdownBannerItem[] = []

    for (const d of pool) {
      if (!d?.tmdbId || excludedIds.has(d.tmdbId) || seen.has(d.tmdbId)) continue
      if (!d.firstAirDate || d.firstAirDate <= todayStr) continue

      const targetMs = parseReleaseTimestamp(d.firstAirDate)
      if (!targetMs || targetMs <= currentNow) continue

      seen.add(d.tmdbId)
      candidates.push({
        key: `discover-${d.tmdbId}`,
        tmdbId: d.tmdbId,
        title: d.title,
        kind: 'premiere',
        source: 'discover',
        targetMs,
        backdropPathOrUrl:
          resolvedMedia[d.tmdbId]?.backdropUrl || d.backdropUrl || '',
        posterPathOrUrl:
          resolvedMedia[d.tmdbId]?.posterUrl || d.posterUrl || '',
        discoverDrama: d,
      })
    }

    // Prefer dramas with wide backdrop art first while preserving discover anticipation priority
    candidates.sort((a, b) => {
      const aHasBd = a.backdropPathOrUrl ? 1 : 0
      const bHasBd = b.backdropPathOrUrl ? 1 : 0
      if (aHasBd !== bHasBd) return bHasBd - aHasBd
      return 0
    })

    return candidates
  }, [discoverData, personalCountdowns, userDramas, resolvedMedia])

  // Priority 3: Graceful Watching spotlight fallback when zero future dates exist anywhere
  const watchingFallback = useMemo(() => {
    return userDramas
      .filter((d) => d.status === 'watching')
      .slice(0, 2)
      .map((d) => {
        const tmdbId = Number(d.tmdb_id || d.drama_id)
        const disc = discoverById.get(tmdbId)
        const nextEp = d.next_episode_number || (d.watched_episodes ? d.watched_episodes + 1 : 1)
        return {
          key: `continue-${tmdbId}`,
          tmdbId,
          title: d.title,
          kind: 'continue' as const,
          source: 'fallback' as const,
          episodeNumber: nextEp,
          targetMs: null,
          backdropPathOrUrl:
            resolvedMedia[tmdbId]?.backdropUrl ||
            (d as AiringAlertRecord).backdrop_url ||
            disc?.backdropUrl ||
            '',
          posterPathOrUrl:
            resolvedMedia[tmdbId]?.posterUrl ||
            d.poster_url ||
            disc?.posterUrl ||
            '',
          discoverDrama: disc,
        }
      })
  }, [userDramas, discoverById, resolvedMedia])

  const totalPages = personalCountdowns.length > 2 ? Math.ceil(personalCountdowns.length / 2) : 1
  const safePage = Math.min(page, totalPages - 1)

  useEffect(() => {
    if (page !== safePage) setPage(safePage)
  }, [page, safePage])

  // Compose exact 2 banners for display
  const visibleBanners = useMemo(() => {
    const result: CountdownBannerItem[] = []
    if (personalCountdowns.length > 0) {
      const slice = personalCountdowns.slice(safePage * 2, safePage * 2 + 2)
      result.push(...slice)
    }

    const usedIds = new Set(result.map((b) => b.tmdbId))
    for (const b of backfillCountdowns) {
      if (result.length >= 2) break
      if (!usedIds.has(b.tmdbId)) {
        usedIds.add(b.tmdbId)
        result.push(b)
      }
    }

    // Only fall back to Priority 3 (Continue Watching spotlight) after /api/discover has loaded
    // and confirmed zero future dates exist from both personal lists and discovery
    if (discoverData !== null && result.length < 2) {
      for (const f of watchingFallback) {
        if (result.length >= 2) break
        if (!usedIds.has(f.tmdbId)) {
          usedIds.add(f.tmdbId)
          result.push(f)
        }
      }
    }

    return result
  }, [personalCountdowns, safePage, backfillCountdowns, watchingFallback, discoverData])

  // Fetch wide w1280 backdrop from /api/drama/[id] once for any visible personal banner missing backdrop art
  useEffect(() => {
    for (const banner of visibleBanners) {
      if (!banner.tmdbId) continue
      if (banner.backdropPathOrUrl) continue
      if (fetchedMediaRef.current.has(banner.tmdbId)) continue

      fetchedMediaRef.current.add(banner.tmdbId)
      fetch(`/api/drama/${banner.tmdbId}`)
        .then((res) => (res.ok ? res.json() : null))
        .then((detail) => {
          if (!detail) return
          const backdropUrl = detail.backdropUrl || detail.posterUrl || ''
          const posterUrl = detail.posterUrl || ''
          if (backdropUrl || posterUrl) {
            setResolvedMedia((prev) => ({
              ...prev,
              [banner.tmdbId]: { backdropUrl, posterUrl },
            }))
          }
        })
        .catch(() => {})
    }
  }, [visibleBanners])

  async function handleSaveToWatchlist(item: CountdownBannerItem) {
    haptic.light()
    const disc = item.discoverDrama
    await addDrama({
      drama_id: String(item.tmdbId),
      tmdb_id: item.tmdbId,
      title: item.title,
      native_title: disc?.nativeTitle || '',
      poster_url: item.posterPathOrUrl || disc?.posterUrl || '',
      country: disc?.country || 'KR',
      release_year:
        disc?.releaseYear ||
        (disc?.firstAirDate ? parseInt(disc.firstAirDate.slice(0, 4), 10) : 0),
      total_episodes: disc?.totalEpisodes || 0,
      rating: disc?.rating || 0,
      status: 'watchlist',
      airing_status: 'upcoming',
      first_air_date: disc?.firstAirDate || null,
      next_episode_date: null,
      next_episode_number: null,
      watched_episodes: 0,
    })
  }

  function handleBannerClick(item: CountdownBannerItem) {
    haptic.light()
    onOpenDrama(
      item.tmdbId,
      item.discoverDrama ||
        ({
          tmdbId: item.tmdbId,
          dramaId: String(item.tmdbId),
          title: item.title,
          posterUrl: resolveImageUrl(item.posterPathOrUrl, 'w500'),
          backdropUrl: resolveImageUrl(item.backdropPathOrUrl, 'w1280'),
        } as Drama)
    )
  }

  const missingSlots = Math.max(0, 2 - visibleBanners.length)

  if (visibleBanners.length === 0) {
    return (
      <div className="flex flex-col gap-4 h-[460px]">
        <div className="flex-1 rounded-[22px] border border-white/[0.12] bg-[#0e0e13] animate-pulse" />
        <div className="flex-1 rounded-[22px] border border-white/[0.12] bg-[#0e0e13] animate-pulse" />
      </div>
    )
  }

  return (
    <div className="relative flex flex-col gap-4 h-[460px]">
      {visibleBanners.map((item) => {
        const backdropSrc = resolveImageUrl(
          item.backdropPathOrUrl || item.posterPathOrUrl,
          'w1280'
        )
        const posterFallback = resolveImageUrl(item.posterPathOrUrl, 'w780')
        const timeUnits = item.targetMs ? splitCountdown(item.targetMs, nowMs) : null
        const headerLabel =
          item.kind === 'episode'
            ? `${item.title} · EP ${item.episodeNumber || 1}`
            : item.kind === 'continue'
            ? `CONTINUE WATCHING · EP ${item.episodeNumber || 1}`
            : `${item.title} IS COMING`

        return (
          <div
            key={item.key}
            role="button"
            tabIndex={0}
            onClick={() => handleBannerClick(item)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault()
                handleBannerClick(item)
              }
            }}
            className="relative flex-1 overflow-hidden rounded-[22px] border border-white/[0.14] group cursor-pointer bg-[#0e0e13] shadow-2xl select-none touch-manipulation"
          >
            {/* Full-bleed wide backdrop artwork */}
            {backdropSrc && (
              <img
                src={backdropSrc}
                alt={item.title}
                loading="eager"
                decoding="async"
                onError={(e) => {
                  const proxy = getProxyImageUrl(backdropSrc, 1280)
                  if (proxy && e.currentTarget.src !== proxy) {
                    e.currentTarget.src = proxy
                  } else if (posterFallback && e.currentTarget.src !== posterFallback) {
                    e.currentTarget.src = posterFallback
                  }
                }}
                className="absolute inset-0 w-full h-full object-cover group-hover:scale-[1.04] transition-transform duration-700 ease-out"
              />
            )}

            {/* Cinematic contrast vignette for razor-sharp white typography */}
            <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/55 via-black/45 to-black/75" />

            {/* Subtle top overlays ONLY for backfilled discover banners */}
            {item.source === 'discover' && (
              <>
                <span className="pointer-events-none absolute top-3.5 left-4 z-20 text-[10px] font-semibold tracking-[0.16em] uppercase text-white/65">
                  UPCOMING
                </span>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation()
                    handleSaveToWatchlist(item)
                  }}
                  className="
                    absolute top-3 right-3.5 z-20 inline-flex items-center gap-1
                    rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md
                    border border-white/15 px-2.5 py-1 text-[11px] font-semibold text-white/90
                    opacity-0 group-hover:opacity-100 focus:opacity-100
                    transition-opacity duration-200 cursor-pointer active:scale-95
                  "
                >
                  <Plus size={12} strokeWidth={2.4} />
                  <span>Watchlist</span>
                </button>
              </>
            )}

            {/* Centered Cinematic Typography & Live Ticking Clock */}
            <div className="relative z-10 h-full w-full flex flex-col items-center justify-center px-4 text-center">
              <div className="text-[12px] sm:text-[13px] font-bold uppercase tracking-[0.22em] text-white/95 drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)] text-center px-4 truncate max-w-full">
                {headerLabel}
              </div>

              {timeUnits ? (
                <div className="mt-2.5 flex items-start justify-center gap-2 sm:gap-3">
                  {timeUnits.map((unit, idx) => (
                    <React.Fragment key={unit.label}>
                      <div className="flex flex-col items-center min-w-[44px] sm:min-w-[56px]">
                        <span className="text-3xl sm:text-[40px] font-bold tabular-nums leading-none text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)]">
                          {unit.value}
                        </span>
                        <span className="mt-2 text-[9px] sm:text-[10px] font-semibold uppercase tracking-[0.2em] text-white/80 leading-none">
                          {unit.label}
                        </span>
                      </div>
                      {idx < timeUnits.length - 1 && (
                        <span className="text-2xl sm:text-[34px] font-bold leading-none text-white/85 drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)] select-none pt-0.5">
                          :
                        </span>
                      )}
                    </React.Fragment>
                  ))}
                </div>
              ) : (
                <div className="mt-2 text-2xl sm:text-3xl font-bold tracking-tight text-white drop-shadow-[0_4px_16px_rgba(0,0,0,0.9)] truncate max-w-[90%]">
                  {item.title}
                </div>
              )}
            </div>
          </div>
        )
      })}

      {/* Keep balanced 2-slot geometry while /api/discover backfill resolves */}
      {discoverData === null &&
        Array.from({ length: missingSlots }).map((_, idx) => (
          <div
            key={`loading-slot-${idx}`}
            className="flex-1 rounded-[22px] border border-white/[0.12] bg-[#0e0e13] animate-pulse"
          />
        ))}

      {/* Compact dot pagination ONLY when the user has more than 2 personal countdowns */}
      {personalCountdowns.length > 2 && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="absolute bottom-2.5 left-1/2 -translate-x-1/2 z-30 flex items-center gap-1.5 rounded-full bg-black/55 backdrop-blur-md border border-white/[0.12] px-2.5 py-1"
        >
          {Array.from({ length: totalPages }).map((_, idx) => (
            <button
              key={idx}
              type="button"
              aria-label={`Countdown page ${idx + 1}`}
              onClick={(e) => {
                e.stopPropagation()
                haptic.light()
                setPage(idx)
              }}
              className={`h-1.5 rounded-full transition-all duration-200 cursor-pointer ${
                idx === safePage
                  ? 'w-3.5 bg-white'
                  : 'w-1.5 bg-white/40 hover:bg-white/75'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  )
}
