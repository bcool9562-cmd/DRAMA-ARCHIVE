'use client'

import { useEffect } from 'react'
import type { MascotPose } from './types'

const POSE_PATHS: Record<MascotPose, string> = {
  idle: '/mascot/idle.webp',
  walk1: '/mascot/walk1.webp',
  walk2: '/mascot/walk2.webp',
  tea: '/mascot/tea.webp',
  thinking: '/mascot/thinking.webp',
  sit: '/mascot/sit.webp',
  avatar: '/mascot/avatar.webp',
}

let preloaded = false

export function preloadMascotSprites() {
  if (preloaded || typeof window === 'undefined') return
  preloaded = true
  for (const src of Object.values(POSE_PATHS)) {
    const img = new window.Image()
    img.decoding = 'sync'
    img.src = src
  }
}

interface MascotSpriteProps {
  pose: MascotPose
  flipX?: boolean
  alt?: string
  className?: string
  draggable?: boolean
}

export default function MascotSprite({
  pose,
  flipX = false,
  alt = 'Jeong Gu-won drama companion',
  className = 'h-[128px] w-auto',
  draggable = false,
}: MascotSpriteProps) {
  useEffect(() => {
    preloadMascotSprites()
  }, [])

  return (
    <img
      src={POSE_PATHS[pose] || POSE_PATHS.idle}
      alt={alt}
      loading="eager"
      decoding="sync"
      draggable={draggable}
      style={flipX ? { transform: 'scaleX(-1)' } : undefined}
      className={`select-none object-contain transition-transform duration-150 ease-out ${className}`}
    />
  )
}
