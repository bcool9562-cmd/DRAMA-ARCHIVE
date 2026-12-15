'use client'

import { useEffect, useState, useMemo } from 'react'
import SafeImage from '@/components/ui/SafeImage'
import { resolveImageUrl, getProxyImageUrl } from '@/lib/image-utils'
import { X, Sparkles, ChevronRight } from 'lucide-react'
import { onArchiveSync, getSavedDramasSync, type UserDrama } from '@/lib/supabase/archive'
import { haptic } from '@/lib/haptics'

interface NotificationSheetProps {
  onClose: () => void
  onDramaClick: (tmdbId: number) => void
  savedDramas?: UserDrama[]
}

interface CountdownBadge {
  top: string
  bottom?: string
  urgent?: boolean
}

function getCountdownBadge(dateStr?: string | null): CountdownBadge {
  if (!dateStr) return { top: 'TBA', bottom: 'DATE' }
  const target = new Date(dateStr)
  if (isNaN(target.getTime())) return { top: dateStr }

  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const targetDay = new Date(target.getFullYear(), target.getMonth(), target.getDate()).getTime()
  const diffDays = Math.round((targetDay - today) / (1000 * 60 * 60 * 24))

  // Never show past dates in airing alerts
  if (diffDays <= 0) return { top: 'TODAY', urgent: true }
  if (diffDays === 1) return { top: 'TMRW', urgent: true }
  if (diffDays <= 90) return { top: String(diffDays), bottom: 'DAYS' }

  return {
    top: String(target.getDate()),
    bottom: target.toLocaleDateString('en-US', { month: 'short' }).toUpperCase(),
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
  kind,
  subtitle,
  dateStr,
  itemDelay,
  onSelect,
}: {
  drama: UserDrama
  kind: 'episode' | 'premiere'
  subtitle: string
  dateStr?: string | null
  itemDelay: string
  onSelect: () => void
}) {
  const countdown = getCountdownBadge(dateStr)
  const ambientPosterSrc = resolveImageUrl(drama.poster_url, 'w185')

  return (
    <div
      onClick={onSelect}
      style={{ animationDelay: itemDelay }}
      className="animate-alert-row relative overflow-hidden rounded-2xl bg-white/[0.04] hover:bg-white/[0.07] border border-white/[0.06] p-3.5 transition-all duration-200 group flex items-center gap-4 cursor-pointer active:scale-[0.99]"
    >
      {/* Whisper-subtle ambient glow sampled naturally from the drama poster */}
      {ambientPosterSrc && (
        <img
          src={ambientPosterSrc}
          aria-hidden
          alt=""
          onError={(e) => {
            const proxy = getProxyImageUrl(ambientPosterSrc, 185)
            if (proxy && e.currentTarget.src !== proxy) e.currentTarget.src = proxy
            else e.currentTarget.style.display = 'none'
          }}
          className="absolute -left-6 top-1/2 -translate-y-1/2 w-36 h-36 object-cover blur-3xl opacity-[0.16] pointer-events-none select-none"
        />
      )}

      {/* Left: Crisp 2:3 Poster Thumbnail */}
      <div className="relative z-10 w-12 h-[72px] rounded-lg overflow-hidden shadow-md ring-1 ring-white/15 shrink-0 bg-[#14141e]">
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

      {/* Middle Stack */}
      <div className="relative z-10 flex-1 min-w-0">
        <h4 className="text-[15px] font-semibold text-white truncate">
          {drama.title}
        </h4>
        {drama.native_title && (
          <p className="text-xs text-white/45 truncate mt-0.5">
            {drama.native_title}
          </p>
        )}
        <div
          className={`mt-2 inline-flex items-center gap-1.5 text-[11px] font-semibold tracking-wide uppercase ${
            kind === 'premiere' ? 'text-rose-400/90' : 'text-sky-400/90'
          }`}
        >
          {subtitle}
        </div>
      </div>

      {/* Right Countdown Block */}
      <div className="relative z-10 flex items-center gap-2.5 shrink-0">
        <div className="rounded-xl bg-white/[0.06] group-hover:bg-white/[0.1] border border-white/[0.08] px-3 py-2 min-w-[62px] text-center transition-colors flex flex-col items-center justify-center">
          {countdown.urgent ? (
            <span className="text-xs font-bold tracking-wide text-amber-300 leading-none">
              {countdown.top}
            </span>
          ) : (
            <span className="text-lg font-bold tabular-nums leading-none text-white">
              {countdown.top}
            </span>
          )}
          {countdown.bottom && (
            <span className="text-[9px] font-semibold tracking-[0.12em] uppercase text-white/45 mt-1 leading-none">
              {countdown.bottom}
            </span>
          )}
        </div>
        <ChevronRight className="w-4 h-4 text-white/30 group-hover:text-white/75 group-hover:translate-x-0.5 transition" />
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
      {/* Floating Frosted Glass Card with Smooth Entrance Animation (400ms cubic-bezier(0.16, 1, 0.3, 1)) */}
      <div
        className="fixed top-20 left-1/2 -translate-x-1/2 sm:left-auto sm:right-8 sm:translate-x-0 w-[calc(100vw-24px)] max-w-[420px] max-h-[80vh] flex flex-col overflow-hidden rounded-[24px] bg-[#121217]/95 backdrop-blur-2xl border border-white/[0.1] shadow-[0_24px_80px_rgba(0,0,0,0.8),inset_0_1px_0_rgba(255,255,255,0.08)] z-[125] animate-alerts-entrance max-sm:origin-top sm:origin-top-right"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Single Header Row */}
        <div className="px-5 py-4 border-b border-white/[0.08] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold tracking-tight text-white">
              Airing Alerts
            </h2>
            <span className="bg-white/[0.08] text-white/70 text-xs font-semibold px-2 py-0.5 rounded-full tabular-nums">
              {totalAlertsCount}
            </span>
          </div>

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

        {/* Content list */}
        <div className="flex-1 overflow-y-auto px-5 py-5 scrollbar-hide space-y-6">
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((i) => (
                <div
                  key={i}
                  className="h-[100px] rounded-2xl bg-white/[0.04] border border-white/[0.06] animate-pulse"
                />
              ))}
            </div>
          ) : totalAlertsCount === 0 ? (
            <div className="flex min-h-[40vh] flex-col items-center justify-center gap-3.5 text-center px-4">
              <div className="flex h-14 w-14 items-center justify-center rounded-2xl bg-white/[0.05] border border-white/[0.06]">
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
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40 mb-3">
                    Next Episodes
                  </h3>
                  <div className="space-y-2.5">
                    {newEpisodes.map((d) => (
                      <AiringAlertRow
                        key={`watching-${d.drama_id}`}
                        drama={d}
                        kind="episode"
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
                  <h3 className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/40 mb-3">
                    Upcoming Premieres
                  </h3>
                  <div className="space-y-2.5">
                    {upcomingPremieres.map((d) => (
                      <AiringAlertRow
                        key={`watchlist-${d.drama_id}`}
                        drama={d}
                        kind="premiere"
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
