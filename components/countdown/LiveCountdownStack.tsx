'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Plus } from 'lucide-react'
import type { Drama } from '@/lib/tmdb'
import { addDrama, type UserDrama } from '@/lib/supabase/archive'
import { getProxyImageUrl, resolveImageUrl } from '@/lib/image-utils'
import { haptic } from '@/lib/haptics'
import type { DiscoverData } from '@/components/tabs/SearchTab'

type AiringAlertRecord = UserDrama & {
  alert_type?: 'episode' | 'premiere'
  backdrop_url?: string | null
  poster?: string | null
  backdrop?: string | null
}

interface CountdownBannerItem {
  key: string
  tmdbId: number
  title: string
  kind: 'episode' | 'premiere'
  source: 'personal' | 'discover'
  episodeNumber?: number
  targetMs: number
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
const HOME_COUNTDOWN_CACHE_KEY = 'scenova_home_countdowns_v1'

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

function readCachedHomeAlerts(userDramas: UserDrama[]): AiringAlertRecord[] {
  if (typeof window === 'undefined') return []
  try {
    const raw =
      localStorage.getItem(HOME_COUNTDOWN_CACHE_KEY) ||
      localStorage.getItem('scenova_airing_cache')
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

function SlimCountdownBanner({
  item,
  nowMs,
  onOpen,
  onSaveWatchlist,
}: {
  item: CountdownBannerItem
  nowMs: number
  onOpen: (item: CountdownBannerItem) => void
  onSaveWatchlist: (item: CountdownBannerItem) => void
}) {
  const backdropSrc = resolveImageUrl(
    item.backdropPathOrUrl || item.posterPathOrUrl,
    'w1280'
  )
  const posterFallback = resolveImageUrl(item.posterPathOrUrl, 'w780')
  const timeUnits = splitCountdown(item.targetMs, nowMs)
  const headerLabel =
    item.kind === 'episode'
      ? `${item.title} · EP ${item.episodeNumber || 1}`
      : `${item.title} IS COMING`

  return (
    <div
      role="button"
      tabIndex={0}
      onClick={() => onOpen(item)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault()
          onOpen(item)
        }
      }}
      className="relative h-[94px] max-h-[100px] overflow-hidden rounded-[16px] border border-white/[0.12] group cursor-pointer bg-[#0e0e13] shadow-lg select-none touch-manipulation"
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

      {/* Dark cinematic contrast vignette */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-b from-black/55 via-black/45 to-black/75" />

      {/* Backfilled discovery banner corner controls */}
      {item.source === 'discover' && (
        <>
          <span className="pointer-events-none absolute top-2 left-2.5 z-20 text-[9px] font-semibold tracking-[0.14em] uppercase text-white/65">
            UPCOMING
          </span>
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation()
              onSaveWatchlist(item)
            }}
            className="
              absolute top-2 right-2.5 z-20 inline-flex items-center gap-1
              rounded-full bg-black/55 hover:bg-black/80 backdrop-blur-md
              border border-white/15 px-2 py-0.5 text-[10px] font-semibold text-white/90
              opacity-0 group-hover:opacity-100 focus:opacity-100
              transition-opacity duration-200 cursor-pointer active:scale-95
            "
          >
            <Plus size={11} strokeWidth={2.4} />
            <span>Watchlist</span>
          </button>
        </>
      )}

      {/* Compact centered typography + live ticking clock */}
      <div className="relative z-10 h-full w-full flex flex-col items-center justify-center px-3 text-center">
        <div className="text-[10px] sm:text-[11px] font-bold uppercase tracking-[0.2em] text-white/95 truncate max-w-full px-4 drop-shadow-[0_2px_8px_rgba(0,0,0,0.85)]">
          {headerLabel}
        </div>

        <div className="mt-1.5 flex items-start justify-center gap-2.5 sm:gap-3.5">
          {timeUnits.map((unit, idx) => (
            <React.Fragment key={unit.label}>
              <div className="flex flex-col items-center min-w-[34px] sm:min-w-[42px]">
                <span className="text-[22px] sm:text-[26px] font-bold tabular-nums leading-none text-white drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)]">
                  {unit.value}
                </span>
                <span className="mt-1 text-[8px] font-semibold uppercase tracking-[0.16em] text-white/75 leading-none">
                  {unit.label}
                </span>
              </div>
              {idx < timeUnits.length - 1 && (
                <span className="text-lg sm:text-[22px] font-bold leading-none text-white/80 drop-shadow-[0_2px_10px_rgba(0,0,0,0.85)] select-none pt-0.5">
                  :
                </span>
              )}
            </React.Fragment>
          ))}
        </div>
      </div>
    </div>
  )
}

function SectionHeader({
  title,
  page,
  totalPages,
  onPrev,
  onNext,
}: {
  title: string
  page: number
  totalPages: number
  onPrev: () => void
  onNext: () => void
}) {
  return (
    <div className="flex items-center justify-between mb-2">
      <h3 className="text-[11px] font-semibold uppercase tracking-[0.12em] text-white/50">
        {title}
      </h3>
      {totalPages > 1 && (
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            aria-label={`Previous ${title}`}
            onClick={onPrev}
            disabled={page === 0}
            className="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/60 hover:text-white flex items-center justify-center transition cursor-pointer disabled:opacity-30 disabled:cursor-default active:scale-90"
          >
            <ChevronLeft size={13} />
          </button>
          <button
            type="button"
            aria-label={`Next ${title}`}
            onClick={onNext}
            disabled={page >= totalPages - 1}
            className="w-6 h-6 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/60 hover:text-white flex items-center justify-center transition cursor-pointer disabled:opacity-30 disabled:cursor-default active:scale-90"
          >
            <ChevronRight size={13} />
          </button>
        </div>
      )}
    </div>
  )
}

export default function LiveCountdownStack({
  userDramas,
  discoverData,
  onOpenDrama,
}: LiveCountdownStackProps) {
  const [airingAlerts, setAiringAlerts] = useState<AiringAlertRecord[]>(() =>
    readCachedHomeAlerts(userDramas)
  )
  const [alertsLoaded, setAlertsLoaded] = useState(false)
  const [nowMs, setNowMs] = useState(() => Date.now())
  const [epPage, setEpPage] = useState(0)
  const [premPage, setPremPage] = useState(0)
  const [resolvedMedia, setResolvedMedia] = useState<
    Record<number, { backdropUrl: string; posterUrl: string }>
  >({})
  const fetchedMediaRef = useRef<Set<number>>(new Set())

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
      // If userDramas is completely empty, archive may still be hydrating on initial load
      if (userDramas.length > 0) {
        setAlertsLoaded(true)
        return
      }
      const timeout = setTimeout(() => setAlertsLoaded(true), 2500)
      return () => clearTimeout(timeout)
    }

    setAiringAlerts((prev) => {
      const validIds = new Set(active.map((d) => String(d.tmdb_id || d.drama_id)))
      const filtered = prev.filter((a) => validIds.has(String(a.tmdb_id || a.drama_id)))
      if (filtered.length === 0) setAlertsLoaded(false)
      return filtered
    })

    let cancelled = false
    fetch('/api/airing?includeWatchlistAiring=1', { cache: 'no-store' })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return
        if (Array.isArray(data)) {
          setAiringAlerts(data)
          try {
            localStorage.setItem(HOME_COUNTDOWN_CACHE_KEY, JSON.stringify(data))
          } catch {
            // ignore
          }
        }
        setAlertsLoaded(true)
      })
      .catch(() => {
        if (!cancelled) setAlertsLoaded(true)
      })

    return () => {
      cancelled = true
    }
  }, [activeSignature, userDramas.length])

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

  // Split personal Watchlist + Watching into:
  // 1) nextEpisodes: currently airing series with verified future next episode
  // 2) personalPremieres: unreleased series with future first_air_date
  const { nextEpisodes, personalPremieres } = useMemo(() => {
    const todayStr = getTodaySeoulStr()
    const currentNow = Date.now()
    const episodesList: CountdownBannerItem[] = []
    const premieresList: CountdownBannerItem[] = []
    const seenEpisodeIds = new Set<number>()
    const seenPremiereIds = new Set<number>()

    const activeMap = new Map<number, UserDrama>()
    for (const d of userDramas) {
      if (d.status === 'watching' || d.status === 'watchlist') {
        const id = Number(d.tmdb_id || d.drama_id)
        if (id) activeMap.set(id, d)
      }
    }

    for (const alert of airingAlerts) {
      const tmdbId = Number(alert.tmdb_id || alert.drama_id)
      if (!tmdbId || !activeMap.has(tmdbId)) continue

      const status = String(alert.airing_status || '').toLowerCase()
      if (EXCLUDED_AIRING_STATUS.has(status)) continue

      const disc = discoverById.get(tmdbId)
      const backdropPathOrUrl =
        resolvedMedia[tmdbId]?.backdropUrl ||
        alert.backdrop_url ||
        alert.backdrop ||
        disc?.backdropUrl ||
        ''
      const posterPathOrUrl =
        resolvedMedia[tmdbId]?.posterUrl ||
        alert.poster_url ||
        alert.poster ||
        disc?.posterUrl ||
        ''

      const isPremiere =
        alert.alert_type === 'premiere' ||
        (alert.status === 'watchlist' &&
          Boolean(alert.first_air_date) &&
          String(alert.first_air_date) > todayStr)

      if (isPremiere) {
        if (seenPremiereIds.has(tmdbId)) continue
        const targetMs = parseReleaseTimestamp(alert.first_air_date)
        if (!targetMs || targetMs <= currentNow) continue
        seenPremiereIds.add(tmdbId)
        premieresList.push({
          key: `prem-${tmdbId}`,
          tmdbId,
          title: alert.title,
          kind: 'premiere',
          source: 'personal',
          targetMs,
          backdropPathOrUrl,
          posterPathOrUrl,
          discoverDrama: disc,
        })
      } else {
        if (seenEpisodeIds.has(tmdbId)) continue
        const targetMs = parseReleaseTimestamp(alert.next_episode_date)
        if (!targetMs || targetMs <= currentNow) continue
        seenEpisodeIds.add(tmdbId)
        episodesList.push({
          key: `ep-${tmdbId}`,
          tmdbId,
          title: alert.title,
          kind: 'episode',
          source: 'personal',
          episodeNumber:
            alert.next_episode_number || (alert.watched_episodes ? alert.watched_episodes + 1 : 1),
          targetMs,
          backdropPathOrUrl,
          posterPathOrUrl,
          discoverDrama: disc,
        })
      }
    }

    // Immediate optimistic fallback for newly added Watchlist premieres before /api/airing returns
    for (const d of userDramas) {
      if (d.status !== 'watchlist') continue
      const tmdbId = Number(d.tmdb_id || d.drama_id)
      if (!tmdbId || seenPremiereIds.has(tmdbId) || seenEpisodeIds.has(tmdbId)) continue
      if (!d.first_air_date || d.first_air_date <= todayStr) continue
      const targetMs = parseReleaseTimestamp(d.first_air_date)
      if (!targetMs || targetMs <= currentNow) continue
      const disc = discoverById.get(tmdbId)
      seenPremiereIds.add(tmdbId)
      premieresList.push({
        key: `prem-${tmdbId}`,
        tmdbId,
        title: d.title,
        kind: 'premiere',
        source: 'personal',
        targetMs,
        backdropPathOrUrl: resolvedMedia[tmdbId]?.backdropUrl || disc?.backdropUrl || '',
        posterPathOrUrl: resolvedMedia[tmdbId]?.posterUrl || d.poster_url || disc?.posterUrl || '',
        discoverDrama: disc,
      })
    }

    episodesList.sort((a, b) => a.targetMs - b.targetMs)
    premieresList.sort((a, b) => a.targetMs - b.targetMs)
    return { nextEpisodes: episodesList, personalPremieres: premieresList }
  }, [airingAlerts, userDramas, discoverById, resolvedMedia])

  // Backfill Upcoming Premieres up to 2 total slots using top upcoming /api/discover East Asian shows
  const upcomingPremieres = useMemo(() => {
    const items = [...personalPremieres]
    if (items.length >= 2) return items

    const todayStr = getTodaySeoulStr()
    const currentNow = Date.now()
    const excludedIds = new Set<number>()
    for (const p of personalPremieres) excludedIds.add(p.tmdbId)
    for (const e of nextEpisodes) excludedIds.add(e.tmdbId)
    for (const d of userDramas) {
      if (d.status === 'finished') {
        const id = Number(d.tmdb_id || d.drama_id)
        if (id) excludedIds.add(id)
      }
    }

    const upcomingRow = discoverData?.rows?.find((r) => r.id === 'upcoming')?.dramas || []
    const pool = [...upcomingRow, ...(discoverData?.talkOfTheTown || [])]
    const seen = new Set<number>()
    const backfillCandidates: CountdownBannerItem[] = []

    for (const d of pool) {
      if (!d?.tmdbId || excludedIds.has(d.tmdbId) || seen.has(d.tmdbId)) continue
      if (!d.firstAirDate || d.firstAirDate <= todayStr) continue
      // Only show upcoming dramas with artwork on full-bleed countdown banners
      if (!d.backdropUrl && !d.posterUrl) continue
      const targetMs = parseReleaseTimestamp(d.firstAirDate)
      if (!targetMs || targetMs <= currentNow) continue
      seen.add(d.tmdbId)
      backfillCandidates.push({
        key: `disc-prem-${d.tmdbId}`,
        tmdbId: d.tmdbId,
        title: d.title,
        kind: 'premiere',
        source: 'discover',
        targetMs,
        backdropPathOrUrl: resolvedMedia[d.tmdbId]?.backdropUrl || d.backdropUrl || '',
        posterPathOrUrl: resolvedMedia[d.tmdbId]?.posterUrl || d.posterUrl || '',
        discoverDrama: d,
      })
    }

    backfillCandidates.sort((a, b) => {
      const aBd = a.backdropPathOrUrl ? 1 : 0
      const bBd = b.backdropPathOrUrl ? 1 : 0
      return bBd - aBd
    })

    for (const cand of backfillCandidates) {
      if (items.length >= 2) break
      items.push(cand)
    }

    return items
  }, [personalPremieres, nextEpisodes, userDramas, discoverData, resolvedMedia])

  const epTotalPages = Math.max(1, Math.ceil(nextEpisodes.length / 2))
  const safeEpPage = Math.min(epPage, epTotalPages - 1)
  const visibleEpisodes = nextEpisodes.slice(safeEpPage * 2, safeEpPage * 2 + 2)

  const premTotalPages = Math.max(1, Math.ceil(upcomingPremieres.length / 2))
  const safePremPage = Math.min(premPage, premTotalPages - 1)
  const visiblePremieres = upcomingPremieres.slice(safePremPage * 2, safePremPage * 2 + 2)

  // Ensure wide w1280 backdrops for visible banners if missing
  useEffect(() => {
    const visible = [...visibleEpisodes, ...visiblePremieres]
    for (const banner of visible) {
      if (!banner.tmdbId || banner.backdropPathOrUrl) continue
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
  }, [visibleEpisodes, visiblePremieres])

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

  return (
    <div className="flex flex-col gap-5">
      {/* 1. NEXT EPISODES SECTION */}
      <div>
        <SectionHeader
          title="Next Episodes"
          page={safeEpPage}
          totalPages={epTotalPages}
          onPrev={() => setEpPage((p) => Math.max(0, p - 1))}
          onNext={() => setEpPage((p) => Math.min(epTotalPages - 1, p + 1))}
        />
        {visibleEpisodes.length > 0 ? (
          <div className="space-y-2.5">
            {visibleEpisodes.map((item) => (
              <SlimCountdownBanner
                key={item.key}
                item={item}
                nowMs={nowMs}
                onOpen={handleBannerClick}
                onSaveWatchlist={handleSaveToWatchlist}
              />
            ))}
          </div>
        ) : !alertsLoaded ? (
          <div className="h-[94px] rounded-[16px] border border-white/[0.08] bg-[#0e0e13] animate-pulse" />
        ) : (
          <div className="h-[72px] rounded-[16px] border border-white/[0.08] bg-white/[0.02] flex items-center justify-center text-xs text-white/40 px-4 text-center">
            No airing episodes in your list
          </div>
        )}
      </div>

      {/* 2. UPCOMING PREMIERES SECTION */}
      <div>
        <SectionHeader
          title="Upcoming Premieres"
          page={safePremPage}
          totalPages={premTotalPages}
          onPrev={() => setPremPage((p) => Math.max(0, p - 1))}
          onNext={() => setPremPage((p) => Math.min(premTotalPages - 1, p + 1))}
        />
        {visiblePremieres.length > 0 ? (
          <div className="space-y-2.5">
            {visiblePremieres.map((item) => (
              <SlimCountdownBanner
                key={item.key}
                item={item}
                nowMs={nowMs}
                onOpen={handleBannerClick}
                onSaveWatchlist={handleSaveToWatchlist}
              />
            ))}
          </div>
        ) : discoverData === null ? (
          <div className="space-y-2.5">
            <div className="h-[94px] rounded-[16px] border border-white/[0.08] bg-[#0e0e13] animate-pulse" />
            <div className="h-[94px] rounded-[16px] border border-white/[0.08] bg-[#0e0e13] animate-pulse" />
          </div>
        ) : (
          <div className="h-[72px] rounded-[16px] border border-white/[0.08] bg-white/[0.02] flex items-center justify-center text-xs text-white/40 px-4 text-center">
            No upcoming premieres scheduled
          </div>
        )}
      </div>
    </div>
  )
}
