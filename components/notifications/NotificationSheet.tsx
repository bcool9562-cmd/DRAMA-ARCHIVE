'use client'

import { useEffect, useState, useMemo } from 'react'
import SafeImage from '@/components/ui/SafeImage'
import { X, Sparkles, ChevronRight } from 'lucide-react'
import { onArchiveSync, getSavedDramasSync, type UserDrama } from '@/lib/supabase/archive'
import { haptic } from '@/lib/haptics'

interface NotificationSheetProps {
  onClose: () => void
  onDramaClick: (tmdbId: number) => void
  savedDramas?: UserDrama[]
}

function formatAiringCountdown(dateStr?: string | null): { text: string; isHot: boolean } {
  if (!dateStr) return { text: 'TBA', isHot: false }
  const target = new Date(dateStr)
  if (isNaN(target.getTime())) return { text: dateStr, isHot: false }

  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime()
  const diffDays = Math.round((targetDay - today) / (1000 * 60 * 60 * 24))

  if (diffDays === 0) return { text: 'Today', isHot: true }
  if (diffDays === 1) return { text: 'Tomorrow', isHot: true }
  if (diffDays > 1 && diffDays <= 7) return { text: `In ${diffDays} Days`, isHot: true }
  if (diffDays > 7 && diffDays <= 30) return { text: `In ${diffDays} Days`, isHot: false }
  // Never show past badges in airing alerts
  if (diffDays < 0) return { text: 'Today', isHot: true }

  return {
    text: target.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }),
    isHot: false,
  }
}

function getInitialAiringCache(currentSaved: UserDrama[]): UserDrama[] {
  if (typeof window !== 'undefined') {
    try {
      const saved = localStorage.getItem('scenova_airing_cache')
      if (saved) {
        const parsed = JSON.parse(saved)
        if (Array.isArray(parsed) && parsed.length > 0) {
          // Strictly filter cached alerts against current watchlist & watching dramas
          const watchlistIds = new Set(
            currentSaved.filter((s) => s.status === 'watchlist').map((s) => String(s.tmdb_id || s.drama_id))
          )
          const watchingIds = new Set(
            currentSaved.filter((s) => s.status === 'watching').map((s) => String(s.tmdb_id || s.drama_id))
          )
          return parsed.filter(
            (p) =>
              (p.status === 'watchlist' && watchlistIds.has(String(p.tmdb_id || p.drama_id))) ||
              (p.status === 'watching' && watchingIds.has(String(p.tmdb_id || p.drama_id)))
          )
        }
      }
    } catch { /* ignore */ }
  }
  return []
}

function AiringAlertRow({
  drama,
  subtitle,
  dateStr,
  itemDelay,
  onSelect,
}: {
  drama: UserDrama
  subtitle: string
  dateStr?: string | null
  itemDelay: string
  onSelect: () => void
}) {
  const countdown = formatAiringCountdown(dateStr)
  return (
    <div
      onClick={onSelect}
      style={{ animationDelay: itemDelay }}
      className="animate-alert-row p-3.5 hover:bg-white/[0.04] active:bg-white/[0.06] flex items-center justify-between gap-3.5 transition-colors cursor-pointer group"
    >
      {/* Left: Poster + Title + Native Title + Plain Metadata */}
      <div className="flex items-center gap-3 min-w-0">
        <div className="relative h-16 w-12 flex-shrink-0 overflow-hidden rounded-lg bg-[#14141e]">
          <SafeImage
            src={drama.poster_url}
            alt={drama.title}
            size="w342"
            proxyWidth={342}
            fill
            className="object-cover"
            sizes="48px"
            fallbackText="?"
          />
        </div>
        <div className="min-w-0 flex-1">
          <h4 className="text-[14px] font-bold text-white tracking-tight truncate group-hover:text-white/95 transition-colors">
            {drama.title}
          </h4>
          {drama.native_title && (
            <p className="text-[11px] text-white/40 truncate">
              {drama.native_title}
            </p>
          )}
          <p className="mt-1 text-xs text-white/50 truncate">{subtitle}</p>
        </div>
      </div>

      {/* Right: Crisp Countdown Text + Subtle Chevron */}
      <div className="flex items-center gap-1.5 flex-shrink-0">
        <span className="text-xs font-semibold text-white/90">
          {countdown.text}
        </span>
        <ChevronRight
          size={15}
          className="text-white/40 group-hover:text-white group-hover:translate-x-0.5 transition"
        />
      </div>
    </div>
  )
}

export default function NotificationSheet({
  onClose,
  onDramaClick,
  savedDramas: propSavedDramas,
}: NotificationSheetProps) {
  const [liveSavedDramas, setLiveSavedDramas] = useState<UserDrama[]>(
    () => propSavedDramas || getSavedDramasSync()
  )
  const [rawAlerts, setRawAlerts] = useState<UserDrama[]>(() =>
    getInitialAiringCache(liveSavedDramas)
  )
  const [loading, setLoading] = useState(
    rawAlerts.length === 0 &&
      liveSavedDramas.some((d) => d.status === 'watchlist' || d.status === 'watching')
  )

  // Keep liveSavedDramas strictly in sync with archive mutations across all tabs
  useEffect(() => {
    if (propSavedDramas) {
      setLiveSavedDramas(propSavedDramas)
    }
    const unsub = onArchiveSync((updated) => {
      setLiveSavedDramas(updated)
    })
    return () => unsub()
  }, [propSavedDramas])

  // Fetch or re-sync alerts whenever watchlist or watching list changes
  useEffect(() => {
    const activeWatching = liveSavedDramas.filter((d) => d.status === 'watching')
    const activeWatchlist = liveSavedDramas.filter((d) => d.status === 'watchlist')

    // If user has NO dramas in watching and NO dramas in watchlist, immediately show 0 alerts
    if (activeWatching.length === 0 && activeWatchlist.length === 0) {
      setRawAlerts([])
      setLoading(false)
      try {
        localStorage.removeItem('scenova_airing_cache')
      } catch { /* ignore */ }
      return
    }

    setLoading(true)
    fetch('/api/airing')
      .then((res) => (res.ok ? res.json() : []))
      .then((data) => {
        if (Array.isArray(data)) {
          setRawAlerts(data)
          try {
            localStorage.setItem('scenova_airing_cache', JSON.stringify(data))
          } catch { /* ignore */ }
        }
        setLoading(false)
      })
      .catch(() => setLoading(false))
  }, [liveSavedDramas.length])

  // STRICT RULE: Only show alerts for dramas currently in Watchlist or Watching
  const { newEpisodes, upcomingPremieres, totalAlertsCount } = useMemo(() => {
    const activeWatchlistIds = new Set(
      liveSavedDramas
        .filter((d) => d.status === 'watchlist')
        .map((d) => String(d.tmdb_id || d.drama_id))
    )
    const activeWatchingIds = new Set(
      liveSavedDramas
        .filter((d) => d.status === 'watching')
        .map((d) => String(d.tmdb_id || d.drama_id))
    )

    const nextEps = rawAlerts.filter(
      (d) => d.status === 'watching' && activeWatchingIds.has(String(d.tmdb_id || d.drama_id))
    )
    const premieres = rawAlerts.filter(
      (d) => d.status === 'watchlist' && activeWatchlistIds.has(String(d.tmdb_id || d.drama_id))
    )

    return {
      newEpisodes: nextEps,
      upcomingPremieres: premieres,
      totalAlertsCount: nextEps.length + premieres.length,
    }
  }, [rawAlerts, liveSavedDramas])

  // Cascade stagger counter shared across sections
  let staggerIndex = 0

  return (
    <div
      className="fixed inset-0 z-[120] bg-black/75 max-md:backdrop-blur-none md:backdrop-blur-md touch-manipulation transition-opacity duration-300"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose()
      }}
    >
      {/* Floating 4-Corner Rounded Glass Card with Smooth Entrance Animation (400ms cubic-bezier(0.16, 1, 0.3, 1)) */}
      <div
        className="fixed top-20 left-1/2 -translate-x-1/2 sm:left-auto sm:right-8 sm:translate-x-0 w-[calc(100vw-24px)] max-w-[420px] max-h-[80vh] flex flex-col overflow-hidden rounded-[28px] bg-[#0b0b0f]/95 max-md:backdrop-blur-none md:backdrop-blur-2xl border border-white/[0.10] shadow-[0_24px_60px_rgba(0,0,0,0.85)] z-[125] animate-alerts-entrance max-sm:origin-top sm:origin-top-right"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header Row: Title + Close Button */}
        <div className="px-5 pt-4 pb-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <h2 className="text-[18px] sm:text-[20px] font-bold tracking-tight text-white">
            Airing Alerts
          </h2>

          {/* Close button */}
          <button
            type="button"
            onClick={() => {
              haptic.light()
              onClose()
            }}
            className="flex w-8 h-8 items-center justify-center rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/70 hover:text-white transition active:scale-90 cursor-pointer"
            aria-label="Close"
          >
            <X size={16} />
          </button>
        </div>

        {/* Subtitle Bar */}
        <div className="px-5 py-2.5 bg-white/[0.02] border-b border-white/[0.06] flex items-center justify-between text-[11px] text-white/45">
          <span>Track upcoming episodes & series premieres</span>
          <span className="font-semibold text-white/60">
            {totalAlertsCount} {totalAlertsCount === 1 ? 'alert' : 'alerts'}
          </span>
        </div>

        {/* Content list */}
        <div className="flex-1 overflow-y-auto px-5 py-5 scrollbar-hide space-y-6">
          {loading ? (
            <div className="bg-[#0d0d10] border border-white/[0.08] rounded-2xl divide-y divide-white/[0.06] overflow-hidden">
              {[1, 2, 3].map((i) => (
                <div key={i} className="h-20 bg-white/[0.02] animate-pulse" />
              ))}
            </div>
          ) : totalAlertsCount === 0 ? (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3.5 text-center px-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.05]">
                <Sparkles size={24} className="text-white/50" />
              </div>
              <div>
                <p className="text-[15px] font-bold text-white">All Caught Up</p>
                <p className="mt-1 text-xs text-white/40 max-w-xs leading-relaxed">
                  Add upcoming dramas to your Watchlist or ongoing series to Currently Watching to track airings automatically.
                </p>
              </div>
            </div>
          ) : (
            <div className="space-y-6">
              {/* 1. Next Episodes (Ongoing Watching Dramas) */}
              {newEpisodes.length > 0 && (
                <div>
                  <h3 className="text-[13px] font-semibold text-white/70 tracking-tight mb-2.5">
                    Next Episodes
                  </h3>
                  <div className="bg-[#0d0d10] border border-white/[0.08] rounded-2xl divide-y divide-white/[0.06] overflow-hidden">
                    {newEpisodes.map((d) => (
                      <AiringAlertRow
                        key={`watching-${d.drama_id}`}
                        drama={d}
                        subtitle={`Episode ${d.next_episode_number || d.watched_episodes || 1}`}
                        dateStr={d.next_episode_date}
                        itemDelay={`${staggerIndex++ * 35}ms`}
                        onSelect={() => {
                          haptic.light()
                          onDramaClick(d.tmdb_id)
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}

              {/* 2. Upcoming Premieres (Watchlist Dramas) */}
              {upcomingPremieres.length > 0 && (
                <div>
                  <h3 className="text-[13px] font-semibold text-white/70 tracking-tight mb-2.5">
                    Upcoming Premieres
                  </h3>
                  <div className="bg-[#0d0d10] border border-white/[0.08] rounded-2xl divide-y divide-white/[0.06] overflow-hidden">
                    {upcomingPremieres.map((d) => (
                      <AiringAlertRow
                        key={`watchlist-${d.drama_id}`}
                        drama={d}
                        subtitle="Series Premiere"
                        dateStr={d.first_air_date}
                        itemDelay={`${staggerIndex++ * 35}ms`}
                        onSelect={() => {
                          haptic.light()
                          onDramaClick(d.tmdb_id)
                        }}
                      />
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
