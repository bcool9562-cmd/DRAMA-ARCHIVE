'use client'

import { useState, useEffect } from 'react'

/**
 * Tracks whether the browser tab is currently visible.
 * Used to pause 3D ambient loops and mini-game timers cleanly when hidden.
 */
export function usePageVisible(): boolean {
  const [isVisible, setIsVisible] = useState<boolean>(() =>
    typeof document === 'undefined' ? true : document.visibilityState !== 'hidden'
  )

  useEffect(() => {
    if (typeof document === 'undefined') return
    const onVisibility = () => {
      setIsVisible(document.visibilityState !== 'hidden')
    }
    document.addEventListener('visibilitychange', onVisibility)
    return () => document.removeEventListener('visibilitychange', onVisibility)
  }, [])

  return isVisible
}

/**
 * Detects whether the primary pointer supports true hover (desktop mouse/trackpad).
 */
export function useSupportsFineHover(): boolean {
  const [fineHover, setFineHover] = useState(false)

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return
    const mq = window.matchMedia('(hover: hover) and (pointer: fine)')
    const sync = () => setFineHover(mq.matches)
    sync()
    mq.addEventListener?.('change', sync)
    return () => mq.removeEventListener?.('change', sync)
  }, [])

  return fineHover
}
