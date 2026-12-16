'use client'

import DesktopMascotMount from '@/components/scenova-mascot/DesktopMascotMount'

import { useState, useEffect, useLayoutEffect, useCallback } from 'react'
import AuthScreen from '@/components/auth/AuthScreen'
import TopNavbar from '@/components/nav/TopNavbar'
import BottomNav, { TabId } from '@/components/nav/BottomNav'
import SearchTab, { type DiscoverData } from '@/components/tabs/SearchTab'
import WatchlistTab from '@/components/tabs/WatchlistTab'
import WatchingTab from '@/components/tabs/WatchingTab'
import FinishedTab from '@/components/tabs/FinishedTab'
import NotificationSheet from '@/components/notifications/NotificationSheet'
import NavStackModal, { type StackItem } from '@/components/nav/NavStackModal'
import ToastContainer from '@/components/Toast'
import { getSavedDramasSync, onArchiveSync, fetchArchive, type UserDrama } from '@/lib/supabase/archive'
import { WATCHLIST_ICON_URI, WATCHING_ICON_URI, FINISHED_ICON_URI } from '@/lib/tab-icons'

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect

export default function AppShell() {
  const [isLockChecked, setIsLockChecked] = useState(false)
  const [isLocked, setIsLocked] = useState(true)
  const [activeTab, setActiveTab] = useState<TabId>(() => {
    if (typeof window !== 'undefined') {
      try {
        const params = new URLSearchParams(window.location.search)
        const tabParam = params.get('tab') as TabId
        if (tabParam && ['search', 'watchlist', 'watching', 'finished'].includes(tabParam)) {
          return tabParam
        }
      } catch { /* ignore */ }
    }
    return 'search'
  })
  const [tabSwitchCounts, setTabSwitchCounts] = useState<Record<TabId, number>>({
    search: 0,
    watchlist: 0,
    watching: 0,
    finished: 0,
  })
  const [showNotifications, setShowNotifications] = useState(false)
  const [savedDramas, setSavedDramas] = useState<UserDrama[]>(() => getSavedDramasSync())
  const [discoverData, setDiscoverData] = useState<DiscoverData | null>(null)

  // Pre-paint synchronous lock check — ensures zero open-screen blink on PC & Phone
  useIsomorphicLayoutEffect(() => {
    try {
      const pin = localStorage.getItem('scenova_pin')
      const isDesktop = typeof window !== 'undefined' && window.innerWidth >= 768
      const isSessionUnlocked =
        typeof window !== 'undefined' &&
        sessionStorage.getItem('scenova_unlocked_session') === 'true'

      if (pin) {
        if (isDesktop && isSessionUnlocked) {
          // On PC, keep unlocked during the active browser session across tab switching & reloads!
          setIsLocked(false)
        } else {
          // Fresh browser session without unlocked token or locked mobile: start locked
          setIsLocked(true)
          try {
            sessionStorage.removeItem('scenova_unlocked_session')
          } catch { /* ignore */ }
        }
      } else {
        // No pin configured yet
        setIsLocked(false)
      }
    } catch {
      setIsLocked(false)
    }
    setIsLockChecked(true)
  }, [])

  // Auto-lock whenever app is backgrounded on mobile, or user explicitly locks
  useEffect(() => {
    function handleLockOnBackground() {
      if (typeof window === 'undefined') return
      const isDesktop = window.innerWidth >= 768
      // On desktop PC (>= 768px), NEVER auto-lock when switching browser tabs (e.g. YouTube)!
      if (isDesktop) return

      if (localStorage.getItem('scenova_pin') && document.visibilityState === 'hidden') {
        setIsLocked(true)
        try {
          sessionStorage.removeItem('scenova_unlocked_session')
        } catch { /* ignore */ }
      }
    }

    function handlePageHide() {
      if (typeof window === 'undefined') return
      const isDesktop = window.innerWidth >= 768
      // On desktop PC, preserve session so reload/intra-session tab remains unlocked
      if (isDesktop) return

      if (localStorage.getItem('scenova_pin')) {
        setIsLocked(true)
        try {
          sessionStorage.removeItem('scenova_unlocked_session')
        } catch { /* ignore */ }
      }
    }

    document.addEventListener('visibilitychange', handleLockOnBackground)
    window.addEventListener('pagehide', handlePageHide)
    return () => {
      document.removeEventListener('visibilitychange', handleLockOnBackground)
      window.removeEventListener('pagehide', handlePageHide)
    }
  }, [])

  // 100% Real-Time Cloud Sync: Re-fetch cloud archive whenever window gains focus or becomes visible
  useEffect(() => {
    // Initial fetch on mount to sync with cloud immediately
    fetchArchive().catch(() => {})

    function handleCloudSync() {
      if (typeof document !== 'undefined' && document.visibilityState === 'visible') {
        fetchArchive().catch(() => {})
      }
    }

    function handleFocusSync() {
      fetchArchive().catch(() => {})
    }

    window.addEventListener('focus', handleFocusSync)
    document.addEventListener('visibilitychange', handleCloudSync)
    return () => {
      window.removeEventListener('focus', handleFocusSync)
      document.removeEventListener('visibilitychange', handleCloudSync)
    }
  }, [])

  // Synchronous tab switching with instant scroll reset before browser paint
  const handleTabChange = useCallback((tab: TabId) => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
      try {
        window.history.replaceState(null, '', tab === 'search' ? '/' : `/?tab=${tab}`)
      } catch { /* ignore */ }
    }
    setTabSwitchCounts(prev => ({ ...prev, [tab]: prev[tab] + 1 }))
    setActiveTab(tab)
  }, [])

  // Guarantee scroll is at (0, 0) before paint of new tab
  useIsomorphicLayoutEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
    }
  }, [activeTab])

  // Unified navigation stack — shared across all tabs
  const [navStack, setNavStack] = useState<StackItem[]>([])
  const [navDepth, setNavDepth] = useState(0)

  useEffect(() => {
    const unsub = onArchiveSync(setSavedDramas)
    return () => unsub()
  }, [])

  useEffect(() => {
    fetch('/api/discover?region=ALL')
      .then(res => res.ok ? res.json() : null)
      .then(data => { if (data) setDiscoverData(data) })
      .catch(() => {})
  }, [])

  // Pre-decode inlined tab icons on mount so tab switches render icons at 0ms with zero flash
  useEffect(() => {
    if (typeof window === 'undefined') return
    for (const src of [WATCHLIST_ICON_URI, WATCHING_ICON_URI, FINISHED_ICON_URI]) {
      const img = new window.Image()
      img.src = src
      void img.decode?.().catch(() => {})
    }
  }, [])

  // Keep shared SWR airing alerts warm on mount and in sync with archive mutations
  useEffect(() => {
    void import('@/lib/airing/store').then(({ ensureAiringAlerts }) =>
      ensureAiringAlerts(savedDramas)
    )
  }, [savedDramas])


  async function handleLock() {
    setIsLocked(true)
    try {
      if (!localStorage.getItem('scenova_pin')) {
        localStorage.setItem('scenova_pin', '@MyPrivate')
      }
      sessionStorage.removeItem('scenova_unlocked_session')
      localStorage.setItem('drama_archive_unlocked', 'false')
      fetch('/api/auth/lock', { method: 'POST' }).catch(() => {})
    } catch { /* ignore */ }
  }

  const handleNavEmpty = useCallback(() => setNavStack([]), [])
  const handleNavStackChange = useCallback((depth: number) => setNavDepth(depth), [])

  // Called by tabs to open a drama or person page
  function openDrama(id: number, preview?: any) {
    setNavStack([{ type: 'drama', id, preview }])
  }
  function openPerson(id: number, name?: string) {
    setNavStack([{ type: 'person', id, name }])
  }

  useEffect(() => {
    if (typeof window !== 'undefined') {
      ;(window as any).__openDrama = openDrama
      ;(window as any).__openPerson = openPerson
    }
  }, [])

  // 1. While determining lock state, render solid dark screen (NO BLINK)
  if (!isLockChecked) {
    return <div className="fixed inset-0 bg-[#09090b] z-[9999]" />
  }

  // 2. While locked, render ONLY AuthScreen — never render navbar, dock, or tabs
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

  const modalOpen = navDepth > 0 || navStack.length > 0

  return (
    <div className={`${activeTab === 'search' ? 'bg-[#000000]' : 'bg-[#09090b]'} relative min-h-screen overflow-x-hidden text-white ${modalOpen ? 'overflow-hidden' : ''}`}>
      <ToastContainer />

      {/* Deep indigo-violet corner light-up + gentle breathing drift on Home / Explore ONLY */}
      {activeTab === 'search' && (
        <div
          aria-hidden="true"
          className={`pointer-events-none fixed inset-0 overflow-hidden z-0 ${
            modalOpen ? 'max-md:invisible' : ''
          }`}
        >
          <div className="absolute inset-0 animate-corner-lightup">
            <div
              className="absolute inset-0 animate-corner-breathe"
              style={{
                background:
                  'radial-gradient(ellipse 72% 58% at 0% 0%, rgba(88, 56, 188, 0.42) 0%, rgba(59, 43, 145, 0.24) 36%, transparent 68%), radial-gradient(ellipse 46% 40% at 14% 6%, rgba(109, 72, 214, 0.16) 0%, transparent 62%)',
              }}
            />
          </div>
        </div>
      )}

      {/* Full-Width Top Navbar Strip */}
      <TopNavbar
        onLogoClick={() => {
          handleTabChange('search')
        }}
        onNotificationsClick={() => setShowNotifications(true)}
        onLockClick={handleLock}
        savedDramas={savedDramas}
      />

      {/* Main content — paused/hidden only on mobile when modal is open so phone GPU does NOT render background elements, but visible on PC for genuine Gaussian blur */}
      <main className={`relative z-10 bg-transparent pt-[calc(4rem+env(safe-area-inset-top,0px))] ${modalOpen ? 'max-md:invisible max-md:pointer-events-none' : ''}`}>
        {activeTab === 'search' && (
          <SearchTab
            onOpenDrama={openDrama}
            onOpenPerson={openPerson}
            onTabChange={handleTabChange}
            discoverData={discoverData}
            onDiscoverLoaded={setDiscoverData}
          />
        )}

        {activeTab === 'watchlist' && (
          <WatchlistTab
            onOpenDrama={openDrama}
            onOpenPerson={openPerson}
            activeCount={tabSwitchCounts.watchlist}
          />
        )}

        {activeTab === 'watching' && (
          <WatchingTab
            onOpenDrama={openDrama}
            onOpenPerson={openPerson}
            activeCount={tabSwitchCounts.watching}
          />
        )}

        {activeTab === 'finished' && (
          <FinishedTab
            onOpenDrama={openDrama}
            onOpenPerson={openPerson}
            activeCount={tabSwitchCounts.finished}
          />
        )}
      </main>

      {/* Bottom dock — hidden when modal is open to prevent GPU compositing */}
      {!modalOpen && (
        <BottomNav
          activeTab={activeTab}
          onTabChange={handleTabChange}
        />
      )}

      {/* Notifications sheet */}
      {showNotifications && (
        <NotificationSheet
          onClose={() => setShowNotifications(false)}
          onDramaClick={(tmdbId, preview) => {
            setShowNotifications(false)
            openDrama(tmdbId, preview)
          }}
          savedDramas={savedDramas}
        />
      )}

      {/* Unified iOS Navigation Stack Modal */}
      {navStack.length > 0 && (
        <NavStackModal
          initialStack={navStack}
          onEmpty={handleNavEmpty}
          onStackChange={handleNavStackChange}
        />
      )}

      {/* PC-only Gu-won drama companion (lazy-loaded strictly at >= 1024px) */}
      <DesktopMascotMount savedDramas={savedDramas} navStack={navStack} />
    </div>
  )
}
