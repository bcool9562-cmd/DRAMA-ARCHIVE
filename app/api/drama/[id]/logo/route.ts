import { NextRequest, NextResponse } from 'next/server'
import { getDramaLogoFast } from '@/lib/tmdb-server'

const logoCache = new Map<number, { logoUrl: string; ts: number }>()
const LOGO_TTL = 24 * 60 * 60 * 1000 // 24 hours

export async function GET(
  _req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const { id } = await params
  const tmdbId = parseInt(id, 10)
  if (Number.isNaN(tmdbId)) {
    return NextResponse.json({ error: 'Invalid id' }, { status: 400 })
  }

  const cached = logoCache.get(tmdbId)
  if (cached && Date.now() - cached.ts < LOGO_TTL) {
    return new NextResponse(JSON.stringify({ logoUrl: cached.logoUrl }), {
      status: 200,
      headers: {
        'Content-Type': 'application/json',
        'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
      },
    })
  }

  const logoUrl = await getDramaLogoFast(tmdbId, { revalidate: 86400, timeoutMs: 4000 })
  logoCache.set(tmdbId, { logoUrl, ts: Date.now() })

  return new NextResponse(JSON.stringify({ logoUrl }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      'Cache-Control': 'public, s-maxage=86400, stale-while-revalidate=604800',
    },
  })
}
