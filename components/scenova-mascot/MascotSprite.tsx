'use client'

import { useEffect } from 'react'
import type { MascotMood } from './types'

const SPRITE_PATHS: Record<MascotMood, string> = {
  idle: '/mascot/idle.webp',
  tea: '/mascot/tea.webp',
  thinking: '/mascot/thinking.webp',
  pout: '/mascot/pout.webp',
}

let preloaded = false

export function preloadMascotSprites() {
  if (preloaded || typeof window === 'undefined') return
  preloaded = true
  for (const src of Object.values(SPRITE_PATHS)) {
    const img = new window.Image()
    img.decoding = 'sync'
    img.src = src
  }
}

interface MascotSpriteProps {
  mood: MascotMood
  alt?: string
  className?: string
  draggable?: boolean
}

export default function MascotSprite({
  mood,
  alt = 'Gu-won drama companion',
  className = 'w-[78px] h-[78px]',
  draggable = false,
}: MascotSpriteProps) {
  useEffect(() => {
    preloadMascotSprites()
  }, [])

  return (
    <img
      src={SPRITE_PATHS[mood] || SPRITE_PATHS.idle}
      alt={alt}
      loading="eager"
      decoding="sync"
      draggable={draggable}
      className={`select-none object-contain ${className}`}
    />
  )
}
