import { tmdbFetch } from '@/lib/tmdb'
import { getDramaDetailFast } from '@/lib/tmdb-server'

export type MascotBadge = 'OFFICIAL' | 'MELON'
export type MascotCategory = 'K-Drama' | 'C-Drama' | 'Melon / Rumor'

export interface HotTeaItem {
  id: string
  title: string
  originalTitle?: string
  summary: string
  source: string
  url: string
  imageUrl?: string
  publishedAt: string
  relativeTime: string
  badge: MascotBadge
  category: MascotCategory
  region: 'K-Drama' | 'C-Drama'
  lang: 'en' | 'ko' | 'zh'
}

interface RawRssItem {
  title: string
  originalTitle?: string
  summary: string
  source: string
  url: string
  imageUrl?: string
  publishedAt: string
  lang: 'en' | 'ko' | 'zh'
  feedHint: 'soompi' | 'dramapanda' | 'koalas' | 'gnews_en' | 'gnews_ko' | 'gnews_zh'
}

const HOT_FEED_TTL_MS = 15 * 60 * 1000
let hotFeedCache: { items: HotTeaItem[]; updatedAt: string; ts: number } | null = null

const ENTITY_MAP: Record<string, string> = {
  '&amp;': '&',
  '&lt;': '<',
  '&gt;': '>',
  '&quot;': '"',
  '&#39;': "'",
  '&apos;': "'",
  '&nbsp;': ' ',
  '&#8216;': "'",
  '&#8217;': "'",
  '&#8220;': '"',
  '&#8221;': '"',
  '&#8211;': '–',
  '&#8212;': '—',
  '&#8230;': '...',
  '&mdash;': '—',
  '&ndash;': '–',
  '&hellip;': '...',
}

export function decodeHtmlEntities(input: string): string {
  if (!input) return ''
  let out = input.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
  out = out.replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => {
    const code = parseInt(hex, 16)
    return Number.isFinite(code) ? String.fromCodePoint(code) : ''
  })
  out = out.replace(/&#(\d+);/g, (_, dec) => {
    const code = parseInt(dec, 10)
    return Number.isFinite(code) ? String.fromCodePoint(code) : ''
  })
  out = out.replace(
    /&(?:amp|lt|gt|quot|apos|nbsp|mdash|ndash|hellip);|&#(?:39|8216|8217|8220|8221|8211|8212|8230);/g,
    (m) => ENTITY_MAP[m] ?? m
  )
  return out
}

function stripTagsAndNormalize(raw: string): string {
  const decoded = decodeHtmlEntities(raw)
  return decoded
    .replace(/<[^>]+>/g, ' ')
    .replace(/https?:\/\/\S+/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

function formatRelativeTime(isoStr: string): string {
  const ms = Date.parse(isoStr)
  if (!Number.isFinite(ms)) return 'Recent'
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000))
  if (diffSec < 3600) {
    const mins = Math.max(1, Math.floor(diffSec / 60))
    return `${mins}m ago`
  }
  if (diffSec < 86400) {
    return `${Math.floor(diffSec / 3600)}h ago`
  }
  const days = Math.floor(diffSec / 86400)
  if (days < 7) return `${days}d ago`
  return new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
}

function extractTag(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i')
  return block.match(re)?.[1] ?? ''
}

function isUsableImageUrl(url?: string): url is string {
  if (!url) return false
  const clean = url.trim()
  if (!clean.startsWith('http')) return false
  const lower = clean.toLowerCase()
  if (
    lower.includes('emoji') ||
    lower.includes('gravatar') ||
    lower.includes('1x1') ||
    lower.includes('pixel') ||
    lower.includes('avatar') ||
    lower.endsWith('.svg')
  ) {
    return false
  }
  return true
}

function extractRssImage(block: string, rawDesc: string, rawEncoded: string): string | undefined {
  const mediaMatch = block.match(/<media:(?:content|thumbnail)[^>]+url=["']([^"']+)["']/i)
  if (isUsableImageUrl(mediaMatch?.[1])) return decodeHtmlEntities(mediaMatch[1])

  const encMatch = block.match(/<enclosure[^>]+url=["']([^"']+)["']/i)
  if (isUsableImageUrl(encMatch?.[1])) return decodeHtmlEntities(encMatch[1])

  const html = decodeHtmlEntities(`${rawEncoded} ${rawDesc}`)
  const imgMatches = [...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)]
  for (const m of imgMatches) {
    if (isUsableImageUrl(m[1])) return m[1]
  }
  return undefined
}

function splitHeadlineSource(rawTitle: string, fallbackSource: string): { title: string; source: string } {
  const clean = stripTagsAndNormalize(rawTitle)
  const sepIdx = clean.lastIndexOf(' - ')
  if (sepIdx > 12 && sepIdx < clean.length - 2) {
    const candidateSource = clean.slice(sepIdx + 3).trim()
    if (candidateSource.length <= 42) {
      return {
        title: clean.slice(0, sepIdx).trim(),
        source: candidateSource || fallbackSource,
      }
    }
  }
  return { title: clean, source: fallbackSource }
}

function isUsefulHeadline(title: string): boolean {
  if (!title || title.length < 10) return false
  if (/^[\s·.|_-]+$/.test(title)) return false
  if (/^(新浪网|手机新浪网|搜狐|网易|腾讯网|微博|豆瓣)[·\s\-|]*$/.test(title)) return false
  return true
}

function clampHeadline(title: string): string {
  const pipeViaIdx = title.indexOf(' | via ')
  let t = pipeViaIdx > 25 ? title.slice(0, pipeViaIdx).trim() : title
  if (t.length > 145) {
    t = `${t.slice(0, 142).trimEnd()}...`
  }
  return t
}

export function classifyFeedItem(
  title: string,
  summary: string,
  feedHint: RawRssItem['feedHint'],
  lang: 'en' | 'ko' | 'zh'
): { badge: MascotBadge; category: MascotCategory; region: 'K-Drama' | 'C-Drama' } {
  const titleLower = title.toLowerCase()
  const combinedLower = `${title} ${summary}`.toLowerCase()

  const enMelonRe =
    /\b(rumor|rumors|rumour|rumours|blind item|allegedly|reportedly|in talks|offered|speculation|dating|scandal|controversy|feud|melon|netizen|netizens|backlash|weibo|douban|theqoo|nate pann|dispatch|detained|rumored)\b/i
  const cjkMelonSignals = [
    '热搜', '瓜', '传出演', '疑似', '绯闻', '热议', '网友', '网传',
    '열애설', '검토', '출연 물망', '논란', '폭로', '더쿠', '네이트판',
  ]
  const isMelon =
    enMelonRe.test(titleLower) ||
    enMelonRe.test(summary.toLowerCase()) ||
    cjkMelonSignals.some((kw) => combinedLower.includes(kw))
  const badge: MascotBadge = isMelon ? 'MELON' : 'OFFICIAL'

  const cdramaSignals = [
    'c-drama', 'cdrama', 'c-news', 'chinese drama', 'dramapanda', 'koala', 'tencent',
    'iqiyi', 'youku', 'mango tv', 'wetv', 'hengdian', '陆剧', '古偶', '定档',
    '横店', '微博', '豆瓣', '芒果', '爱奇艺', '优酷', '赵丽颖', '任嘉伦', '肖战',
    'bai lu', 'chen zhe yuan', 'xu kai', 'tian xi wei', 'rong zishan', 'chen duling',
  ]
  const region: 'K-Drama' | 'C-Drama' =
    lang === 'zh' ||
    feedHint === 'dramapanda' ||
    feedHint === 'koalas' ||
    cdramaSignals.some((k) => combinedLower.includes(k))
      ? 'C-Drama'
      : 'K-Drama'

  const category: MascotCategory = isMelon ? 'Melon / Rumor' : region
  return { badge, category, region }
}

async function fetchRssFeed(
  url: string,
  opts: {
    lang: 'en' | 'ko' | 'zh'
    feedHint: RawRssItem['feedHint']
    fallbackSource: string
    revalidateSeconds?: number
    limit?: number
  }
): Promise<RawRssItem[]> {
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      next: { revalidate: opts.revalidateSeconds ?? 900 },
      signal: AbortSignal.timeout(4000),
    })
    if (!res.ok) return []
    const xml = await res.text()
    const blocks = [...xml.matchAll(/<item>([\s\S]*?)<\/item>/gi)]
    const results: RawRssItem[] = []

    for (const m of blocks) {
      const block = m[1]
      const rawTitle = extractTag(block, 'title')
      const rawLink = decodeHtmlEntities(extractTag(block, 'link'))
        .replace(/<[^>]+>/g, '')
        .trim()
      const rawPubDate = stripTagsAndNormalize(extractTag(block, 'pubDate'))
      const rawSource = stripTagsAndNormalize(extractTag(block, 'source'))
      const rawDesc = extractTag(block, 'description')
      const rawEncoded = extractTag(block, 'content:encoded')

      if (!rawLink.startsWith('http')) continue

      const { title: splitTitle, source } = splitHeadlineSource(rawTitle, rawSource || opts.fallbackSource)
      const cleanedTitle = clampHeadline(splitTitle)
      if (!isUsefulHeadline(cleanedTitle)) continue

      const imageUrl = extractRssImage(block, rawDesc, rawEncoded)

      let summary = stripTagsAndNormalize(rawDesc)
      if (!summary || summary.length < 18 || summary.startsWith(cleanedTitle.slice(0, 20))) {
        summary = ''
      } else if (summary.length > 140) {
        summary = `${summary.slice(0, 137).trimEnd()}...`
      }

      const parsedTime = Date.parse(rawPubDate)
      const publishedAt = Number.isFinite(parsedTime)
        ? new Date(parsedTime).toISOString()
        : new Date().toISOString()

      results.push({
        title: cleanedTitle,
        summary,
        source,
        url: rawLink,
        imageUrl,
        publishedAt,
        lang: opts.lang,
        feedHint: opts.feedHint,
      })

      if (results.length >= (opts.limit ?? 8)) break
    }
    return results
  } catch {
    return []
  }
}

async function fetchOgImage(url: string): Promise<string | undefined> {
  if (!url || url.includes('news.google.com')) return undefined
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': 'Mozilla/5.0' },
      next: { revalidate: 3600 },
      signal: AbortSignal.timeout(2500),
    })
    if (!res.ok) return undefined
    const html = await res.text()
    const og = html.match(
      /<meta[^>]+(?:property|name)=["'](?:og:image|twitter:image)["'][^>]*content=["']([^"']+)["']|<meta[^>]+content=["']([^"']+)["'][^>]*(?:property|name)=["'](?:og:image|twitter:image)["']/i
    )
    const candidate = decodeHtmlEntities(og?.[1] || og?.[2] || '')
    return isUsableImageUrl(candidate) ? candidate : undefined
  } catch {
    return undefined
  }
}

function extractTmdbQueryCandidate(title: string): string | null {
  const quoted = title.match(/[“"‘'《「]([^”"’'》」]{3,36})[”"’'》」]/)?.[1]
  if (quoted && !/^(absurd|melon|rumor)$/i.test(quoted.trim())) {
    return quoted.trim()
  }
  const capitalizedNames = title.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+){1,2})\b/g)
  if (capitalizedNames) {
    const filtered = capitalizedNames.find(
      (n) =>
        !/^(Reasons To|Hard Lessons|Takes On|Faces A|South China|Korea Herald|Time Magazine|Teen Vogue|The Best|Chinese Drama|Korean Drama|Blind Item|About An)/i.test(
          n
        )
    )
    if (filtered) return filtered
  }
  return null
}

async function fetchTmdbThumbnailFallback(title: string): Promise<string | undefined> {
  const query = extractTmdbQueryCandidate(title)
  if (!query) return undefined
  try {
    const res = await Promise.race([
      tmdbFetch<{ results?: any[] }>('/search/multi', { query }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), 2200)),
    ])
    const match = res?.results?.find(
      (r) => r?.poster_path || r?.profile_path || r?.backdrop_path
    )
    const path = match?.poster_path || match?.profile_path || match?.backdrop_path
    return path ? `https://image.tmdb.org/t/p/w342${path}` : undefined
  } catch {
    return undefined
  }
}

async function translateCjkHeadlines(items: RawRssItem[]): Promise<Map<number, { title: string; summary: string }>> {
  const translated = new Map<number, { title: string; summary: string }>()
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) return translated

  const targets = items
    .map((item, idx) => ({ idx, item }))
    .filter(({ item }) => item.lang !== 'en')
    .slice(0, 10)

  if (targets.length === 0) return translated

  const payloadLines = targets.map(({ idx, item }) => `${idx}: [${item.lang.toUpperCase()}] ${item.title}`)

  try {
    const res = await fetch(
      'https://generativelanguage.googleapis.com/v1beta/models/gemini-3.5-flash-lite:generateContent',
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'x-goog-api-key': apiKey,
        },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                {
                  text:
                    'Translate these Korean and Chinese entertainment headlines into crisp, natural English headlines (keep actor/drama names accurate). Return JSON array of { "idx": number, "title": string, "summary": string }.\n\n' +
                    payloadLines.join('\n'),
                },
              ],
            },
          ],
          generationConfig: {
            responseMimeType: 'application/json',
            temperature: 0.2,
          },
        }),
        signal: AbortSignal.timeout(4000),
      }
    )

    if (!res.ok) return translated
    const data = await res.json()
    const text = data?.candidates?.[0]?.content?.parts?.[0]?.text
    if (!text) return translated
    const parsed = JSON.parse(text)
    if (Array.isArray(parsed)) {
      for (const row of parsed) {
        if (typeof row?.idx === 'number' && typeof row?.title === 'string' && row.title.trim()) {
          translated.set(row.idx, {
            title: row.title.trim(),
            summary: typeof row.summary === 'string' && row.summary.trim() ? row.summary.trim() : '',
          })
        }
      }
    }
  } catch {
    // Graceful fallback: keep original headlines
  }

  return translated
}

export async function getHotTeaFeed(): Promise<{ items: HotTeaItem[]; updatedAt: string }> {
  if (hotFeedCache && Date.now() - hotFeedCache.ts < HOT_FEED_TTL_MS) {
    return { items: hotFeedCache.items, updatedAt: hotFeedCache.updatedAt }
  }

  const settled = await Promise.allSettled([
    fetchRssFeed('https://dramapanda.com/feed/', {
      lang: 'en',
      feedHint: 'dramapanda',
      fallbackSource: 'DramaPanda',
      limit: 6,
    }),
    fetchRssFeed('https://www.soompi.com/feed', {
      lang: 'en',
      feedHint: 'soompi',
      fallbackSource: 'Soompi',
      limit: 7,
    }),
    fetchRssFeed('https://koalasplayground.com/feed/', {
      lang: 'en',
      feedHint: 'koalas',
      fallbackSource: "Koala's Playground",
      limit: 5,
    }),
    fetchRssFeed(
      `https://news.google.com/rss/search?q=${encodeURIComponent(
        '("K-drama" OR "C-drama" OR "Korean drama" OR "Chinese drama") (casting OR premiere OR Netflix OR rumor OR confirmed) when:14d'
      )}&hl=en-US&gl=US&ceid=US:en`,
      {
        lang: 'en',
        feedHint: 'gnews_en',
        fallbackSource: 'Entertainment Desk',
        limit: 6,
      }
    ),
    fetchRssFeed(
      `https://news.google.com/rss/search?q=${encodeURIComponent(
        '한국 드라마 캐스팅 넷플릭스 OR tvN OR 열애설 when:14d'
      )}&hl=ko&gl=KR&ceid=KR:ko`,
      {
        lang: 'ko',
        feedHint: 'gnews_ko',
        fallbackSource: 'K-Media',
        limit: 5,
      }
    ),
    fetchRssFeed(
      `https://news.google.com/rss/search?q=${encodeURIComponent(
        '陆剧 定档 OR 微博 热搜 OR 传出演 瓜 when:14d'
      )}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`,
      {
        lang: 'zh',
        feedHint: 'gnews_zh',
        fallbackSource: 'C-Ent Buzz',
        limit: 5,
      }
    ),
  ])

  const buckets: RawRssItem[][] = []
  const seenKey = new Set<string>()
  for (const res of settled) {
    if (res.status !== 'fulfilled') continue
    const bucket: RawRssItem[] = []
    for (const item of res.value) {
      const dedupeKey = item.title
        .toLowerCase()
        .replace(/[^a-z0-9\u4e00-\u9fff\uac00-\ud7af]/g, '')
        .slice(0, 48)
      if (!dedupeKey || seenKey.has(dedupeKey)) continue
      seenKey.add(dedupeKey)
      bucket.push(item)
    }
    bucket.sort((a, b) => Date.parse(b.publishedAt) - Date.parse(a.publishedAt))
    if (bucket.length > 0) buckets.push(bucket)
  }

  const combined: RawRssItem[] = []
  let round = 0
  while (combined.length < 20) {
    let added = false
    for (const bucket of buckets) {
      if (bucket[round]) {
        combined.push(bucket[round])
        added = true
      }
    }
    if (!added) break
    round += 1
  }

  const selectedRaw = combined.slice(0, 18)

  // Run CJK translation and missing image enrichment (og:image -> TMDB fallback) in parallel!
  const [translations, enrichedImages] = await Promise.all([
    translateCjkHeadlines(selectedRaw),
    Promise.all(
      selectedRaw.map(async (item) => {
        if (item.imageUrl) return item.imageUrl
        const og = await fetchOgImage(item.url)
        if (og) return og
        return undefined
      })
    ),
  ])

  // Secondary TMDB thumbnail lookup using English-translated titles for Google News items without og:image
  const finalImages = await Promise.all(
    selectedRaw.map(async (item, idx) => {
      if (enrichedImages[idx]) return enrichedImages[idx]
      const trTitle = translations.get(idx)?.title || item.title
      return fetchTmdbThumbnailFallback(trTitle)
    })
  )

  const items: HotTeaItem[] = selectedRaw.map((item, idx) => {
    const tr = translations.get(idx)
    const displayTitle = tr?.title || item.title
    const { badge, category, region } = classifyFeedItem(
      `${displayTitle} ${item.title}`,
      item.summary,
      item.feedHint,
      item.lang
    )

    return {
      id: `${item.feedHint}-${idx}-${Date.parse(item.publishedAt) || idx}`,
      title: displayTitle,
      ...(tr?.title ? { originalTitle: item.title } : {}),
      summary: tr?.summary || item.summary,
      source: item.source,
      url: item.url,
      ...(finalImages[idx] ? { imageUrl: finalImages[idx] } : {}),
      publishedAt: item.publishedAt,
      relativeTime: formatRelativeTime(item.publishedAt),
      badge,
      category,
      region,
      lang: item.lang,
    }
  })

  const updatedAt = new Date().toISOString()
  if (items.length > 0) {
    hotFeedCache = { items, updatedAt, ts: Date.now() }
  }
  return { items, updatedAt }
}

const STOPWORDS = new Set([
  'what', 'whats', 'which', 'where', 'when', 'who', 'whom', 'whose', 'why', 'how',
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'the', 'and', 'for', 'with',
  'about', 'this', 'that', 'these', 'those', 'any', 'some', 'more', 'latest', 'new',
  'news', 'tea', 'gossip', 'rumor', 'rumors', 'melon', 'melons', 'drama', 'dramas',
  'kdrama', 'cdrama', 'jdrama', 'tell', 'give', 'should', 'watch', 'worth', 'next',
  'from', 'archive', 'my', 'your', 'on', 'in', 'at', 'to', 'of', 'a', 'an', 'it',
  'its', 'season', 'episode', 'spoilers', 'without', 'cast', 'ending', 'like', 'spill',
])

function extractTopicTerms(message: string, currentTitle?: string): string {
  const words = `${currentTitle || ''} ${message}`
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .map((w) => w.trim())
    .filter((w) => w.length >= 2 && !STOPWORDS.has(w.toLowerCase()))

  const unique: string[] = []
  const seen = new Set<string>()
  for (const w of words) {
    const low = w.toLowerCase()
    if (!seen.has(low)) {
      seen.add(low)
      unique.push(w)
    }
    if (unique.length >= 5) break
  }
  return unique.join(' ')
}

export interface LiveIntelBundle {
  articles: {
    title: string
    source: string
    url: string
    publishedAt: string
    lang: 'en' | 'ko' | 'zh'
    badge: MascotBadge
  }[]
  tmdbSummary: string | null
}

export async function gatherLiveIntelForChat(
  message: string,
  currentDrama?: { id?: number; title?: string; nativeTitle?: string; country?: string } | null,
  focusedStory?: { title?: string; source?: string; url?: string } | null
): Promise<LiveIntelBundle> {
  const queryBase = focusedStory?.title || message
  const topic = extractTopicTerms(queryBase, currentDrama?.title)
  const searchQuery = topic ? `${topic} drama` : 'Korean drama OR Chinese drama casting premiere'
  const koQuery = currentDrama?.nativeTitle
    ? `${currentDrama.nativeTitle} 드라마`
    : `${topic || '한국 드라마'} 드라마 캐스팅 열애설`
  const zhQuery = currentDrama?.nativeTitle
    ? `${currentDrama.nativeTitle} 陆剧 微博`
    : `${topic || '陆剧'} 微博 瓜 定档`

  const tmdbDetailPromise = currentDrama?.id
    ? getDramaDetailFast(currentDrama.id, { revalidate: 3600, timeoutMs: 3200 })
    : topic
      ? tmdbFetch<{ results?: any[] }>('/search/tv', { query: topic.split(' ').slice(0, 3).join(' ') })
      : Promise.resolve(null)

  const [enRes, koRes, zhRes, hotRes, tmdbRes] = await Promise.allSettled([
    fetchRssFeed(
      `https://news.google.com/rss/search?q=${encodeURIComponent(searchQuery)}&hl=en-US&gl=US&ceid=US:en`,
      { lang: 'en', feedHint: 'gnews_en', fallbackSource: 'Entertainment Desk', revalidateSeconds: 300, limit: 6 }
    ),
    fetchRssFeed(
      `https://news.google.com/rss/search?q=${encodeURIComponent(koQuery)}&hl=ko&gl=KR&ceid=KR:ko`,
      { lang: 'ko', feedHint: 'gnews_ko', fallbackSource: 'K-Media', revalidateSeconds: 300, limit: 4 }
    ),
    fetchRssFeed(
      `https://news.google.com/rss/search?q=${encodeURIComponent(zhQuery)}&hl=zh-CN&gl=CN&ceid=CN:zh-Hans`,
      { lang: 'zh', feedHint: 'gnews_zh', fallbackSource: 'C-Ent Buzz', revalidateSeconds: 300, limit: 4 }
    ),
    getHotTeaFeed(),
    tmdbDetailPromise,
  ])

  const articles: LiveIntelBundle['articles'] = []
  const seenUrl = new Set<string>()
  const pushArticle = (item: {
    title: string
    source: string
    url: string
    publishedAt: string
    lang: 'en' | 'ko' | 'zh'
    badge: MascotBadge
  }) => {
    if (!item.url || seenUrl.has(item.url)) return
    seenUrl.add(item.url)
    articles.push(item)
  }

  if (focusedStory?.title && focusedStory?.url) {
    pushArticle({
      title: focusedStory.title,
      source: focusedStory.source || 'Selected Dispatch',
      url: focusedStory.url,
      publishedAt: new Date().toISOString().slice(0, 10),
      lang: 'en',
      badge: classifyFeedItem(focusedStory.title, '', 'gnews_en', 'en').badge,
    })
  }

  for (const r of [enRes, koRes, zhRes]) {
    if (r.status !== 'fulfilled') continue
    for (const item of r.value) {
      const { badge } = classifyFeedItem(item.title, item.summary, item.feedHint, item.lang)
      pushArticle({
        title: item.title,
        source: item.source,
        url: item.url,
        publishedAt: item.publishedAt.slice(0, 10),
        lang: item.lang,
        badge,
      })
    }
  }

  if (hotRes.status === 'fulfilled') {
    const terms = topic.toLowerCase().split(/\s+/).filter((t) => t.length > 2)
    const matchingHot = terms.length > 0
      ? hotRes.value.items.filter((h) =>
          terms.some((t) => h.title.toLowerCase().includes(t) || (h.originalTitle || '').toLowerCase().includes(t))
        )
      : hotRes.value.items.slice(0, 6)

    for (const item of (matchingHot.length > 0 ? matchingHot : hotRes.value.items.slice(0, 4)).slice(0, 5)) {
      pushArticle({
        title: item.title,
        source: item.source,
        url: item.url,
        publishedAt: item.publishedAt.slice(0, 10),
        lang: item.lang,
        badge: item.badge,
      })
    }
  }

  let tmdbSummary: string | null = null
  if (tmdbRes.status === 'fulfilled' && tmdbRes.value) {
    const val: any = tmdbRes.value
    if (typeof val.title === 'string' && val.tmdbId) {
      const castList = Array.isArray(val.cast) ? val.cast.slice(0, 6).map((c: any) => c.name).join(', ') : ''
      const genres = Array.isArray(val.genres) ? val.genres.join(', ') : ''
      tmdbSummary = `TMDB Drama "${val.title}" (${val.nativeTitle || 'N/A'}, ${val.country}, ${val.releaseYear || '?'}): Rating ${val.rating || '?'}/10, ${val.totalEpisodes || '?'} eps, Status: ${val.status || val.airingStatus}, Network: ${val.network || 'N/A'}, Next Ep: ${val.nextEpisodeDate || 'None'}, Genres: ${genres}, Cast: ${castList}. Synopsis: ${(val.synopsis || '').slice(0, 260)}`
    } else if (Array.isArray(val.results) && val.results.length > 0) {
      const top = val.results.slice(0, 2).map((d: any) => `${d.name || d.title} (${(d.first_air_date || '').slice(0, 4)}, score ${d.vote_average?.toFixed?.(1) || '?'})`)
      tmdbSummary = `TMDB Search Matches: ${top.join(' | ')}`
    }
  }

  return { articles: articles.slice(0, 14), tmdbSummary }
}
