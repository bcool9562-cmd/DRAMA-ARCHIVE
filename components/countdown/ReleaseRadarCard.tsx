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
  logoUrl: string
  network: string
  networkLogoUrl: string
  discoverDrama?: Drama
}

interface ResolvedMediaEntry {
  backdropUrl?: string
  posterUrl?: string
  logoUrl?: string | null
  network?: string | null
  networkLogoUrl?: string | null
}

const DEFAULT_RADAR_ACCENT = '#fb7185'
const accentCache = new Map<string, string>()
const pendingAccentMap = new Map<string, Promise<string>>()

function rgbToHsl(r: number, g: number, b: number): [number, number, number] {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const l = (max + min) / 2
  if (max === min) return [0, 0, l]
  const d = max - min
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min)
  let h = 0
  if (max === rn) h = (gn - bn) / d + (gn < bn ? 6 : 0)
  else if (max === gn) h = (bn - rn) / d + 2
  else h = (rn - gn) / d + 4
  return [h / 6, s, l]
}

function hslToHex(h: number, s: number, l: number): string {
  const hue2rgb = (p: number, q: number, t: number) => {
    let tn = t
    if (tn < 0) tn += 1
    if (tn > 1) tn -= 1
    if (tn < 1 / 6) return p + (q - p) * 6 * tn
    if (tn < 1 / 2) return q
    if (tn < 2 / 3) return p + (q - p) * (2 / 3 - tn) * 6
    return p
  }
  const q = l < 0.5 ? l * (1 + s) : l + s - l * s
  const p = 2 * l - q
  const r = Math.round(hue2rgb(p, q, h + 1 / 3) * 255)
  const g = Math.round(hue2rgb(p, q, h) * 255)
  const b = Math.round(hue2rgb(p, q, h - 1 / 3) * 255)
  const toHex = (n: number) => n.toString(16).padStart(2, '0')
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`
}

async function sampleAccentFromImageUrl(url: string): Promise<string> {
  if (typeof window === 'undefined' || !url) return DEFAULT_RADAR_ACCENT
  const cached = accentCache.get(url)
  if (cached) return cached

  const existing = pendingAccentMap.get(url)
  if (existing) return existing

  const task = (async () => {
    const loadImg = (src: string) =>
      new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image()
        img.crossOrigin = 'anonymous'
        img.decoding = 'async'
        img.onload = () => resolve(img)
        img.onerror = () => reject(new Error('Image load error'))
        img.src = src
      })

    try {
      let img: HTMLImageElement
      try {
        img = await loadImg(url)
      } catch {
        const proxied = getProxyImageUrl(url, 342)
        if (!proxied || proxied === url) return DEFAULT_RADAR_ACCENT
        img = await loadImg(proxied)
      }

      const size = 24
      const canvas = document.createElement('canvas')
      canvas.width = size
      canvas.height = size
      const ctx = canvas.getContext('2d', { willReadFrequently: true })
      if (!ctx) return DEFAULT_RADAR_ACCENT

      ctx.drawImage(img, 0, 0, size, size)
      const data = ctx.getImageData(0, 0, size, size).data

      const binCount = 24
      const binWeight = new Float32Array(binCount)
      const binHueSum = new Float32Array(binCount)
      const binSatSum = new Float32Array(binCount)

      for (let i = 0; i < data.length; i += 4) {
        if (data[i + 3] < 180) continue
        const [h, s, l] = rgbToHsl(data[i], data[i + 1], data[i + 2])
        if (l < 0.14 || l > 0.88 || s < 0.22) continue
        if (s < 0.34 && l < 0.35) continue // skip muddy brown/taupe tones

        const bin = Math.min(binCount - 1, Math.floor(h * binCount))
        const w = s * (1 - Math.abs(l - 0.52) * 0.9)
        binWeight[bin] += w
        binHueSum[bin] += h * w
        binSatSum[bin] += s * w
      }

      let bestBin = -1
      let bestScore = 0
      for (let b = 0; b < binCount; b++) {
        if (binWeight[b] > bestScore) {
          bestScore = binWeight[b]
          bestBin = b
        }
      }

      if (bestBin === -1 || bestScore <= 0) {
        accentCache.set(url, DEFAULT_RADAR_ACCENT)
        return DEFAULT_RADAR_ACCENT
      }

      const avgH = binHueSum[bestBin] / binWeight[bestBin]
      const avgS = binSatSum[bestBin] / binWeight[bestBin]
      const clampedS = Math.max(0.65, Math.min(0.88, avgS * 1.15))
      // Slightly lift cool blue/violet lightness so it pops crisply on dark obsidian
      const minL = avgH > 0.52 && avgH < 0.82 ? 0.66 : 0.62
      const clampedL = Math.max(minL, Math.min(0.74, minL + 0.06))
      const hex = hslToHex(avgH, clampedS, clampedL)
      accentCache.set(url, hex)
      return hex
    } catch {
      accentCache.set(url, DEFAULT_RADAR_ACCENT)
      return DEFAULT_RADAR_ACCENT
    } finally {
      pendingAccentMap.delete(url)
    }
  })()

  pendingAccentMap.set(url, task)
  return task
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
    Record<number, ResolvedMediaEntry>
  >({})
  const fetchedMediaRef = useRef<Set<number>>(new Set())
  const fetchedLogoRef = useRef<Set<number>>(new Set())
  const [accentByKey, setAccentByKey] = useState<Record<string, string>>({})
  const accentByKeyRef = useRef(accentByKey)
  accentByKeyRef.current = accentByKey
  const resolvedMediaRef = useRef(resolvedMedia)
  resolvedMediaRef.current = resolvedMedia
  const isMountedRef = useRef(true)
  const [failedLogoUrls, setFailedLogoUrls] = useState<Record<string, true>>({})
  const [failedNetworkLogos, setFailedNetworkLogos] = useState<Record<string, true>>({})

  useEffect(() => {
    isMountedRef.current = true
    return () => {
      isMountedRef.current = false
    }
  }, [])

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
      const media = resolvedMedia[tmdbId]
      const backdropPathOrUrl =
        media?.backdropUrl ||
        alert.backdrop_url ||
        alert.backdrop ||
        disc?.backdropUrl ||
        ''
      const posterPathOrUrl =
        media?.posterUrl ||
        alert.poster_url ||
        alert.poster ||
        disc?.posterUrl ||
        ''
      const logoUrl =
        (media && media.logoUrl !== undefined ? media.logoUrl : undefined) ??
        alert.logo_url ??
        disc?.logoUrl ??
        ''
      const network =
        (media && media.network !== undefined ? media.network : undefined) ??
        alert.network ??
        disc?.network ??
        ''
      const networkLogoUrl =
        (media && media.networkLogoUrl !== undefined
          ? media.networkLogoUrl
          : undefined) ??
        alert.network_logo_url ??
        disc?.networkLogoUrl ??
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
          logoUrl: logoUrl || '',
          network: network || '',
          networkLogoUrl: networkLogoUrl || '',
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
          logoUrl: logoUrl || '',
          network: network || '',
          networkLogoUrl: networkLogoUrl || '',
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
      const media = resolvedMedia[tmdbId]
      seenPrem.add(tmdbId)
      premieresList.push({
        key: `prem-${tmdbId}`,
        tmdbId,
        title: d.title,
        tab: 'premieres',
        dateStr: d.first_air_date,
        targetMs,
        backdropPathOrUrl: media?.backdropUrl || disc?.backdropUrl || '',
        posterPathOrUrl: media?.posterUrl || d.poster_url || disc?.posterUrl || '',
        logoUrl: (media?.logoUrl !== undefined ? media.logoUrl : disc?.logoUrl) || '',
        network: (media?.network !== undefined ? media.network : disc?.network) || '',
        networkLogoUrl:
          (media?.networkLogoUrl !== undefined ? media.networkLogoUrl : disc?.networkLogoUrl) || '',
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
      const media = resolvedMedia[d.tmdbId]
      seenBackfill.add(d.tmdbId)
      backfillCandidates.push({
        key: `prem-disc-${d.tmdbId}`,
        tmdbId: d.tmdbId,
        title: d.title,
        tab: 'premieres',
        dateStr: d.firstAirDate,
        targetMs,
        backdropPathOrUrl: media?.backdropUrl || d.backdropUrl || '',
        posterPathOrUrl: media?.posterUrl || d.posterUrl || '',
        logoUrl: (media?.logoUrl !== undefined ? media.logoUrl : d.logoUrl) || '',
        network: (media?.network !== undefined ? media.network : d.network) || '',
        networkLogoUrl:
          (media?.networkLogoUrl !== undefined ? media.networkLogoUrl : d.networkLogoUrl) || '',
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

  // Resolve missing backdrops, official TMDB logos, networks, and sample artwork accents
  useEffect(() => {
    const targets = activeHero ? [activeHero, ...railItems] : railItems

    const ensureLogoOnly = (tmdbId: number) => {
      if (!tmdbId || fetchedLogoRef.current.has(tmdbId)) return
      fetchedLogoRef.current.add(tmdbId)
      fetch(`/api/drama/${tmdbId}/logo`)
        .then((r) => (r.ok ? r.json() : null))
        .then((data) => {
          if (!isMountedRef.current) return
          const fetchedLogo = typeof data?.logoUrl === 'string' ? data.logoUrl : ''
          setResolvedMedia((prev) => ({
            ...prev,
            [tmdbId]: {
              ...prev[tmdbId],
              logoUrl: fetchedLogo || null,
            },
          }))
        })
        .catch(() => {
          if (!isMountedRef.current) return
          setResolvedMedia((prev) => ({
            ...prev,
            [tmdbId]: {
              ...prev[tmdbId],
              logoUrl: null,
            },
          }))
        })
    }

    for (const item of targets) {
      if (typeof window !== 'undefined') {
        if (item.backdropPathOrUrl) {
          const w1280 = resolveImageUrl(item.backdropPathOrUrl, 'w1280')
          if (w1280) {
            const pre = new Image()
            pre.src = w1280
          }
        }
        if (item.logoUrl) {
          const preLogo = new Image()
          preLogo.src = item.logoUrl
        }
        const sampleSrc = resolveImageUrl(
          item.backdropPathOrUrl || item.posterPathOrUrl,
          'w342'
        )
        if (sampleSrc && !accentByKeyRef.current[item.key]) {
          sampleAccentFromImageUrl(sampleSrc).then((hex) => {
            if (!isMountedRef.current) return
            setAccentByKey((prev) => (prev[item.key] === hex ? prev : { ...prev, [item.key]: hex }))
          })
        }
      }

      if (!item.tmdbId) continue

      const existing = resolvedMediaRef.current[item.tmdbId]
      const needsDetail =
        (!item.backdropPathOrUrl ||
          !item.posterPathOrUrl ||
          (!item.network && existing?.network === undefined)) &&
        !fetchedMediaRef.current.has(item.tmdbId)

      if (needsDetail) {
        fetchedMediaRef.current.add(item.tmdbId)
        fetchDramaDetailCached(item.tmdbId)
          .then((detail) => {
            if (!isMountedRef.current) return
            if (detail) {
              setResolvedMedia((prev) => ({
                ...prev,
                [item.tmdbId]: {
                  ...prev[item.tmdbId],
                  backdropUrl: detail.backdropUrl || detail.posterUrl || prev[item.tmdbId]?.backdropUrl,
                  posterUrl: detail.posterUrl || prev[item.tmdbId]?.posterUrl,
                  logoUrl: detail.logoUrl || prev[item.tmdbId]?.logoUrl || undefined,
                  network: detail.network ?? null,
                  networkLogoUrl: detail.networkLogoUrl ?? null,
                },
              }))
            }
            if (!detail?.logoUrl) {
              ensureLogoOnly(item.tmdbId)
            }
          })
          .catch(() => {
            if (isMountedRef.current && !item.logoUrl) ensureLogoOnly(item.tmdbId)
          })
      } else if (!item.logoUrl && existing?.logoUrl === undefined) {
        ensureLogoOnly(item.tmdbId)
      }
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
          logoUrl: item.logoUrl || undefined,
          network: item.network || undefined,
          networkLogoUrl: item.networkLogoUrl || undefined,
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
        <div className="flex items-center gap-2.5 w-full">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="h-[58px] flex-1 rounded-xl bg-white/[0.05] animate-pulse" />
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
  const activeAccent = accentByKey[activeHero.key] || DEFAULT_RADAR_ACCENT
  const showOfficialLogo = Boolean(activeHero.logoUrl && !failedLogoUrls[activeHero.logoUrl])
  const showNetworkLogo = Boolean(
    activeHero.networkLogoUrl && !failedNetworkLogos[activeHero.networkLogoUrl]
  )

  return (
    <div
      style={{ '--radar-accent': activeAccent } as React.CSSProperties}
      className="group/stage relative overflow-hidden rounded-[28px] bg-[#0c0c0f] h-[460px] w-full flex flex-col shadow-2xl select-none touch-manipulation"
    >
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

      {/* Whisper-subtle artwork-adaptive ambient edge wash tucked behind lower-left countdown */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -bottom-24 -left-14 w-[360px] h-[250px] rounded-full blur-[75px] opacity-[0.18] transition-colors duration-700 z-[1]"
        style={{ backgroundColor: 'var(--radar-accent)' }}
      />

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
        <div className="pointer-events-auto inline-flex items-center gap-1 p-1 rounded-full bg-black/40 backdrop-blur-xl ring-1 ring-white/[0.12]">
          <button
            type="button"
            onClick={() => handleSelectTab('episodes')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs cursor-pointer transition-[background-color,color,transform,box-shadow] duration-200 active:scale-[0.97] ${
              activeTab === 'episodes'
                ? 'bg-white/[0.16] text-white font-semibold ring-1 ring-white/25 backdrop-blur-xl shadow-sm'
                : 'text-white/70 hover:text-white font-medium'
            }`}
          >
            {activeTab === 'episodes' && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-500"
                style={{
                  backgroundColor: 'var(--radar-accent)',
                  boxShadow: '0 0 8px var(--radar-accent)',
                }}
              />
            )}
            <span>Next Episodes</span>
            <span className="tabular-nums opacity-60">{nextEpisodes.length}</span>
          </button>
          <button
            type="button"
            onClick={() => handleSelectTab('premieres')}
            className={`inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-full text-xs cursor-pointer transition-[background-color,color,transform,box-shadow] duration-200 active:scale-[0.97] ${
              activeTab === 'premieres'
                ? 'bg-white/[0.16] text-white font-semibold ring-1 ring-white/25 backdrop-blur-xl shadow-sm'
                : 'text-white/70 hover:text-white font-medium'
            }`}
          >
            {activeTab === 'premieres' && (
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0 transition-colors duration-500"
                style={{
                  backgroundColor: 'var(--radar-accent)',
                  boxShadow: '0 0 8px var(--radar-accent)',
                }}
              />
            )}
            <span>Premieres</span>
            <span className="tabular-nums opacity-60">{premieres.length}</span>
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

      {/* CENTER-BOTTOM OFFICIAL LOGO / TITLE & FROSTED GLASS COUNTDOWN */}
      <div className="mt-auto px-6 pb-4 relative z-10 pointer-events-none">
        <div className="flex items-center gap-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/80 flex-wrap">
          <span
            className="w-1.5 h-1.5 rounded-full shrink-0 animate-pulse transition-colors duration-500"
            style={{
              backgroundColor: 'var(--radar-accent)',
              boxShadow: '0 0 8px var(--radar-accent)',
            }}
          />
          <span>
            {activeHero.tab === 'episodes'
              ? `EPISODE ${activeHero.episodeNumber || 1}`
              : 'SERIES PREMIERE'}
          </span>
          <span
            className="opacity-85 transition-colors duration-500"
            style={{ color: 'var(--radar-accent)' }}
          >
            ·
          </span>
          <span>{shortDateLabel}</span>
          {activeHero.network && (
            <>
              <span
                className="opacity-85 transition-colors duration-500"
                style={{ color: 'var(--radar-accent)' }}
              >
                ·
              </span>
              {showNetworkLogo ? (
                <img
                  src={activeHero.networkLogoUrl}
                  alt={activeHero.network}
                  loading="eager"
                  decoding="async"
                  onError={() =>
                    setFailedNetworkLogos((prev) => ({
                      ...prev,
                      [activeHero.networkLogoUrl]: true,
                    }))
                  }
                  className="h-3 w-auto max-w-[72px] object-contain brightness-0 invert opacity-90 drop-shadow-[0_1px_4px_rgba(0,0,0,0.65)]"
                />
              ) : (
                <span className="text-white/85 tracking-[0.12em]">{activeHero.network}</span>
              )}
            </>
          )}
        </div>

        <div className="mt-2 min-h-[40px] flex items-center">
          {showOfficialLogo ? (
            <img
              key={activeHero.logoUrl}
              src={activeHero.logoUrl}
              alt={activeHero.title}
              loading="eager"
              decoding="async"
              onError={() =>
                setFailedLogoUrls((prev) => ({
                  ...prev,
                  [activeHero.logoUrl]: true,
                }))
              }
              className="max-h-[56px] max-w-[260px] w-auto object-contain object-left drop-shadow-[0_4px_16px_rgba(0,0,0,0.85)]"
            />
          ) : (
            <h2 className="text-3xl font-bold tracking-tight text-white leading-tight drop-shadow-[0_2px_12px_rgba(0,0,0,0.6)] truncate">
              {activeHero.title}
            </h2>
          )}
        </div>

        <div className="mt-3.5 inline-flex items-center gap-2 tabular-nums">
          {heroUnits.map((unit) => (
            <div
              key={unit.label}
              className="relative overflow-hidden min-w-[58px] px-2.5 py-2 rounded-xl bg-black/40 backdrop-blur-xl ring-1 ring-white/[0.14] text-center shadow-[0_8px_24px_rgba(0,0,0,0.35)]"
            >
              <span
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-1.5 top-0 h-px opacity-30 transition-colors duration-500"
                style={{ backgroundColor: 'var(--radar-accent)' }}
              />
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

      {/* BALANCED BOTTOM FLOATING POSTER SWITCHER RAIL */}
      {railItems.length > 0 && (
        <div className="px-6 pb-5 pt-2 relative z-10">
          <div className="flex items-center gap-2.5 w-full">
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
                  style={
                    isActive
                      ? {
                          boxShadow:
                            '0 0 0 2px var(--radar-accent), 0 10px 24px rgba(0, 0, 0, 0.45)',
                        }
                      : undefined
                  }
                  className={`relative h-[58px] rounded-xl overflow-hidden cursor-pointer text-left bg-[#121218] transition-[transform,opacity,box-shadow] duration-200 ease-out active:scale-[0.98] ${
                    railItems.length === 1 ? 'w-48 max-w-[210px]' : 'flex-1 min-w-0'
                  } ${
                    isActive
                      ? 'scale-[1.02] opacity-100'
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
