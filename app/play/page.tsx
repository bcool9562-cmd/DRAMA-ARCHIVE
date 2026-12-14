'use client'

import { useState, useLayoutEffect, useEffect } from 'react'
import dynamic from 'next/dynamic'
import { Loader2 } from 'lucide-react'
import AuthScreen from '@/components/auth/AuthScreen'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

// Lazy-load the SCENOVA Play interactive 3D Stage & Arcade bundle so the rest of SCENOVA stays fast
const ScenovaPlayRoot = dynamic(
  () => import('@/components/scenova-play/ScenovaPlayRoot'),
  {
    ssr: false,
    loading: () => (
      <div className="flex min-h-screen w-full flex-col items-center justify-center gap-3 bg-[#050507] text-white">
        <Loader2 size={28} className="animate-spin text-pink-400" />
        <p className="text-xs font-semibold tracking-wider uppercase text-white/50">
          Loading SCENOVA Play...
        </p>
      </div>
    ),
  }
)

export default function PlayPage() {
  const [isLockChecked, setIsLockChecked] = useState(false)
  const [isLocked, setIsLocked] = useState(true)

  useIsomorphicLayoutEffect(() => {
    try {
      const pin = localStorage.getItem('scenova_pin')
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768
      const isSessionUnlocked =
        typeof window !== 'undefined' &&
        sessionStorage.getItem('scenova_unlocked_session') === 'true'

      if (pin) {
        setIsLocked(!(isDesktop && isSessionUnlocked))
      } else {
        setIsLocked(false)
      }
    } catch {
      setIsLocked(false)
    }
    setIsLockChecked(true)
  }, [])

  if (!isLockChecked) {
    return <div className="fixed inset-0 bg-[#050507] z-[9999]" />
  }

  if (isLocked) {
    return (
      <AuthScreen
        onAuthenticated={() => {
          try {
            sessionStorage.setItem('scenova_unlocked_session', 'true')
            localStorage.setItem('drama_archive_unlocked', 'true')
          } catch { /* ignore */ }
          setIsLocked(false)
        }}
      />
    )
  }

  return <ScenovaPlayRoot />
}
