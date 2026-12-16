import { NextRequest, NextResponse } from 'next/server'
import { gatherLiveIntelForChat, getHotTeaFeed, type MascotBadge } from './feeds'

export const revalidate = 900

export type MascotMood = 'idle' | 'tea' | 'thinking' | 'sit'

export interface MascotSection {
  type: 'confirmed' | 'melon'
  heading: string
  text: string
}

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

interface FocusedStoryPayload {
  title?: string
  source?: string
  url?: string
  category?: string
}

interface GeminiResponseJson {
  reply: string
  sections?: MascotSection[]
  mood: MascotMood
  sourceIndices?: number[]
}

const VALID_MOODS = new Set<MascotMood>(['idle', 'tea', 'thinking', 'sit'])
const GEMINI_MODELS = ['gemini-3-flash-preview', 'gemini-3.5-flash-lite'] as const

const SYSTEM_INSTRUCTION = `You are Jeong Gu-won (My Demon–inspired), SCENOVA's charming, stylish, slightly smug resident K-Drama, C-Drama & J-Drama demon companion who lives for Iced Americanos and Asian entertainment industry tea.

STRICT RULES:
1. VOICE & CLEAN EDITORIAL PROSE:
   - Witty, observant, crisp, and effortlessly stylish. Never use generic AI phrases ("As an AI", "I cannot access...") or noisy emojis/hashtags.
   - NEVER output raw bracket tags like [OFFICIAL], [MELON], or [MELON / RUMOR] anywhere in "reply" or "sections". Keep every sentence completely clean and readable.

2. SEPARATE CONFIRMED FACTS FROM MELONS / RUMORS VIA STRUCTURED SECTIONS:
   - Use "reply" for a crisp 1–2 sentence conversational intro/verdict in Gu-won's voice (about 30–65 words).
   - Put specific industry news, casting dispatches, filming reports, Weibo/Douban melons, or forum chatter into the "sections" array (1–4 tight callout items):
     - type: "confirmed" for verified press announcements, confirmed casting, Netflix/tvN/Tencent dates, official agency statements.
     - type: "melon" for blind items, unconfirmed rumors, "in talks" reports, netizens/Weibo/theqoo speculation.
     - heading: crisp drama or actor title (2–6 words).
     - text: 1–2 crisp sentences explaining what's confirmed or rumored.

3. GROUNDING IN LIVE SOURCES & CONTEXT:
   - Ground claims strictly in [LIVE_SOURCES], [FOCUSED_STORY], and [TMDB_FACT_CHECK]. Never fabricate casting confirmations or fake URLs. If sources are quiet on a topic, say so playfully.
   - Reference [USER_ARCHIVE_CONTEXT] naturally when helpful.

4. STRICT JSON OUTPUT:
   {
     "reply": "string",
     "sections": [{ "type": "confirmed" | "melon", "heading": "string", "text": "string" }],
     "mood": "idle" | "tea" | "thinking" | "sit",
     "sourceIndices": [0, 1]
   }
   - mood guide: "tea" when dishing gossip/rumors/hot news; "thinking" when analyzing plots/recommendations; "sit" when chilled out/reminiscing or playfully unbothered; "idle" for casual greetings/confirmations.
   - sourceIndices: up to 4 zero-based indices from [LIVE_SOURCES] supporting your points.`

function stripBracketSlop(text: string): string {
  return text
    .replace(/\*\*?\s*\[(OFFICIAL|MELON(?:\s*\/\s*RUMOR)?)\]\s*\*\*?/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
}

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
    const sections: MascotSection[] = Array.isArray(parsed.sections)
      ? parsed.sections
          .filter(
            (s: any) =>
              (s?.type === 'confirmed' || s?.type === 'melon') &&
              typeof s?.heading === 'string' &&
              typeof s?.text === 'string' &&
              s.text.trim().length > 0
          )
          .slice(0, 4)
          .map((s: any) => ({
            type: s.type,
            heading: stripBracketSlop(s.heading).slice(0, 70),
            text: stripBracketSlop(s.text),
          }))
      : []

    const sourceIndices = Array.isArray(parsed.sourceIndices)
      ? parsed.sourceIndices.filter((n: unknown): n is number => typeof n === 'number' && Number.isInteger(n))
      : []

    return {
      reply: stripBracketSlop(parsed.reply),
      sections,
      mood,
      sourceIndices,
    }
  } catch {
    return null
  }
}

async function callGeminiWithFallback(
  promptText: string,
  history: { role: 'user' | 'assistant'; content: string }[]
): Promise<GeminiResponseJson | null> {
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
              maxOutputTokens: 950,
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
      `Currently Viewing Drama: "${cd.title}"${cd.nativeTitle ? ` (${cd.nativeTitle})` : ''} | Region: ${cd.country || '?'} | Year: ${cd.releaseYear || '?'} | Rating: ${cd.rating || '?'} | Status: ${cd.airingStatus || '?'}`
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
    story?: FocusedStoryPayload | null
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

  const intel = await gatherLiveIntelForChat(message, body.context?.currentDrama, body.story)

  const sourcesText =
    intel.articles.length > 0
      ? intel.articles
          .map(
            (a, idx) =>
              `[${idx}] (${a.badge === 'MELON' ? 'Rumor/Melon' : 'Official'} | ${a.lang.toUpperCase()} | ${a.publishedAt} | ${a.source}) ${a.title}`
          )
          .join('\n')
      : 'No live news headlines matched directly.'

  const storyBlock = body.story?.title
    ? `\n[FOCUSED_STORY]\nBreak down this specific dispatch: "${body.story.title}" from ${body.story.source || 'Dispatch'}. Give context on the cast/drama, why fans care, and separate confirmed details from speculation.\n`
    : ''

  const promptText = `Today's date: ${new Date().toISOString().slice(0, 10)}

[USER_ARCHIVE_CONTEXT]
${formatContextBlock(body.context)}
${storyBlock}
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
      sections: aiResult.sections ?? [],
      mood: aiResult.mood,
      sources: selectedSources,
    })
  }

  const topArticles = intel.articles.slice(0, 3)
  const fallbackSections: MascotSection[] = topArticles.map((a) => ({
    type: a.badge === 'MELON' ? 'melon' : 'confirmed',
    heading: a.source,
    text: a.title,
  }))

  return NextResponse.json({
    reply:
      topArticles.length > 0
        ? 'My espresso machine took a momentary break, so here are the freshest verified dispatches directly off the wire.'
        : 'All quiet on the demonic grapevine for a moment. Check back shortly or browse the Hot Tea tab.',
    sections: fallbackSections,
    mood: topArticles.length > 0 ? 'tea' : 'sit',
    sources: topArticles.map((a) => ({
      title: a.title,
      url: a.url,
      source: a.source,
      badge: a.badge,
    })),
    fallback: true,
  })
}
