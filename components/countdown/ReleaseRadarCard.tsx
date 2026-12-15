'use client'

import React, { useEffect, useMemo, useRef, useState } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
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
  if (days >= 1) return `${days}d`
  if (hours >= 1) return `${hours}h`
  return `${Math.max(1, minutes)}m`
}

export default function ReleaseRadarCard({
  userDramas,
  discoverData,
  onOpenDrama,
}: ReleaseRadarCardProps) {
  const initialStore = getCachedAiringAlertsSync(userDramas)
  const reduceMotion = useReducedMotion()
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

  const railItems = useMemo(() => {
    const source = activePool.length > 0 ? activePool : otherPool
    const items: RadarItem[] = []
    const usedIds = new Set<number>()
    for (const item of source) {
      if (items.length >= 4) break
      if (usedIds.has(item.tmdbId)) continue
      usedIds.add(item.tmdbId)
      items.push(item)
    }
    return items
  }, [activePool, otherPool])

  const activeHero = useMemo(() => {
    if (railItems.length === 0) return otherPool[0] || null
    const found = selectedHeroKey ? railItems.find((i) => i.key === selectedHeroKey) : null
    return found || railItems[0]
  }, [railItems, otherPool, selectedHeroKey])

  // Fetch missing w1280 backdrop / w342 poster for visible hero & rail cards, and preload hero backdrops
  useEffect(() => {
    const targets = activeHero ? [activeHero, ...railItems] : railItems
    for (const item of targets) {
      if (item.backdropPathOrUrl && typeof window !== 'undefined') {
        const w1280 = resolveImageUrl(item.backdropPathOrUrl, 'w1280')
        if (w1280) {
          const pre = new Image()
          pre.src = w1280
        }
      }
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
  }, [activeHero, railItems])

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

  function handleRailClick(item: RadarItem) {
    haptic.light()
    if (activeHero && item.key === activeHero.key) {
      handleOpenHeroDrama(item)
      return
    }
    if (item.tab !== activeTab) {
      userPickedTabRef.current = true
      setActiveTab(item.tab)
    }
    setSelectedHeroKey(item.key)
  }

  if (!activeHero) {
    return (
      <div className="relative overflow-hidden rounded-[28px] bg-[#0c0c0f] ring-1 ring-inset ring-white/[0.12] h-[460px] w-full flex flex-col justify-end p-6 shadow-2xl">
        <div className="space-y-3 mb-5">
          <div className="h-3 w-28 rounded bg-white/[0.06] animate-pulse" />
          <div className="h-8 w-64 rounded-lg bg-white/[0.08] animate-pulse" />
          <div className="flex gap-2">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="w-[58px] h-[52px] rounded-xl bg-white/[0.06] animate-pulse" />
            ))}
          </div>
        </div>
        <div className="grid grid-cols-4 gap-2.5">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[58px] rounded-xl bg-white/[0.05] animate-pulse" />
          ))}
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
    <div className="group/stage relative overflow-hidden rounded-[28px] bg-[#0c0c0f] h-[460px] w-full flex flex-col shadow-2xl select-none touch-manipulation">
      {/* FULL-BLEED 460px ARTWORK WITH SMOOTH CROSSFADE */}
      <AnimatePresence mode="sync" initial={false}>
        {heroBgSrc && (
          <motion.img
            key={activeHero.key}
            src={heroBgSrc}
            alt={activeHero.title}
            loading="eager"
            decoding="async"
            initial={reduceMotion ? { opacity: 1, scale: 1 } : { opacity: 0, scale: 1.04 }}
            animate={{ opacity: 1, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0 }}
            transition={{ duration: reduceMotion ? 0 : 0.5, ease: [0.22, 1, 0.36, 1] }}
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
            className="pointer-events-none absolute inset-0 w-full h-full object-cover object-[50%_20%]"
          />
        )}
      </AnimatePresence>

      {/* Cinematic readability scrims keeping upper artwork vivid */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/40 to-black/20 z-[1]" />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/65 via-black/20 to-transparent z-[1]" />

      {/* Full-bleed clickable backdrop canvas opening active drama details */}
      <div
        role="button"
        tabIndex={0}
        aria-label={`Open ${activeHero.title} details`}
        onClick={() => handleOpenHeroDrama(activeHero)}
        onMouseEnter={() => schedulePrefetchDrama(activeHero.tmdbId)}
        onMouseLeave={() => cancelPrefetchDrama(activeHero.tmdbId)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault()
            handleOpenHeroDrama(activeHero)
          }
        }}
        className="absolute inset-0 z-[2] cursor-pointer"
      />

      {/* TOP SWITCHER & GHOST DETAILS TRIGGER */}
      <div className="px-6 pt-5 relative z-10 flex items-center justify-between gap-2 pointer-events-none">
        <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-full bg-black/35 backdrop-blur-xl ring-1 ring-white/[0.1]">
          <button
            type="button"
            onClick={() => handleSelectTab('episodes')}
            className={`px-3.5 py-1.5 rounded-full text-xs cursor-pointer transition-[background-color,color,transform] duration-200 active:scale-[0.97] ${
              activeTab === 'episodes'
                ? 'bg-white text-black font-semibold shadow-sm'
                : 'text-white/75 hover:text-white font-medium'
            }`}
          >
            Next Episodes <span className="ml-1 tabular-nums opacity-65">{nextEpisodes.length}</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectTab('premieres')}
            className={`px-3.5 py-1.5 rounded-full text-xs cursor-pointer transition-[background-color,color,transform] duration-200 active:scale-[0.97] ${
              activeTab === 'premieres'
                ? 'bg-white text-black font-semibold shadow-sm'
                : 'text-white/75 hover:text-white font-medium'
            }`}
          >
            Premieres <span className="ml-1 tabular-nums opacity-65">{premieres.length}</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => handleOpenHeroDrama(activeHero)}
          className="pointer-events-auto text-xs font-medium text-white/70 hover:text-white opacity-0 group-hover/stage:opacity-100 transition-opacity duration-200 cursor-pointer px-2 py-1"
        >
          Open ↗
        </button>
      </div>

      {/* CENTER-BOTTOM CINEMATIC TITLE & FROSTED GLASS COUNTDOWN */}
      <div className="mt-auto px-6 pb-4 relative z-10 pointer-events-none">
        <div className="text-[11px] font-semibold uppercase tracking-[0.16em] text-white/75">
          {eyebrowText}
        </div>

        <h2 className="text-3xl font-bold tracking-tight text-white leading-tight drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)] truncate mt-1">
          {activeHero.title}
        </h2>

        <div className="mt-3.5 inline-flex items-center gap-2 tabular-nums">
          {heroUnits.map((unit) => (
            <div
              key={unit.label}
              className="min-w-[58px] px-2.5 py-2 rounded-xl bg-black/40 backdrop-blur-xl ring-1 ring-white/[0.14] text-center shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
            >
              <div className="text-[22px] font-bold tabular-nums leading-none text-white">
                {unit.value}
              </div>
              <div className="mt-1 text-[8px] font-semibold uppercase tracking-[0.16em] text-white/55 leading-none">
                {unit.label}
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* BOTTOM FLOATING POSTER SWITCHER RAIL */}
      {railItems.length > 0 && (
        <div className="px-6 pb-5 pt-2 relative z-10">
          <div className={railItems.length === 1 ? 'flex gap-2.5' : 'grid grid-cols-2 sm:grid-cols-4 gap-2.5'}>
            {railItems.map((item) => {
              const isActive = item.key === activeHero.key
              const w780Rail = item.backdropPathOrUrl
                ? resolveImageUrl(item.backdropPathOrUrl, 'w780')
                : ''
              const posterRail = item.posterPathOrUrl
                ? resolveImageUrl(item.posterPathOrUrl, 'w342')
                : ''
              const thumbSrc = w780Rail || posterRail

              return (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => handleRailClick(item)}
                  onMouseEnter={() => schedulePrefetchDrama(item.tmdbId)}
                  onMouseLeave={() => cancelPrefetchDrama(item.tmdbId)}
                  className={`relative h-[58px] rounded-xl overflow-hidden cursor-pointer text-left bg-[#121218] transition-[transform,opacity,box-shadow] duration-200 ease-out active:scale-[0.98] ${
                    railItems.length === 1 ? 'w-44' : 'w-full'
                  } ${
                    isActive
                      ? 'ring-2 ring-white/90 scale-[1.02] opacity-100 shadow-lg'
                      : 'ring-1 ring-white/15 opacity-65 hover:opacity-100'
                  }`}
                >
                  {thumbSrc && (
                    <img
                      src={thumbSrc}
                      alt={item.title}
                      loading="eager"
                      decoding="async"
                      onError={(e) => {
                        const img = e.currentTarget
                        const cur = img.currentSrc || img.src
                        if (posterRail && cur !== posterRail && !cur.includes('wsrv.nl')) {
                          img.src = posterRail
                          return
                        }
                        const proxy = getProxyImageUrl(thumbSrc, 342)
                        if (proxy && cur !== proxy) {
                          img.src = proxy
                        }
                      }}
                      className="absolute inset-0 w-full h-full object-cover object-[50%_25%]"
                    />
                  )}
                  <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/35 to-black/15" />

                  <div className="relative z-10 h-full flex flex-col justify-end px-2.5 pb-1.5 min-w-0">
                    <div className="text-[11px] font-semibold text-white truncate leading-tight">
                      {item.title}
                    </div>
                    <div className="text-[10px] text-white/70 tabular-nums leading-tight">
                      {formatCompactCountdown(item.targetMs, nowMs)}
                    </div>
                  </div>
                </button>
              )
            })}
          </div>
        </div>
      )}

      {/* Razor-thin inner glass edge across entire full-bleed card */}
      <div className="pointer-events-none absolute inset-0 rounded-[28px] ring-1 ring-inset ring-white/[0.12] z-20" />
    </div>
  )
}
