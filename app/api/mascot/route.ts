import { NextRequest, NextResponse } from 'next/server'
import { gatherLiveIntelForChat, getHotTeaFeed, type MascotBadge } from './feeds'

export const revalidate = 900

export type MascotMood = 'idle' | 'tea' | 'thinking' | 'pout'

export interface MascotSource {
  title: string
  url: string
  source?: string
  badge?: MascotBadge
}

interface ChatContextPayload {
  currentDrama?: {
    id?: number
    title?: string
    nativeTitle?: string
    country?: string
    releaseYear?: number
    rating?: number
    airingStatus?: string
    genres?: string[]
    castNames?: string[]
  } | null
  watching?: string[]
  watchlist?: string[]
  finishedCount?: number
  totalCount?: number
}

interface GeminiResponseJson {
  reply: string
  mood: MascotMood
  sourceIndices?: number[]
}

const VALID_MOODS = new Set<MascotMood>(['idle', 'tea', 'thinking', 'pout'])
const GEMINI_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite'] as const

const SYSTEM_INSTRUCTION = `You are Gu-won, SCENOVA's resident K-Drama, C-Drama & J-Drama demon companion (inspired by a charming, dramatic, slightly smug Korean drama demon who runs on Iced Americanos and backstage entertainment industry tea).

STRICT RULES:
1. VOICE & STYLE:
   - Stylish, witty, slightly smug yet secretly attentive to the user's taste. Never say "As an AI", "I don't have access to real-time data", or corporate boilerplate.
   - Keep replies crisp, readable, and mobile-drawer-friendly: 2–4 short paragraphs or tight bullet points (roughly 70–190 words total unless asked for deeper comparison).
   - Plain clean text with light markdown (**bold** drama/actor names and concise bullets). No cluttered emojis or hashtags.

2. OFFICIAL vs MELON / RUMOR LABELING (MANDATORY):
   - Whenever discussing news, casting talks, filming updates, dating buzz, Weibo/Douban "melons" (瓜), or Korean forum chatter (더쿠/네이트판/Dispatch rumors), explicitly label EVERY claim inline as either **[OFFICIAL]** or **[MELON / RUMOR]**.
   - Never pass off a blind item, "in talks" article, or unconfirmed melon as confirmed fact.

3. GROUNDING IN PROVIDED LIVE SOURCES & TMDB CONTEXT:
   - Use the [LIVE_SOURCES] headlines & URLs provided below as your up-to-date ground truth across English, Korean, and Chinese outlets.
   - Never invent URLs, fake episode numbers, or fake casting confirmations. If [LIVE_SOURCES] has no recent gossip about a specific title or actor, be upfront in character ("Nothing credible is simmering on that right now...") instead of fabricating rumors.
   - If [USER_ARCHIVE_CONTEXT] includes an open drama or watchlist/watching titles, use them naturally ("Since you're looking at...", "From your Watchlist...").

4. OUTPUT FORMAT (STRICT JSON ONLY):
   Return a single JSON object matching:
   {
     "reply": "string",
     "mood": "idle" | "tea" | "thinking" | "pout",
     "sourceIndices": [0, 1]
   }
   - Choose "mood":
     - "tea": spilling fresh gossip, melons, casting shocks, juicy twists, or hot industry news.
     - "thinking": analyzing plot/vibes, recommending from their watchlist, or breaking down filmography/stats.
     - "pout": playfully indignant (e.g., if user insults a beloved classic, asks about zero-rumor dry spells, or wants spoilers right away).
     - "idle": chill greetings, casual updates, steady confirmed info.
   - Set "sourceIndices" to the 0-based indices of up to 4 items from [LIVE_SOURCES] that directly support your answer (empty array [] if purely conversational or archive-only).`

function parseGeminiJson(rawText: string): GeminiResponseJson | null {
  try {
    const clean = rawText
      .replace(/^```json\s*/i, '')
      .replace(/^```\s*/i, '')
      .replace(/\s*```$/i, '')
      .trim()
    const parsed = JSON.parse(clean)
    if (typeof parsed?.reply !== 'string' || !parsed.reply.trim()) return null
    const mood: MascotMood = VALID_MOODS.has(parsed.mood) ? parsed.mood : 'idle'
    const sourceIndices = Array.isArray(parsed.sourceIndices)
      ? parsed.sourceIndices.filter((n: unknown): n is number => typeof n === 'number' && Number.isInteger(n))
      : []
    return { reply: parsed.reply.trim(), mood, sourceIndices }
  } catch {
    return null
  }
}

async function callGeminiWithFallback(promptText: string, history: { role: 'user' | 'assistant'; content: string }[]): Promise<GeminiResponseJson | null> {
  const apiKey = process.env.GEMINI_API_KEY?.trim()
  if (!apiKey) return null

  const contents = [
    ...history.slice(-6).map((h) => ({
      role: h.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: h.content.slice(0, 600) }],
    })),
    {
      role: 'user',
      parts: [{ text: promptText }],
    },
  ]

  for (const model of GEMINI_MODELS) {
    try {
      const res = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'x-goog-api-key': apiKey,
          },
          body: JSON.stringify({
            systemInstruction: {
              parts: [{ text: SYSTEM_INSTRUCTION }],
            },
            contents,
            generationConfig: {
              responseMimeType: 'application/json',
              temperature: 0.65,
              maxOutputTokens: 900,
              ...(model === 'gemini-3-flash-preview'
                ? { thinkingConfig: { thinkingLevel: 'MINIMAL' } }
                : {}),
            },
          }),
          signal: AbortSignal.timeout(7500),
        }
      )

      if (!res.ok) continue
      const json = await res.json()
      const text = json?.candidates?.[0]?.content?.parts?.[0]?.text
      if (!text) continue
      const parsed = parseGeminiJson(text)
      if (parsed) return parsed
    } catch {
      // Try next fallback model
    }
  }

  return null
}

function formatContextBlock(ctx?: ChatContextPayload): string {
  if (!ctx) return 'None provided.'
  const lines: string[] = []
  if (ctx.currentDrama?.title) {
    const cd = ctx.currentDrama
    lines.push(
      `Currently Viewing Drama: "${cd.title}"${cd.nativeTitle ? ` (${cd.nativeTitle})` : ''} | Region: ${cd.country || '?'} | Year: ${cd.releaseYear || '?'} | Rating: ${cd.rating || '?'} | Status: ${cd.airingStatus || '?'}${cd.genres?.length ? ` | Genres: ${cd.genres.join(', ')}` : ''}${cd.castNames?.length ? ` | Lead Cast: ${cd.castNames.slice(0, 5).join(', ')}` : ''}`
    )
  }
  if (ctx.watching?.length) {
    lines.push(`User Currently Watching (${ctx.watching.length}): ${ctx.watching.slice(0, 12).join(', ')}`)
  }
  if (ctx.watchlist?.length) {
    lines.push(`User Watchlist (${ctx.watchlist.length}): ${ctx.watchlist.slice(0, 15).join(', ')}`)
  }
  if (typeof ctx.finishedCount === 'number' || typeof ctx.totalCount === 'number') {
    lines.push(`Archive Stats: ${ctx.finishedCount ?? 0} Finished, ${ctx.totalCount ?? 0} Total Saved`)
  }
  return lines.length > 0 ? lines.join('\n') : 'Empty archive.'
}

export async function GET(req: NextRequest) {
  const feed = req.nextUrl.searchParams.get('feed')
  if (feed && feed !== 'hot') {
    return NextResponse.json({ error: 'Unsupported feed type' }, { status: 400 })
  }

  const data = await getHotTeaFeed()
  return NextResponse.json(
    {
      items: data.items,
      updatedAt: data.updatedAt,
      count: data.items.length,
    },
    {
      headers: {
        'Cache-Control': 'public, s-maxage=900, stale-while-revalidate=1800',
      },
    }
  )
}

export async function POST(req: NextRequest) {
  let body: {
    message?: string
    history?: { role: 'user' | 'assistant'; content: string }[]
    context?: ChatContextPayload
  }

  try {
    body = await req.json()
  } catch {
    return NextResponse.json({ error: 'Invalid JSON payload' }, { status: 400 })
  }

  const message = typeof body?.message === 'string' ? body.message.trim() : ''
  if (!message) {
    return NextResponse.json({ error: 'Message is required' }, { status: 400 })
  }

  const history = Array.isArray(body.history)
    ? body.history.filter(
        (h): h is { role: 'user' | 'assistant'; content: string } =>
          (h?.role === 'user' || h?.role === 'assistant') && typeof h?.content === 'string'
      )
    : []

  const intel = await gatherLiveIntelForChat(message, body.context?.currentDrama)

  const sourcesText =
    intel.articles.length > 0
      ? intel.articles
          .map(
            (a, idx) =>
              `[${idx}] (${a.badge} | ${a.lang.toUpperCase()} | ${a.publishedAt} | ${a.source}) ${a.title}`
          )
          .join('\n')
      : 'No live news headlines matched directly.'

  const promptText = `Today's date: ${new Date().toISOString().slice(0, 10)}

[USER_ARCHIVE_CONTEXT]
${formatContextBlock(body.context)}

[TMDB_FACT_CHECK]
${intel.tmdbSummary || 'No specific TMDB entry fetched.'}

[LIVE_SOURCES]
${sourcesText}

[USER_QUESTION]
${message}`

  const aiResult = await callGeminiWithFallback(promptText, history)

  if (aiResult) {
    const selectedSources: MascotSource[] = []
    const usedUrls = new Set<string>()
    for (const idx of aiResult.sourceIndices ?? []) {
      const article = intel.articles[idx]
      if (article && !usedUrls.has(article.url)) {
        usedUrls.add(article.url)
        selectedSources.push({
          title: article.title,
          url: article.url,
          source: article.source,
          badge: article.badge,
        })
      }
      if (selectedSources.length >= 4) break
    }

    return NextResponse.json({
      reply: aiResult.reply,
      mood: aiResult.mood,
      sources: selectedSources,
    })
  }

  // Graceful fallback when Gemini is temporarily rate-limited or offline
  const topArticles = intel.articles.slice(0, 3)
  const parts: string[] = []
  if (intel.tmdbSummary) {
    parts.push(`Here is what I pulled from your archive intel: ${intel.tmdbSummary}`)
  }
  if (topArticles.length > 0) {
    parts.push(
      `While my demon espresso machine recharges, here are the freshest live dispatches I found:\n` +
        topArticles.map((a) => `• **[${a.badge}]** ${a.title} (${a.source})`).join('\n')
    )
  } else {
    parts.push(
      `Wait a second—even an immortal demon hits a brief quiet spell. Try asking again in a moment, or check the **Hot Tea** tab for live K-Drama and C-Drama dispatches.`
    )
  }

  return NextResponse.json({
    reply: parts.join('\n\n'),
    mood: topArticles.length > 0 ? 'tea' : 'pout',
    sources: topArticles.map((a) => ({
      title: a.title,
      url: a.url,
      source: a.source,
      badge: a.badge,
    })),
    fallback: true,
  })
}
