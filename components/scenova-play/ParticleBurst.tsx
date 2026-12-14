'use client'

import { useEffect, useRef } from 'react'
import { useReducedMotion } from 'framer-motion'

interface ParticleBurstProps {
  /** Incrementing trigger counter; bursts whenever > 0 */
  burstKey: number
  palette?: 'emerald' | 'celebration'
}

const PALETTES = {
  emerald: ['#34d399', '#10b981', '#a7f3d0', '#38bdf8', '#f472b6'],
  celebration: ['#f472b6', '#a855f7', '#fbbf24', '#34d399', '#60a5fa'],
}

export default function ParticleBurst({
  burstKey,
  palette = 'celebration',
}: ParticleBurstProps) {
  const containerRef = useRef<HTMLDivElement>(null)
  const shouldReduceMotion = useReducedMotion()

  useEffect(() => {
    if (!burstKey || shouldReduceMotion) return
    const container = containerRef.current
    if (!container) return

    const colors = PALETTES[palette]
    const count = 14
    const animations: Animation[] = []

    container.innerHTML = ''

    for (let i = 0; i < count; i++) {
      const dot = document.createElement('span')
      const size = i % 3 === 0 ? 7 : 5
      dot.style.position = 'absolute'
      dot.style.left = '50%'
      dot.style.top = '50%'
      dot.style.width = `${size}px`
      dot.style.height = `${size}px`
      dot.style.marginLeft = `${-size / 2}px`
      dot.style.marginTop = `${-size / 2}px`
      dot.style.borderRadius = i % 2 === 0 ? '9999px' : '2px'
      dot.style.backgroundColor = colors[i % colors.length]
      dot.style.pointerEvents = 'none'

      container.appendChild(dot)

      const angle = (i / count) * Math.PI * 2 + (i % 2 === 0 ? 0.12 : -0.1)
      const distance = 48 + (i % 4) * 18
      const tx = Math.cos(angle) * distance
      const ty = Math.sin(angle) * distance
      const rot = (i % 2 === 0 ? 1 : -1) * 140

      const anim = dot.animate(
        [
          {
            transform: 'translate3d(0, 0, 0) scale(0.95) rotate(0deg)',
            opacity: 1,
          },
          {
            transform: `translate3d(${tx}px, ${ty}px, 0) scale(0.4) rotate(${rot}deg)`,
            opacity: 0,
          },
        ],
        {
          duration: 560 + (i % 3) * 80,
          easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
          fill: 'forwards',
        }
      )
      animations.push(anim)
    }

    const cleanupTimer = setTimeout(() => {
      animations.forEach((a) => a.cancel())
      if (container) container.innerHTML = ''
    }, 800)

    return () => {
      clearTimeout(cleanupTimer)
      animations.forEach((a) => a.cancel())
    }
  }, [burstKey, palette, shouldReduceMotion])

  return (
    <div
      ref={containerRef}
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 overflow-visible z-30"
    />
  )
}
