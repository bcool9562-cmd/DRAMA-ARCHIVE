'use client'

import { getUserDramas, moveDrama, removeDrama, onArchiveSync, getSavedDramasSync, UserDrama } from '@/lib/supabase/archive'
import { CheckCircle, Play, Trash2 } from 'lucide-react'
import { useEffect, useState } from 'react'
import DramaCard from '@/components/drama/DramaCard'
import { FINISHED_ICON_URI } from '@/lib/tab-icons'
import { haptic } from '@/lib/haptics'

interface FinishedTabProps {
  onOpenDrama: (id: number, preview?: UserDrama) => void
  onOpenPerson: (id: number, name?: string) => void
  activeCount?: number
}

export default function FinishedTab({ onOpenDrama, activeCount }: FinishedTabProps) {
  const [dramas, setDramas] = useState<UserDrama[]>(() =>
    getSavedDramasSync().filter((d) => d.status === 'finished')
  )
  const [loading, setLoading] = useState(dramas.length === 0)

  async function load() {
    const data = await getUserDramas('finished')
    setDramas(data)
    setLoading(false)
  }

  useEffect(() => {
    load()
    const unsubscribe = onArchiveSync((allDramas) => {
      setDramas(allDramas.filter((d) => d.status === 'finished'))
    })
    return () => unsubscribe()
  }, [])

  function handleOpenDrama(drama: UserDrama) {
    ;(document.activeElement as HTMLElement)?.blur()
    onOpenDrama(drama.tmdb_id, drama)
  }

  async function handleRewatch(dramaId: string) {
    haptic.medium()
    await moveDrama(dramaId, 'watching')
  }

  async function handleRemove(dramaId: string) {
    haptic.warning()
    await removeDrama(dramaId)
  }


  if (dramas.length === 0) {
    return (
      <div className="relative min-h-[calc(100vh-4rem)] w-full bg-[#09090b] flex flex-col items-center justify-center px-6 py-12 text-center">
        <div className="flex h-16 w-16 items-center justify-center rounded-2xl bg-white/[0.04] mb-4">
          <CheckCircle size={28} className="text-white/60" />
        </div>
        <h3 className="text-lg font-bold text-white tracking-tight">No Finished Dramas Yet</h3>
        <p className="mt-1 text-sm text-white/45 max-w-xs">
          When you complete a drama, mark it finished to keep a permanent archive of your journey.
        </p>
      </div>
    )
  }

  return (
    <div className="relative min-h-[calc(100vh-4rem)] w-full bg-[#09090b]">
      <div className="relative w-full max-w-7xl mx-auto px-6 sm:px-10 py-6 pb-24 flex flex-col gap-6">
        <div className="relative z-10 flex items-center justify-between">
          <div className="flex items-center gap-3.5">
            <div className="w-11 h-11 rounded-[12px] overflow-hidden bg-white/[0.04] ring-1 ring-white/[0.12] shadow-[0_8px_20px_rgba(0,0,0,0.55)] shrink-0">
              <img
                src={FINISHED_ICON_URI}
                alt=""
                width={128}
                height={128}
                loading="eager"
                decoding="sync"
                className="w-full h-full object-cover select-none"
              />
            </div>
            <div>
              <h2 className="text-xl font-bold tracking-tight text-white">Finished</h2>
              <p className="text-xs text-white/45">Completed drama archive</p>
            </div>
          </div>
        </div>

      <div
        key={`finished-grid-${activeCount ?? 0}`}
        style={{ animation: 'smoothGridReveal 0.85s cubic-bezier(0.33, 1, 0.68, 1) both' }}
        className="relative z-10 grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3.5 sm:gap-5"
      >
        {dramas.map((drama) => (
          <DramaCard
            key={drama.drama_id}
            drama={drama}
            onOpen={() => handleOpenDrama(drama)}
            actions={
              <div className="flex items-center gap-1.5 w-full">
                <button
                  title="Re-watch"
                  onClick={() => handleRewatch(drama.drama_id)}
                  className="relative overflow-hidden flex-1 h-8 rounded-full bg-white/[0.16] hover:bg-white/[0.26] border border-white/[0.22] text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-all duration-200 active:scale-95 cursor-pointer touch-manipulation select-none after:absolute after:inset-0 after:-translate-x-full hover:after:translate-x-full after:transition-transform after:duration-700 after:bg-gradient-to-r after:from-transparent after:via-white/15 after:to-transparent"
                >
                  <Play size={11} className="fill-white" />
                  <span>Rewatch</span>
                </button>
                <button
                  title="Remove from Archive"
                  onClick={() => handleRemove(drama.drama_id)}
                  className="w-8 h-8 rounded-full bg-white/[0.12] hover:bg-white/[0.24] border border-white/[0.2] text-white/90 hover:text-white flex items-center justify-center transition-all duration-200 active:scale-90 cursor-pointer touch-manipulation select-none"
                >
                  <Trash2 size={13} />
                </button>
              </div>
            }
          />
        ))}
        </div>
      </div>
    </div>
  )
}
