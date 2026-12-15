'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight } from 'lucide-react'
import type { Drama } from '@/lib/tmdb'
import type { UserDrama } from '@/lib/supabase/archive'
import { getProxyImageUrl, resolveImageUrl } from '@/lib/image-utils'
import { haptic } from '@/lib/haptics'
import type { DiscoverData } from '@/components/tabs/SearchTab'
import {
  ensureAiringAlerts,
  getCachedAiringAlertsSync,
  subscribeAiringAlerts,
  type AiringAlertRecord,
} from '@/lib/airing/store'
import {
  cancelPrefetchDrama,
  fetchDramaDetailCached,
  schedulePrefetchDrama,
} from '@/lib/drama/cache'

interface RadarItem {
  key: string
  tmdbId: number
  title: string
  tab: 'episodes' | 'premieres'
  episodeNumber?: number
  dateStr: string
  targetMs: number
  backdropPathOrUrl: string
  posterPathOrUrl: string
  discoverDrama?: Drama
}

interface ReleaseRadarCardProps {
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

function formatShortDate(dateStr?: string | null): string {
  if (!dateStr) return 'TBA'
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(dateStr.trim())
  const date = match
    ? new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, Number(match[3])))
    : new Date(dateStr)
  if (Number.isNaN(date.getTime())) return dateStr
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    timeZone: match ? 'UTC' : undefined,
  })
}

function splitHeroCountdown(targetMs: number, nowMs: number) {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000))
  const days = Math.floor(diffSec / 86400)
  const hours = Math.floor((diffSec % 86400) / 3600)
  const minutes = Math.floor((diffSec % 3600) / 60)
  const seconds = diffSec % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  return [
    { value: pad(days), label: 'DAYS' },
    { value: pad(hours), label: 'HRS' },
    { value: pad(minutes), label: 'MIN' },
    { value: pad(seconds), label: 'SEC' },
  ]
}

function formatCompactCountdown(targetMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000))
  const days = Math.floor(diffSec / 86400)
  const hours = Math.floor((diffSec % 86400) / 3600)
  const minutes = Math.floor((diffSec % 3600) / 60)
  if (days >= 10) return `${days}d`
  if (days >= 1) return `${days}d ${hours}h`
  if (hours >= 1) return `${hours}h ${minutes}m`
  return `${Math.max(1, minutes)}m`
}

export default function ReleaseRadarCard({
  userDramas,
  discoverData,
  onOpenDrama,
}: ReleaseRadarCardProps) {
  const initialStore = getCachedAiringAlertsSync(userDramas)
  const [airingAlerts, setAiringAlerts] = useState<AiringAlertRecord[]>(initialStore.alerts)
  const [alertsLoaded, setAlertsLoaded] = useState(initialStore.hasCache)
  const [activeTab, setActiveTab] = useState<'episodes' | 'premieres'>('episodes')
  const userPickedTabRef = useRef(false)
  const [selectedHeroKey, setSelectedHeroKey] = useState<string | null>(null)
  const [nowMs, setNowMs] = useState(() => Date.now())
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
      if (userDramas.length > 0) {
        setAlertsLoaded(true)
        return
      }
      const timeout = setTimeout(() => setAlertsLoaded(true), 2500)
      return () => clearTimeout(timeout)
    }

    const cached = getCachedAiringAlertsSync(userDramas)
    if (cached.hasCache) {
      setAiringAlerts(cached.alerts)
      setAlertsLoaded(true)
    }

    let cancelled = false
    const unsub = subscribeAiringAlerts((alerts) => {
      if (!cancelled) {
        setAiringAlerts(alerts)
        setAlertsLoaded(true)
      }
    })

    if (!cached.isFresh || !cached.sigMatch) {
      ensureAiringAlerts(userDramas)
        .then((alerts) => {
          if (cancelled) return
          setAiringAlerts(alerts)
          setAlertsLoaded(true)
        })
        .catch(() => {
          if (!cancelled) setAlertsLoaded(true)
        })
    }

    return () => {
      cancelled = true
      unsub()
    }
  }, [activeSignature, userDramas])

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

  // Build Next Episodes and Premieres lists strictly from future releases
  const { nextEpisodes, premieres } = useMemo(() => {
    const todayStr = getTodaySeoulStr()
    const currentNow = Date.now()
    const episodesList: RadarItem[] = []
    const premieresList: RadarItem[] = []
    const seenEp = new Set<number>()
    const seenPrem = new Set<number>()

    const activeMap = new Map<number, UserDrama>()
    const finishedIds = new Set<number>()
    for (const d of userDramas) {
      const id = Number(d.tmdb_id || d.drama_id)
      if (!id) continue
      if (d.status === 'watching' || d.status === 'watchlist') activeMap.set(id, d)
      else if (d.status === 'finished') finishedIds.add(id)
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
        if (seenPrem.has(tmdbId)) continue
        const dateStr = String(alert.first_air_date || '')
        const targetMs = parseReleaseTimestamp(dateStr)
        if (!targetMs || targetMs <= currentNow) continue
        seenPrem.add(tmdbId)
        premieresList.push({
          key: `prem-${tmdbId}`,
          tmdbId,
          title: alert.title,
          tab: 'premieres',
          dateStr,
          targetMs,
          backdropPathOrUrl,
          posterPathOrUrl,
          discoverDrama: disc,
        })
      } else {
        if (seenEp.has(tmdbId)) continue
        const dateStr = String(alert.next_episode_date || '')
        const targetMs = parseReleaseTimestamp(dateStr)
        if (!targetMs || targetMs <= currentNow) continue
        seenEp.add(tmdbId)
        episodesList.push({
          key: `ep-${tmdbId}`,
          tmdbId,
          title: alert.title,
          tab: 'episodes',
          episodeNumber:
            alert.next_episode_number || (alert.watched_episodes ? alert.watched_episodes + 1 : 1),
          dateStr,
          targetMs,
          backdropPathOrUrl,
          posterPathOrUrl,
          discoverDrama: disc,
        })
      }
    }

    // Include optimistic newly added Watchlist premieres immediately
    for (const d of userDramas) {
      if (d.status !== 'watchlist') continue
      const tmdbId = Number(d.tmdb_id || d.drama_id)
      if (!tmdbId || seenPrem.has(tmdbId) || seenEp.has(tmdbId)) continue
      if (!d.first_air_date || d.first_air_date <= todayStr) continue
      const targetMs = parseReleaseTimestamp(d.first_air_date)
      if (!targetMs || targetMs <= currentNow) continue
      const disc = discoverById.get(tmdbId)
      seenPrem.add(tmdbId)
      premieresList.push({
        key: `prem-${tmdbId}`,
        tmdbId,
        title: d.title,
        tab: 'premieres',
        dateStr: d.first_air_date,
        targetMs,
        backdropPathOrUrl: resolvedMedia[tmdbId]?.backdropUrl || disc?.backdropUrl || '',
        posterPathOrUrl: resolvedMedia[tmdbId]?.posterUrl || d.poster_url || disc?.posterUrl || '',
        discoverDrama: disc,
      })
    }

    episodesList.sort((a, b) => a.targetMs - b.targetMs)
    premieresList.sort((a, b) => a.targetMs - b.targetMs)

    // Backfill Premieres with top upcoming East Asian premieres from /api/discover (with art)
    const upcomingRow = discoverData?.rows?.find((r) => r.id === 'upcoming')?.dramas || []
    const pool = [...upcomingRow, ...(discoverData?.talkOfTheTown || [])]
    const backfillCandidates: RadarItem[] = []
    const seenBackfill = new Set<number>()

    for (const d of pool) {
      if (!d?.tmdbId || seenPrem.has(d.tmdbId) || seenEp.has(d.tmdbId) || finishedIds.has(d.tmdbId) || seenBackfill.has(d.tmdbId)) {
        continue
      }
      if (!d.firstAirDate || d.firstAirDate <= todayStr) continue
      if (!d.backdropUrl && !d.posterUrl) continue
      const targetMs = parseReleaseTimestamp(d.firstAirDate)
      if (!targetMs || targetMs <= currentNow) continue
      seenBackfill.add(d.tmdbId)
      backfillCandidates.push({
        key: `prem-disc-${d.tmdbId}`,
        tmdbId: d.tmdbId,
        title: d.title,
        tab: 'premieres',
        dateStr: d.firstAirDate,
        targetMs,
        backdropPathOrUrl: resolvedMedia[d.tmdbId]?.backdropUrl || d.backdropUrl || '',
        posterPathOrUrl: resolvedMedia[d.tmdbId]?.posterUrl || d.posterUrl || '',
        discoverDrama: d,
      })
    }

    backfillCandidates.sort((a, b) => {
      const aBd = a.backdropPathOrUrl ? 1 : 0
      const bBd = b.backdropPathOrUrl ? 1 : 0
      if (aBd !== bBd) return bBd - aBd
      return a.targetMs - b.targetMs
    })

    for (const cand of backfillCandidates) {
      if (premieresList.length >= 4) break
      premieresList.push(cand)
    }

    return { nextEpisodes: episodesList, premieres: premieresList }
  }, [airingAlerts, userDramas, discoverById, discoverData, resolvedMedia])

  // Smart fallback: switch to Premieres if Next Episodes is confirmed empty and user hasn't picked manually
  useEffect(() => {
    if (userPickedTabRef.current) return
    if (nextEpisodes.length > 0) {
      setActiveTab('episodes')
    } else if (alertsLoaded && premieres.length > 0) {
      setActiveTab('premieres')
    }
  }, [nextEpisodes.length, premieres.length, alertsLoaded])

  const activePool = activeTab === 'episodes' ? nextEpisodes : premieres
  const otherPool = activeTab === 'episodes' ? premieres : nextEpisodes

  const activeHero = useMemo(() => {
    if (activePool.length === 0) return otherPool[0] || null
    const found = selectedHeroKey ? activePool.find((i) => i.key === selectedHeroKey) : null
    return found || activePool[0]
  }, [activePool, otherPool, selectedHeroKey])

  // Up to 3 queue rows from remaining items in active tab, smoothly supplemented by soonest other-tab items
  const queueRows = useMemo(() => {
    const rows: (RadarItem & { isCrossTab: boolean })[] = []
    const usedIds = new Set<number>()
    if (activeHero) usedIds.add(activeHero.tmdbId)

    for (const item of activePool) {
      if (rows.length >= 3) break
      if (item.key === activeHero?.key || usedIds.has(item.tmdbId)) continue
      usedIds.add(item.tmdbId)
      rows.push({ ...item, isCrossTab: false })
    }

    for (const item of otherPool) {
      if (rows.length >= 3) break
      if (usedIds.has(item.tmdbId)) continue
      usedIds.add(item.tmdbId)
      rows.push({ ...item, isCrossTab: true })
    }

    return rows
  }, [activePool, otherPool, activeHero])

  // Fetch missing w1280 backdrop / w185 poster for hero and visible queue rows
  useEffect(() => {
    const targets = activeHero ? [activeHero, ...queueRows] : queueRows
    for (const item of targets) {
      if (!item.tmdbId || (item.backdropPathOrUrl && item.posterPathOrUrl)) continue
      if (fetchedMediaRef.current.has(item.tmdbId)) continue

      fetchedMediaRef.current.add(item.tmdbId)
      fetchDramaDetailCached(item.tmdbId)
        .then((detail) => {
          if (!detail) return
          const backdropUrl = detail.backdropUrl || detail.posterUrl || ''
          const posterUrl = detail.posterUrl || ''
          if (backdropUrl || posterUrl) {
            setResolvedMedia((prev) => ({
              ...prev,
              [item.tmdbId]: { backdropUrl, posterUrl },
            }))
          }
        })
        .catch(() => {})
    }
  }, [activeHero, queueRows])

  function handleSelectTab(tab: 'episodes' | 'premieres') {
    haptic.light()
    userPickedTabRef.current = true
    setActiveTab(tab)
    setSelectedHeroKey(null)
  }

  function handleOpenHeroDrama(item: RadarItem) {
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

  function handleQueueClick(row: RadarItem & { isCrossTab: boolean }) {
    haptic.light()
    if (activeHero && row.key === activeHero.key) {
      handleOpenHeroDrama(row)
      return
    }
    if (row.tab !== activeTab) {
      userPickedTabRef.current = true
      setActiveTab(row.tab)
    }
    setSelectedHeroKey(row.key)
  }

  if (!activeHero) {
    return (
      <div className="relative overflow-hidden rounded-[28px] bg-[#0c0c0f] border border-white/[0.06] h-[460px] w-full flex flex-col p-5 shadow-2xl">
        <div className="h-[235px] w-full rounded-2xl bg-white/[0.04] animate-pulse" />
        <div className="mt-4 space-y-2.5 flex-1">
          <div className="h-12 rounded-2xl bg-white/[0.03] animate-pulse" />
          <div className="h-12 rounded-2xl bg-white/[0.03] animate-pulse" />
          <div className="h-12 rounded-2xl bg-white/[0.03] animate-pulse" />
        </div>
      </div>
    )
  }

  const w1280Backdrop = activeHero.backdropPathOrUrl
    ? resolveImageUrl(activeHero.backdropPathOrUrl, 'w1280')
    : ''
  const w780Backdrop = activeHero.backdropPathOrUrl
    ? resolveImageUrl(activeHero.backdropPathOrUrl, 'w780')
    : ''
  const heroPosterFallback = activeHero.posterPathOrUrl
    ? resolveImageUrl(activeHero.posterPathOrUrl, 'w780')
    : ''
  const heroBgSrc = w1280Backdrop || heroPosterFallback
  const heroUnits = splitHeroCountdown(activeHero.targetMs, nowMs)
  const shortDateLabel = formatShortDate(activeHero.dateStr).toUpperCase()
  const eyebrowText =
    activeHero.tab === 'episodes'
      ? `EPISODE ${activeHero.episodeNumber || 1} · ${shortDateLabel}`
      : `SERIES PREMIERE · ${shortDateLabel}`

  return (
    <div className="relative overflow-hidden rounded-[28px] bg-[#0c0c0f] border border-white/[0.06] h-[460px] w-full flex flex-col shadow-2xl select-none touch-manipulation">
      {/* TOP HALF (~255px): FULL-BLEED CINEMATIC COUNTDOWN HERO */}
      <div className="relative h-[255px] shrink-0 w-full flex flex-col overflow-hidden">
        {heroBgSrc && (
          <img
            src={heroBgSrc}
            alt={activeHero.title}
            loading="eager"
            decoding="async"
            onError={(e) => {
              const img = e.currentTarget
              const cur = img.currentSrc || img.src
              if (w780Backdrop && cur !== w780Backdrop && !cur.includes('wsrv.nl')) {
                img.src = w780Backdrop
                return
              }
              const proxy = getProxyImageUrl(w1280Backdrop || heroPosterFallback, 1280)
              if (proxy && cur !== proxy) {
                img.src = proxy
                return
              }
              if (heroPosterFallback && cur !== heroPosterFallback) {
                img.src = heroPosterFallback
              }
            }}
            className="absolute inset-0 w-full h-full object-cover object-[50%_20%] transition-transform duration-700 ease-out"
          />
        )}

        {/* Seamless bottom melt into #0c0c0f + directional scrims for crisp contrast on bright backdrops */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#0c0c0f] via-[#0c0c0f]/45 to-transparent" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/75 via-black/30 to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-20 bg-gradient-to-b from-black/60 to-transparent" />

        {/* Top Control Bar — Clean borderless editorial text tabs */}
        <div className="px-6 pt-4 flex items-center justify-between gap-2 relative z-10">
          <div className="flex items-center gap-5">
            <button
              type="button"
              onClick={() => handleSelectTab('episodes')}
              className={`relative pb-1.5 inline-flex items-baseline text-xs transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-0 after:right-0 after:bottom-0 after:h-[1.5px] after:transition-opacity after:duration-200 ${
                activeTab === 'episodes'
                  ? 'text-white font-semibold after:bg-white after:opacity-100'
                  : 'text-white/55 hover:text-white/85 font-medium after:bg-white after:opacity-0'
              }`}
            >
              <span>Next Episodes</span>
              <span className="text-[11px] text-white/40 ml-1 tabular-nums">{nextEpisodes.length}</span>
            </button>
            <button
              type="button"
              onClick={() => handleSelectTab('premieres')}
              className={`relative pb-1.5 inline-flex items-baseline text-xs transition-colors duration-200 cursor-pointer after:content-[''] after:absolute after:left-0 after:right-0 after:bottom-0 after:h-[1.5px] after:transition-opacity after:duration-200 ${
                activeTab === 'premieres'
                  ? 'text-white font-semibold after:bg-white after:opacity-100'
                  : 'text-white/55 hover:text-white/85 font-medium after:bg-white after:opacity-0'
              }`}
            >
              <span>Premieres</span>
              <span className="text-[11px] text-white/40 ml-1 tabular-nums">{premieres.length}</span>
            </button>
          </div>
        </div>

        {/* Bottom-Left Hero Title + Live Ticking Clock */}
        <div
          role="button"
          tabIndex={0}
          onClick={() => handleOpenHeroDrama(activeHero)}
          onMouseEnter={() => schedulePrefetchDrama(activeHero.tmdbId)}
          onMouseLeave={() => cancelPrefetchDrama(activeHero.tmdbId)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ' ') {
              e.preventDefault()
              handleOpenHeroDrama(activeHero)
            }
          }}
          className="mt-auto px-6 pb-4 relative z-10 cursor-pointer group text-left active:scale-[0.99] transition-transform duration-150"
        >
          <div className="text-[11px] font-semibold uppercase tracking-[0.14em] text-white/65">
            {eyebrowText}
          </div>

          <div className="flex items-center gap-2 mt-0.5 max-w-full">
            <h2 className="text-2xl font-bold tracking-tight text-white truncate group-hover:text-white/90 transition-colors">
              {activeHero.title}
            </h2>
            <ArrowRight className="w-4 h-4 shrink-0 text-white/60 opacity-0 -translate-x-1 group-hover:opacity-100 group-hover:translate-x-0 transition-[opacity,transform] duration-200 ease-[cubic-bezier(0.23,1,0.32,1)]" />
          </div>

          <div className="mt-3 flex items-baseline gap-3 tabular-nums">
            {heroUnits.map((unit, idx) => (
              <React.Fragment key={unit.label}>
                <div className="flex flex-col">
                  <span className="text-[26px] font-bold leading-none text-white">
                    {unit.value}
                  </span>
                  <span className="text-[9px] font-semibold tracking-[0.16em] text-white/45 mt-1 leading-none">
                    {unit.label}
                  </span>
                </div>
                {idx < heroUnits.length - 1 && (
                  <span className="text-white/30 text-lg leading-none select-none self-start pt-0.5">
                    :
                  </span>
                )}
              </React.Fragment>
            ))}
          </div>
        </div>
      </div>

      {/* BOTTOM HALF (~205px): INTERACTIVE UP NEXT QUEUE */}
      <div className="flex-1 px-4 pb-3 pt-1 flex flex-col overflow-y-auto scrollbar-hide">
        {queueRows.length > 0 ? (
          <div className="divide-y divide-white/[0.06]">
            {queueRows.map((row) => {
              const thumbSrc = resolveImageUrl(
                row.posterPathOrUrl || row.backdropPathOrUrl,
                'w185'
              )
              const subtitleLabel =
                row.tab === 'episodes'
                  ? `${row.isCrossTab ? 'Ep' : 'Episode'} ${row.episodeNumber || 1} · ${formatShortDate(row.dateStr)}`
                  : `${row.isCrossTab ? 'Premiere' : 'Series Premiere'} · ${formatShortDate(row.dateStr)}`

              return (
                <div
                  key={row.key}
                  role="button"
                  tabIndex={0}
                  onClick={() => handleQueueClick(row)}
                  onMouseEnter={() => schedulePrefetchDrama(row.tmdbId)}
                  onMouseLeave={() => cancelPrefetchDrama(row.tmdbId)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' || e.key === ' ') {
                      e.preventDefault()
                      handleQueueClick(row)
                    }
                  }}
                  className="flex items-center gap-3 px-2 py-2.5 transition-colors duration-150 cursor-pointer hover:bg-white/[0.03] active:bg-white/[0.05]"
                >
                  <div className="relative w-8 h-11 rounded-md overflow-hidden shrink-0 ring-1 ring-white/10 bg-[#14141e]">
                    {thumbSrc && (
                      <img
                        src={thumbSrc}
                        alt={row.title}
                        loading="eager"
                        decoding="async"
                        onError={(e) => {
                          const proxy = getProxyImageUrl(thumbSrc, 185)
                          if (proxy && e.currentTarget.src !== proxy) {
                            e.currentTarget.src = proxy
                          }
                        }}
                        className="w-full h-full object-cover"
                      />
                    )}
                  </div>

                  <div className="flex-1 min-w-0">
                    <div className="text-[13px] font-semibold text-white/90 truncate leading-tight">
                      {row.title}
                    </div>
                    <div className="text-[11px] text-white/45 truncate mt-0.5">
                      {subtitleLabel}
                    </div>
                  </div>

                  <span className="text-xs font-semibold tabular-nums text-white/75 shrink-0">
                    {formatCompactCountdown(row.targetMs, nowMs)}
                  </span>
                </div>
              )
            })}
          </div>
        ) : (
          <div className="flex-1 flex items-center justify-center text-xs text-white/40">
            No additional upcoming releases
          </div>
        )}
      </div>
    </div>
  )
}
