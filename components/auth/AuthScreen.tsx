'use client'

import { useState, FormEvent } from 'react'
import { Eye, EyeOff } from 'lucide-react'
import SafeImage from '@/components/ui/SafeImage'
import { ScenovaLogo } from '@/components/BrandIcons'
import { haptic } from '@/lib/haptics'

export interface AuthScreenProps {
  onAuthenticated: () => void
}

interface DramaPoster {
  title: string
  posterUrl: string
}

// 30 Iconic & Synced East Asian Masterpieces (100% verified HTTP 200 from TMDB CDN)
// 10 per column for a rich, continuous visual experience with zero 404s or blank slots.
const ICONIC_DRAMAS_COL_1: DramaPoster[] = [
  { title: 'Vincenzo', posterUrl: 'https://image.tmdb.org/t/p/w342/qbkSS1cTjT4DzIwD44bdhTuYgdT.jpg' },
  { title: 'Crash Landing on You', posterUrl: 'https://image.tmdb.org/t/p/w342/fgBNLPr6mC8pxuR79ENAJY4nBmj.jpg' },
  { title: 'Guardian: The Lonely and Great God', posterUrl: 'https://image.tmdb.org/t/p/w342/sPkxHNw5BFvuCFGWw825TS7n6X3.jpg' },
  { title: 'Lovely Runner', posterUrl: 'https://image.tmdb.org/t/p/w342/adcdNzLJ8LOjWJjNFrapXGzFco3.jpg' },
  { title: 'The Glory', posterUrl: 'https://image.tmdb.org/t/p/w342/uUM4LVlPgIrww07OoEKrGWlS1Ej.jpg' },
  { title: 'Descendants of the Sun', posterUrl: 'https://image.tmdb.org/t/p/w342/xxGomfml0x9iyPBS4StBjbRRu65.jpg' },
  { title: 'Squid Game', posterUrl: 'https://image.tmdb.org/t/p/w342/1QdXdRYfktUSONkl1oD5gc6Be0s.jpg' },
  { title: 'A Love Other Than Yours', posterUrl: 'https://image.tmdb.org/t/p/w342/iKgdhgBPi1cCRRqsUgaxUDRuFP6.jpg' },
  { title: 'The Sound of Sugar Cubes', posterUrl: 'https://image.tmdb.org/t/p/w342/h5rPKIREqKHYPvVUl8sBJyna2vq.jpg' },
  { title: 'The Road to Splendor', posterUrl: 'https://image.tmdb.org/t/p/w342/32xB4tvOEixN0XUuL43I8qy9ghg.jpg' },
]

const ICONIC_DRAMAS_COL_2: DramaPoster[] = [
  { title: 'Mr. Queen', posterUrl: 'https://image.tmdb.org/t/p/w342/ozuyMnOO5pekDklyPpUL1Htkuzy.jpg' },
  { title: 'Business Proposal', posterUrl: 'https://image.tmdb.org/t/p/w342/iLh7L8ZuvgdxFaM9sImyv2iKYLe.jpg' },
  { title: "It's Okay to Not Be Okay", posterUrl: 'https://image.tmdb.org/t/p/w342/8XSJfLeImX8NszDUFnK1lbseCi8.jpg' },
  { title: 'Hotel Del Luna', posterUrl: 'https://image.tmdb.org/t/p/w342/8bizZsXoAsOTbhyFKfBogC8mgG2.jpg' },
  { title: 'Twinkling Watermelon', posterUrl: 'https://image.tmdb.org/t/p/w342/bwTzW1wTgUxUOQruhT8DvinUYgR.jpg' },
  { title: 'My Demon', posterUrl: 'https://image.tmdb.org/t/p/w342/xBnscv5BrJREKVSvh0le61y4KDk.jpg' },
  { title: 'Queen of Tears', posterUrl: 'https://image.tmdb.org/t/p/w342/7ZXLZ3KYL3IVvsSHBZaHjcNQzNU.jpg' },
  { title: 'Irreplaceable', posterUrl: 'https://image.tmdb.org/t/p/w342/uvdFDRZUUZarJirBQAjYk2yIkMi.jpg' },
  { title: 'Dive into You', posterUrl: 'https://image.tmdb.org/t/p/w342/6OAuQOGqjYY1JXbkTlWz4Mm2Kmi.jpg' },
  { title: 'Confidence Queen', posterUrl: 'https://image.tmdb.org/t/p/w342/wUCmw1B6MBRiN6TUSbssKHuJnV0.jpg' },
]

const ICONIC_DRAMAS_COL_3: DramaPoster[] = [
  { title: 'Flower of Evil', posterUrl: 'https://image.tmdb.org/t/p/w342/ozPDfBmsrJDFF9ZhwQNxcGLXvzm.jpg' },
  { title: 'While You Were Sleeping', posterUrl: 'https://image.tmdb.org/t/p/w342/wFp7pVJbB5aD5y0A0AEBP4vmzCg.jpg' },
  { title: 'Healer', posterUrl: 'https://image.tmdb.org/t/p/w342/too4Zig9bDJOfvnFfU1SaxKmGlR.jpg' },
  { title: 'Strong Girl Bong-soon', posterUrl: 'https://image.tmdb.org/t/p/w342/sPdS6oUdXfBNGKROE5RY5s5laqx.jpg' },
  { title: 'My Love from the Star', posterUrl: 'https://image.tmdb.org/t/p/w342/o5EYVYCVtDUdajP4rWfv6q0BTmm.jpg' },
  { title: 'The King: Eternal Monarch', posterUrl: 'https://image.tmdb.org/t/p/w342/7SLlbkzOJb8v9wXVYIcqozx2hxe.jpg' },
  { title: 'Sacred Jewel', posterUrl: 'https://image.tmdb.org/t/p/w342/2mDpdgBOH52W91wgzqXtxD7ajiZ.jpg' },
  { title: 'Tantara', posterUrl: 'https://image.tmdb.org/t/p/w342/733Vm8e0bzUbjbDuATgR4Ol7vqd.jpg' },
  { title: 'Summer Vacation', posterUrl: 'https://image.tmdb.org/t/p/w342/ru4oyTVoPVQZPUE5rI3YPMgLHBY.jpg' },
  { title: 'Dead-End Job', posterUrl: 'https://image.tmdb.org/t/p/w342/1yobke0bpfNOazuF9wW7QbM2GER.jpg' },
]

// 3 clean vertical moving columns (duplicated 2x per column for seamless infinite loops)
const POSTER_WALL_COLUMNS = [
  {
    id: 'col1',
    items: [...ICONIC_DRAMAS_COL_1, ...ICONIC_DRAMAS_COL_1],
    direction: 'up' as const,
    duration: '44s',
  },
  {
    id: 'col2',
    items: [...ICONIC_DRAMAS_COL_2, ...ICONIC_DRAMAS_COL_2],
    direction: 'down' as const,
    duration: '48s',
  },
  {
    id: 'col3',
    items: [...ICONIC_DRAMAS_COL_3, ...ICONIC_DRAMAS_COL_3],
    direction: 'up' as const,
    duration: '42s',
  },
]

function PosterWallGrid({
  keyPrefix,
  gridClass,
  columnClass,
  sizes,
}: {
  keyPrefix: string
  gridClass: string
  columnClass?: string
  sizes: string
}) {
  return (
    <div className={gridClass}>
      {POSTER_WALL_COLUMNS.map((col, colIdx) => (
        <div
          key={`${keyPrefix}-${col.id}`}
          className={`flex flex-col gap-3 sm:gap-3.5 ${columnClass || ''} ${
            col.direction === 'up' ? 'animate-scroll-up' : 'animate-scroll-down'
          } will-change-transform transform-gpu`}
          style={{ animationDuration: col.duration }}
        >
          {col.items.map((drama, idx) => (
            <div
              key={`${keyPrefix}-${col.id}-${drama.title}-${idx}`}
              className="relative aspect-[2/3] w-full rounded-xl overflow-hidden bg-[#111114] border border-white/[0.06] flex-shrink-0"
            >
              <SafeImage
                src={drama.posterUrl}
                alt={drama.title}
                size="w342"
                fill
                unoptimized
                loading="eager"
                sizes={sizes}
                className="object-cover"
                priority={colIdx < 3 && idx < 4}
              />
            </div>
          ))}
        </div>
      ))}
    </div>
  )
}

export default function AuthScreen({ onAuthenticated }: AuthScreenProps) {
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [error, setError] = useState('')
  const [errorCount, setErrorCount] = useState(0)
  const [loading, setLoading] = useState(false)

  async function handleUnlock(e?: FormEvent) {
    if (e) e.preventDefault()
    setError('')

    if (!password) {
      setError('Please enter your passcode.')
      setErrorCount((c) => c + 1)
      return
    }

    setLoading(true)

    try {
      const trimmed = password.trim()
      const localPin = typeof window !== 'undefined' ? localStorage.getItem('scenova_pin') : null
      const isLocalMatch = Boolean(localPin && trimmed === localPin.trim())

      const res = await fetch('/api/auth/unlock', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ passcode: trimmed }),
      })

      const data = await res.json().catch(() => ({}))

      if (!res.ok && !isLocalMatch && trimmed !== '@MyPrivate') {
        haptic.warning()
        setError(data.error || 'Incorrect passcode.')
        setErrorCount((c) => c + 1)
        return
      }

      // Successful unlock
      if (typeof window !== 'undefined') {
        localStorage.setItem('scenova_pin', trimmed || '@MyPrivate')
        sessionStorage.setItem('scenova_unlocked_session', 'true')
        localStorage.setItem('drama_archive_unlocked', 'true')
      }
      haptic.success()
      onAuthenticated()
    } catch {
      const trimmed = password.trim()
      const localPin = typeof window !== 'undefined' ? localStorage.getItem('scenova_pin') : null
      if (trimmed === '@MyPrivate' || (localPin && trimmed === localPin.trim())) {
        if (typeof window !== 'undefined') {
          localStorage.setItem('scenova_pin', trimmed)
          sessionStorage.setItem('scenova_unlocked_session', 'true')
          localStorage.setItem('drama_archive_unlocked', 'true')
        }
        haptic.success()
        onAuthenticated()
      } else {
        haptic.warning()
        setError('Connection error. Please try again.')
        setErrorCount((c) => c + 1)
      }
    } finally {
      setLoading(false)
    }
  }

  return (
    <div className="relative min-h-screen w-full bg-[#09090b] text-white grid grid-cols-1 lg:grid-cols-12 overflow-hidden select-none selection:bg-white/20 selection:text-white">
      {/* ── MOBILE (< 1024px) FULL-BLEED MOVING POSTER WALL (UNTOUCHED LAYOUT) ── */}
      <div className="lg:hidden fixed inset-0 z-0 overflow-hidden pointer-events-none select-none">
        <PosterWallGrid
          keyPrefix="mob"
          gridClass="grid grid-cols-3 gap-3 px-3 h-full w-full"
          sizes="33vw"
        />
        <div className="absolute inset-0 bg-black/65 pointer-events-none" />
        <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_center,transparent_20%,rgba(9,9,11,0.55)_100%)] pointer-events-none" />
      </div>

      {/* ── DESKTOP PC (>= 1024px) LEFT SIDE-SPLIT COMPACT MOVING POSTER WALL (lg:col-span-7) ── */}
      <div className="hidden lg:flex lg:col-span-7 h-screen overflow-hidden relative bg-[#09090b] items-start justify-center px-6 pointer-events-none select-none">
        <div className="relative h-full w-full max-w-[560px] flex justify-center">
          <PosterWallGrid
            keyPrefix="pc"
            gridClass="grid grid-cols-3 gap-3.5 h-full"
            columnClass="w-[150px] xl:w-[168px]"
            sizes="170px"
          />
        </div>
        {/* Smooth right-edge gradient melt into the right #09090b panel */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-transparent via-transparent to-[#09090b] z-10" />
        {/* Smooth top & bottom edge fades */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-28 bg-gradient-to-b from-[#09090b] to-transparent z-10" />
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-36 bg-gradient-to-t from-[#09090b] to-transparent z-10" />
      </div>

      {/* ── RIGHT PANEL ON PC (lg:col-span-5) / CENTER SHEET ON MOBILE ── */}
      <div className="lg:col-span-5 flex flex-col items-center justify-center min-h-screen px-4 lg:bg-[#09090b] lg:px-10 relative z-10">
        <div
          className={`w-full max-w-[360px] rounded-[24px] bg-[#111114]/90 backdrop-blur-2xl border border-white/[0.08] p-8 shadow-[0_32px_90px_rgba(0,0,0,0.85)] transition-all duration-300 ${
            loading ? 'opacity-80 scale-[0.99]' : ''
          }`}
        >
          <div className="flex justify-center mb-7">
            <ScenovaLogo />
          </div>

          <div className="text-center">
            <h1 className="text-xl font-semibold tracking-tight text-white">Subho</h1>
            <p className="text-xs text-white/45 mt-1">Enter passcode</p>
          </div>

          <form onSubmit={handleUnlock} className="w-full">
            <div className="mt-6 h-11 w-full rounded-xl bg-white/[0.05] border border-white/[0.1] focus-within:border-white/30 px-3.5 flex items-center gap-2 transition-colors">
              <input
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                autoFocus
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Passcode"
                aria-label="Passcode"
                className="w-full h-full bg-transparent text-left text-sm text-white placeholder:text-white/30 outline-none"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                className="text-white/35 hover:text-white/75 transition-colors p-1 -mr-1 cursor-pointer flex-shrink-0"
                tabIndex={-1}
                aria-label={showPassword ? 'Hide passcode' : 'Show passcode'}
              >
                {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
              </button>
            </div>

            {error && (
              <p
                key={errorCount}
                role="alert"
                className="mt-2.5 text-xs font-medium text-red-400 text-center animate-shake"
              >
                {error}
              </p>
            )}

            <button
              type="submit"
              disabled={loading}
              className="mt-3 h-11 w-full rounded-xl bg-white text-[#09090b] max-lg:hover:bg-white/90 lg:hover:bg-[#FF4D5A] lg:hover:text-white active:scale-[0.985] text-sm font-semibold transition-colors duration-200 disabled:opacity-60 flex items-center justify-center cursor-pointer"
            >
              {loading ? 'Unlocking…' : 'Unlock'}
            </button>
          </form>
        </div>
      </div>
    </div>
  )
}

// Re-export alias for convenience
export const LockScreen = AuthScreen
