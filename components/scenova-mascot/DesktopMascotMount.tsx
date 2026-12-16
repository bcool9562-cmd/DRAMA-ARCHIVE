'use client'

import dynamic from 'next/dynamic'
import { useEffect, useMemo, useState } from 'react'
import type { StackItem } from '@/components/nav/NavStackModal'
import type { UserDrama } from '@/lib/supabase/archive'
import type { MascotArchiveContext, MascotCurrentDrama } from './types'

const LazyMascotDock = dynamic(() => import('./MascotDock'), {
  ssr: false,
  loading: () => null,
})

interface DesktopMascotMountProps {
  savedDramas: readonly UserDrama[]
  navStack: readonly StackItem[]
}

function resolveCurrentDrama(
  navStack: readonly StackItem[],
  savedDramas: readonly UserDrama[]
): MascotCurrentDrama | null {
  for (let i = navStack.length - 1; i >= 0; i -= 1) {
    const item = navStack[i]
    if (item.type === 'drama') {
      const saved = savedDramas.find((d) => d.tmdb_id === item.id)
      const p: any = item.preview || {}
      const title = p.title || saved?.title || ''
      if (!title) return { id: item.id, title: `Drama #${item.id}` }
      return {
        id: item.id,
        title,
        nativeTitle: p.nativeTitle || p.native_title || saved?.native_title || undefined,
        country: p.country || saved?.country || undefined,
        releaseYear: p.releaseYear || p.release_year || saved?.release_year || undefined,
        rating: p.rating || saved?.rating || undefined,
        airingStatus: p.airingStatus || p.airing_status || saved?.airing_status || undefined,
      }
    }
    if (item.type === 'cast' || item.type === 'photos') {
      const saved = savedDramas.find((d) => d.tmdb_id === item.id)
      return {
        id: item.id,
        title: item.dramaTitle || saved?.title || `Drama #${item.id}`,
        country: saved?.country || undefined,
      }
    }
  }
  return null
}

export default function DesktopMascotMount({ savedDramas, navStack }: DesktopMascotMountProps) {
  const [isDesktop, setIsDesktop] = useState(false)

  useEffect(() => {
    const mq = window.matchMedia('(min-width: 1024px)')
    const sync = () => setIsDesktop(mq.matches)
    sync()
    mq.addEventListener('change', sync)
    return () => mq.removeEventListener('change', sync)
  }, [])

  const context: MascotArchiveContext = useMemo(() => {
    const watchingTitles: string[] = []
    const watchlistTitles: string[] = []
    let finishedCount = 0

    for (const d of savedDramas) {
      if (d.status === 'watching' && d.title) watchingTitles.push(d.title)
      else if (d.status === 'watchlist' && d.title) watchlistTitles.push(d.title)
      else if (d.status === 'finished') finishedCount += 1
    }

    return {
      currentDrama: resolveCurrentDrama(navStack, savedDramas),
      watchingTitles,
      watchlistTitles,
      finishedCount,
      totalCount: savedDramas.length,
    }
  }, [navStack, savedDramas])

  if (!isDesktop) return null

  return <LazyMascotDock context={context} />
}
