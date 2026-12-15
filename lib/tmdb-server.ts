import {
  tmdbFetch,
  type Drama,
  type TmdbCastMember,
  type TmdbCrewMember,
  type TmdbImage,
  type TmdbSeasonDetail,
} from '@/lib/tmdb'

interface RawTmdbGenre {
  id: number
  name: string
}

interface RawTmdbKeyword {
  id: number
  name: string
}

interface RawTmdbNetwork {
  id: number
  name: string
  logo_path?: string | null
}

interface RawTmdbDetail {
  id: number
  name?: string
  title?: string
  original_name?: string
  original_title?: string
  poster_path: string | null
  backdrop_path: string | null
  first_air_date?: string
  release_date?: string
  last_air_date?: string
  vote_average?: number
  number_of_episodes?: number
  episode_run_time?: number[]
  runtime?: number
  origin_country?: string[]
  original_language?: string
  overview?: string
  status?: string
  in_production?: boolean
  networks?: RawTmdbNetwork[]
  genres?: RawTmdbGenre[]
  keywords?: {
    results?: RawTmdbKeyword[]
    keywords?: RawTmdbKeyword[]
  }
  credits?: {
    cast?: TmdbCastMember[]
    crew?: TmdbCrewMember[]
  }
  images?: {
    backdrops?: TmdbImage[]
    posters?: TmdbImage[]
    logos?: TmdbImage[]
  }
  next_episode_to_air?: {
    air_date?: string
    episode_number?: number
  } | null
}

function getSeoulTodayStr(): string {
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

async function fetchTmdbDirect<T>(
  endpoint: string,
  params: Record<string, string>,
  revalidateSeconds: number,
  timeoutMs: number
): Promise<T | null> {
  if (Boolean(process.env.VERCEL)) {
    const key = process.env.TMDB_API_KEY?.trim() || '33df8df6b794c2985e67f01fa46775c3'
    const url = new URL(`https://api.themoviedb.org/3${endpoint}`)
    url.searchParams.set('api_key', key)
    for (const [k, v] of Object.entries(params)) {
      url.searchParams.set(k, v)
    }
    try {
      const res = await fetch(url.toString(), {
        next: { revalidate: revalidateSeconds },
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (res.ok) {
        return (await res.json()) as T
      }
      return null
    } catch {
      return null
    }
  }

  let timer: ReturnType<typeof setTimeout> | undefined
  try {
    const timeoutPromise = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs)
    })
    return await Promise.race([tmdbFetch<T>(endpoint, params), timeoutPromise])
  } finally {
    if (timer) clearTimeout(timer)
  }
}

function resolveCountry(originCountry?: string[], lang?: string): string {
  if (originCountry && originCountry.length > 0) return originCountry[0]
  if (lang === 'ko') return 'KR'
  if (lang === 'ja') return 'JP'
  if (lang === 'zh' || lang === 'cn') return 'CN'
  if (lang === 'th') return 'TH'
  return 'KR'
}

function resolveAiringStatus(d: RawTmdbDetail): Drama['airingStatus'] {
  const status = String(d.status || '').toLowerCase()
  if (status === 'ended' || status === 'canceled' || status === 'cancelled') {
    return 'completed'
  }
  const firstAir = d.first_air_date || d.release_date || ''
  const today = getSeoulTodayStr()
  if (!firstAir || firstAir > today) {
    return 'upcoming'
  }
  if (
    status === 'returning series' ||
    status === 'in production' ||
    Boolean(d.in_production) ||
    Boolean(d.next_episode_to_air?.air_date)
  ) {
    return 'ongoing'
  }
  return 'completed'
}

function logoLanguageRank(lang: string | null | undefined): number {
  if (lang === 'en') return 3
  if (lang === 'ko' || lang === 'zh' || lang === 'ja') return 2
  if (lang === null || lang === undefined || lang === '') return 1
  return 0
}

/**
 * Pick the best transparent title logo from TMDB `logos` (prefer `en` PNGs, highest vote_average & width, fallback to ko/zh/ja/null).
 */
export function pickBestTitleLogo(logos?: TmdbImage[]): string {
  if (!Array.isArray(logos) || logos.length === 0) return ''
  const valid = logos.filter((l) => Boolean(l?.file_path))
  if (valid.length === 0) return ''

  const sorted = [...valid].sort((a, b) => {
    const langDiff = logoLanguageRank(b.iso_639_1) - logoLanguageRank(a.iso_639_1)
    if (langDiff !== 0) return langDiff

    const aPng = a.file_path.toLowerCase().endsWith('.svg') ? 0 : 1
    const bPng = b.file_path.toLowerCase().endsWith('.svg') ? 0 : 1
    if (bPng !== aPng) return bPng - aPng

    const voteDiff = (b.vote_average || 0) - (a.vote_average || 0)
    if (voteDiff !== 0) return voteDiff

    return (b.width || 0) - (a.width || 0)
  })

  const best = sorted[0]
  if (!best?.file_path) return ''
  if (best.file_path.toLowerCase().endsWith('.svg')) {
    return `https://image.tmdb.org/t/p/original${best.file_path}`
  }
  return `https://image.tmdb.org/t/p/w500${best.file_path}`
}

function mapDetailToDrama(d: RawTmdbDetail): Drama & { status?: string } {
  const title = d.name || d.title || ''
  const orig = d.original_name || d.original_title || ''
  const nativeTitle = orig && orig !== title ? orig : ''
  const dateStr = d.first_air_date || d.release_date || ''
  const keywordsList = d.keywords?.results || d.keywords?.keywords || []

  const crew = d.credits?.crew || []
  const seenDirectors = new Set<number>()
  const directors: TmdbCrewMember[] = []
  for (const c of crew) {
    if ((c.job === 'Director' || c.department === 'Directing') && !seenDirectors.has(c.id)) {
      seenDirectors.add(c.id)
      directors.push(c)
      if (directors.length >= 6) break
    }
  }

  return {
    tmdbId: d.id,
    dramaId: String(d.id),
    title,
    nativeTitle,
    posterUrl: d.poster_path ? `https://image.tmdb.org/t/p/w780${d.poster_path}` : '',
    backdropUrl: d.backdrop_path ? `https://image.tmdb.org/t/p/original${d.backdrop_path}` : '',
    country: resolveCountry(d.origin_country, d.original_language),
    releaseYear: dateStr ? parseInt(dateStr.slice(0, 4), 10) || 0 : 0,
    totalEpisodes: d.number_of_episodes || (d.title && !d.name ? 1 : 0),
    rating: Math.round((d.vote_average || 0) * 10) / 10,
    synopsis: d.overview || '',
    airingStatus: resolveAiringStatus(d),
    firstAirDate: dateStr,
    lastAirDate: d.last_air_date || '',
    nextEpisodeDate: d.next_episode_to_air?.air_date || null,
    nextEpisodeNumber: d.next_episode_to_air?.episode_number || null,
    runtime: d.episode_run_time?.[0] ?? d.runtime ?? null,
    network: d.networks?.[0]?.name || '',
    networkLogoUrl: d.networks?.[0]?.logo_path
      ? `https://image.tmdb.org/t/p/w185${d.networks[0].logo_path}`
      : '',
    logoUrl: pickBestTitleLogo(d.images?.logos),
    genres: (d.genres || []).map((g) => g.name),
    tags: keywordsList.map((k) => k.name),
    cast: (d.credits?.cast || []).slice(0, 20),
    directors,
    images: (d.images?.posters || []).slice(0, 20),
    backdrops: (d.images?.backdrops || []).slice(0, 20),
    status: d.status,
  }
}

/**
 * Fetch a full Drama detail payload in a single TMDB request with bounded timeout and Edge revalidation.
 */
export async function getDramaDetailFast(
  tmdbId: number,
  options: { revalidate?: number; timeoutMs?: number } = {}
): Promise<(Drama & { status?: string }) | null> {
  const revalidate = options.revalidate ?? 3600
  const timeoutMs = options.timeoutMs ?? 4000
  const params = {
    append_to_response: 'credits,images,keywords,videos,recommendations',
    include_image_language: 'en,ko,zh,ja,null',
  }

  let raw = await fetchTmdbDirect<RawTmdbDetail>(`/tv/${tmdbId}`, params, revalidate, timeoutMs)
  if (!raw) {
    raw = await fetchTmdbDirect<RawTmdbDetail>(`/movie/${tmdbId}`, params, revalidate, timeoutMs)
  }
  if (!raw) return null
  return mapDetailToDrama(raw)
}

/**
 * Fetch official title logo from TMDB `/tv/{id}/images` with 24h Edge revalidation.
 */
export async function getDramaLogoFast(
  tmdbId: number,
  options: { revalidate?: number; timeoutMs?: number } = {}
): Promise<string> {
  const revalidate = options.revalidate ?? 86400
  const timeoutMs = options.timeoutMs ?? 4000
  const params = {
    include_image_language: 'en,ko,zh,ja,null',
  }
  const tvImages = await fetchTmdbDirect<{ logos?: TmdbImage[] }>(
    `/tv/${tmdbId}/images`,
    params,
    revalidate,
    timeoutMs
  )
  const logo = pickBestTitleLogo(tvImages?.logos)
  if (logo) return logo

  const movieImages = await fetchTmdbDirect<{ logos?: TmdbImage[] }>(
    `/movie/${tmdbId}/images`,
    params,
    revalidate,
    timeoutMs
  )
  return pickBestTitleLogo(movieImages?.logos)
}

/**
 * Fetch TV season episode dates with bounded timeout and Edge revalidation.
 */
export async function getDramaSeasonFast(
  tmdbId: number,
  seasonNumber = 1,
  options: { revalidate?: number; timeoutMs?: number } = {}
): Promise<TmdbSeasonDetail | null> {
  const revalidate = options.revalidate ?? 1800
  const timeoutMs = options.timeoutMs ?? 4000
  return fetchTmdbDirect<TmdbSeasonDetail>(
    `/tv/${tmdbId}/season/${seasonNumber}`,
    {},
    revalidate,
    timeoutMs
  )
}
