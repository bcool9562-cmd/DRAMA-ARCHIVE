'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  ExternalLink,
  EyeOff,
  Footprints,
  Pin,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import type {
  ChatMessage,
  HotTeaItem,
  MascotArchiveContext,
  MascotMood,
} from './types'

const CHAT_STORAGE_KEY = 'scenova_mascot_chat_v2'
const HOT_CACHE_KEY = 'scenova_mascot_hot_v2'
const HOT_CACHE_TTL_MS = 10 * 60 * 1000

type HotFilter = 'All' | 'K-Drama' | 'C-Drama' | 'Melons'

interface MascotDrawerProps {
  context: MascotArchiveContext
  activeTab: 'ask' | 'tea'
  onTabChange: (tab: 'ask' | 'tea') => void
  onMoodChange: (mood: MascotMood) => void
  currentMood: MascotMood
  roamEnabled: boolean
  onToggleRoam: () => void
  onClose: () => void
  onHideMascot: () => void
}

function renderCleanInlineText(line: string) {
  const clean = line.replace(/\*\*?\s*\[(OFFICIAL|MELON(?:\s*\/\s*RUMOR)?)\]\s*\*\*?/gi, '').trim()
  const parts = clean.split(/(\*\*[^*]+\*\*)/g)
  return parts.map((part, idx) => {
    if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
      return (
        <strong key={idx} className="font-semibold text-white">
          {part.slice(2, -2)}
        </strong>
      )
    }
    return <span key={idx}>{part}</span>
  })
}

function FormattedProse({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/).filter((p) => p.trim().length > 0)
  return (
    <div className="space-y-2 text-[13px] leading-[1.55] text-white/90 select-text">
      {paragraphs.map((para, pIdx) => {
        const lines = para.split('\n').filter((l) => l.trim().length > 0)
        return (
          <div key={pIdx} className="space-y-1">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim()
              const isBullet = /^[•\-*]\s+/.test(trimmed)
              const body = isBullet ? trimmed.replace(/^[•\-*]\s+/, '') : trimmed
              return isBullet ? (
                <div key={lIdx} className="flex items-start gap-2 pl-0.5">
                  <span className="mt-[7px] w-1.5 h-1.5 rounded-full bg-rose-400/80 shrink-0" />
                  <p className="flex-1">{renderCleanInlineText(body)}</p>
                </div>
              ) : (
                <p key={lIdx}>{renderCleanInlineText(body)}</p>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

function StoryThumbnail({ item }: { item: HotTeaItem }) {
  const [failed, setFailed] = useState(false)
  const fallbackBg =
    item.category === 'Melon / Rumor'
      ? 'from-violet-500/25 via-[#1c1627] to-rose-500/20'
      : item.region === 'C-Drama'
        ? 'from-amber-500/25 via-[#1d1814] to-rose-500/15'
        : 'from-rose-500/25 via-[#1c151d] to-amber-500/15'

  const initials = item.source
    .split(/\s+/)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() || '')
    .join('')

  return (
    <div
      className={`w-16 h-16 rounded-xl overflow-hidden shrink-0 bg-gradient-to-br ${fallbackBg} ring-1 ring-white/[0.08] flex items-center justify-center relative`}
    >
      {item.imageUrl && !failed ? (
        <img
          src={item.imageUrl}
          alt=""
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="w-full h-full object-cover object-top transition-transform duration-300 group-hover:scale-105"
        />
      ) : (
        <span className="text-[12px] font-bold tracking-wider text-white/55">{initials || 'TV'}</span>
      )}
    </div>
  )
}

function shortenTitle(title: string, maxLen = 46): string {
  const clean = title.trim()
  if (clean.length <= maxLen) return clean
  return `${clean.slice(0, maxLen - 1).trimEnd()}…`
}

export default function MascotDrawer({
  context,
  activeTab,
  onTabChange,
  onMoodChange,
  currentMood,
  roamEnabled,
  onToggleRoam,
  onClose,
  onHideMascot,
}: MascotDrawerProps) {
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    if (typeof window === 'undefined') return []
    try {
      const raw = localStorage.getItem(CHAT_STORAGE_KEY)
      if (!raw) return []
      const parsed = JSON.parse(raw)
      return Array.isArray(parsed) ? parsed.slice(-24) : []
    } catch {
      return []
    }
  })

  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)

  const [hotItems, setHotItems] = useState<HotTeaItem[]>([])
  const [hotLoading, setHotLoading] = useState(false)
  const [hotFilter, setHotFilter] = useState<HotFilter>('All')

  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-24)))
    } catch {
      // Ignore quota errors
    }
  }, [messages])

  useEffect(() => {
    if (activeTab === 'ask' && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, sending, activeTab])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [onClose])

  const loadHotTea = useCallback(async (forceRefresh = false) => {
    if (!forceRefresh && typeof window !== 'undefined') {
      try {
        const cachedRaw = sessionStorage.getItem(HOT_CACHE_KEY)
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw)
          if (cached?.ts && Date.now() - cached.ts < HOT_CACHE_TTL_MS && Array.isArray(cached.items)) {
            setHotItems(cached.items)
            return
          }
        }
      } catch {
        // Ignore session cache parse failures
      }
    }

    setHotLoading(true)
    try {
      const res = await fetch('/api/mascot?feed=hot')
      if (res.ok) {
        const data = await res.json()
        const items = Array.isArray(data?.items) ? data.items : []
        setHotItems(items)
        try {
          sessionStorage.setItem(
            HOT_CACHE_KEY,
            JSON.stringify({ items, ts: Date.now() })
          )
        } catch {
          // Ignore storage failure
        }
      }
    } finally {
      setHotLoading(false)
    }
  }, [])

  useEffect(() => {
    if (activeTab === 'tea' && hotItems.length === 0 && !hotLoading) {
      loadHotTea(false)
    }
  }, [activeTab, hotItems.length, hotLoading, loadHotTea])

  const sendMessage = useCallback(
    async (
      textOverride?: string,
      storyPayload?: { title: string; source?: string; url?: string; category?: string }
    ) => {
      const visibleText = (textOverride ?? input).trim()
      if (!visibleText || sending) return

      onTabChange('ask')
      if (!textOverride) setInput('')

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: visibleText,
        timestamp: Date.now(),
      }
      setMessages((prev) => [...prev, userMsg])
      setSending(true)
      onMoodChange('thinking')

      try {
        const res = await fetch('/api/mascot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: visibleText,
            story: storyPayload || null,
            history: messages.slice(-6).map((m) => ({ role: m.role, content: m.content })),
            context: {
              currentDrama: context.currentDrama || null,
              watching: context.watchingTitles,
              watchlist: context.watchlistTitles,
              finishedCount: context.finishedCount,
              totalCount: context.totalCount,
            },
          }),
        })

        const data = await res.json().catch(() => null)
        const replyText =
          typeof data?.reply === 'string' && data.reply.trim()
            ? data.reply.trim()
            : 'My intel hit a brief static wave. Give me a second and ask again.'
        const mood: MascotMood =
          data?.mood === 'tea' || data?.mood === 'thinking' || data?.mood === 'sit' || data?.mood === 'idle'
            ? data.mood
            : 'idle'

        onMoodChange(mood)
        const botMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: replyText,
          sections: Array.isArray(data?.sections) ? data.sections : [],
          mood,
          sources: Array.isArray(data?.sources) ? data.sources : [],
          timestamp: Date.now(),
        }
        setMessages((prev) => [...prev, botMsg])
      } catch {
        onMoodChange('sit')
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content: 'Connection slipped while grabbing your tea. Check your network and poke me again.',
            mood: 'sit',
            timestamp: Date.now(),
          },
        ])
      } finally {
        setSending(false)
      }
    },
    [input, sending, onTabChange, messages, onMoodChange, context]
  )

  const quickPrompts = useMemo(() => {
    const title = context.currentDrama?.title
    const list: string[] = []
    if (title) {
      list.push(`Any fresh tea or cast buzz around ${title}?`)
      list.push(`Spoiler-free check: is ${title} worth finishing?`)
    } else {
      list.push('Spill today’s hottest K-Drama & C-Drama tea')
      if (context.watchlistTitles.length > 0) {
        list.push('Pick my next binge from my Watchlist based on vibes')
      } else {
        list.push('Best currently airing K-Dramas everyone is watching?')
      }
    }
    list.push('Any new Chinese drama melons or Weibo buzz right now?')
    list.push('Latest confirmed Netflix / tvN drama casting news?')
    return list
  }, [context.currentDrama?.title, context.watchlistTitles.length])

  const filteredHotItems = useMemo(() => {
    if (hotFilter === 'All') return hotItems
    if (hotFilter === 'Melons') return hotItems.filter((item) => item.badge === 'MELON' || item.category === 'Melon / Rumor')
    return hotItems.filter((item) => item.region === hotFilter)
  }, [hotItems, hotFilter])

  const headerSubtitle = sending
    ? 'Checking live wire…'
    : context.currentDrama?.title
      ? `Eyeing ${context.currentDrama.title}`
      : currentMood === 'tea'
        ? 'Spilling fresh tea'
        : roamEnabled
          ? 'Roaming mode'
          : 'Parked on deck'

  return (
    <div
      role="dialog"
      aria-label="Jeong Gu-won Drama Companion"
      className="pointer-events-auto relative w-[388px] h-[min(540px,calc(100vh-110px))] rounded-[26px] bg-[#0f0f14]/95 backdrop-blur-2xl border border-white/[0.1] shadow-[0_28px_80px_rgba(0,0,0,0.88),inset_0_1px_0_rgba(255,255,255,0.08)] flex flex-col overflow-hidden origin-bottom-right mascot-drawer-enter"
    >
      {/* Warm My Demon Crimson-Amber Corner Ambient Glow */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_75%_55%_at_12%_0%,rgba(225,29,72,0.18),rgba(245,158,11,0.08)_45%,transparent_75%)]"
      />

      {/* Header */}
      <div className="relative z-10 px-4 pt-3.5 pb-3 flex items-center justify-between gap-2 border-b border-white/[0.07]">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-11 h-11 rounded-2xl overflow-hidden ring-1 ring-rose-400/35 bg-[#1a131c] shrink-0 shadow-[0_4px_14px_rgba(225,29,72,0.2)]">
            <img
              src="/mascot/guwon-avatar.webp"
              alt="Jeong Gu-won"
              className="w-full h-full object-cover select-none"
              draggable={false}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[14.5px] font-semibold tracking-tight text-white">Jeong Gu-won</h2>
              <span className="w-1.5 h-1.5 rounded-full bg-gradient-to-r from-rose-400 to-amber-300 shrink-0" />
            </div>
            <p className="text-[11px] text-white/50 truncate">{headerSubtitle}</p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleRoam}
            title={roamEnabled ? 'Park Gu-won in place' : 'Let Gu-won roam'}
            aria-label={roamEnabled ? 'Park mascot' : 'Let mascot roam'}
            className={`h-7 px-2.5 rounded-full inline-flex items-center gap-1 text-[11px] font-medium transition active:scale-[0.95] cursor-pointer border ${
              roamEnabled
                ? 'bg-rose-500/15 border-rose-400/30 text-rose-200 hover:bg-rose-500/22'
                : 'bg-white/[0.06] border-white/[0.08] text-white/65 hover:text-white hover:bg-white/[0.1]'
            }`}
          >
            {roamEnabled ? <Footprints className="w-3 h-3" /> : <Pin className="w-3 h-3" />}
            <span>{roamEnabled ? 'Roam' : 'Park'}</span>
          </button>

          {activeTab === 'ask' && messages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                setMessages([])
                onMoodChange('idle')
              }}
              title="Clear chat"
              aria-label="Clear chat history"
              className="w-7 h-7 rounded-full bg-white/[0.05] hover:bg-white/[0.11] text-white/55 hover:text-white flex items-center justify-center transition active:scale-[0.94] cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}

          {activeTab === 'tea' && (
            <button
              type="button"
              onClick={() => loadHotTea(true)}
              disabled={hotLoading}
              title="Refresh live tea"
              aria-label="Refresh Hot Tea feed"
              className="w-7 h-7 rounded-full bg-white/[0.05] hover:bg-white/[0.11] text-white/55 hover:text-white flex items-center justify-center transition active:scale-[0.94] cursor-pointer disabled:opacity-40"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${hotLoading ? 'animate-spin' : ''}`} />
            </button>
          )}

          <button
            type="button"
            onClick={onHideMascot}
            title="Hide Gu-won"
            aria-label="Hide Gu-won"
            className="w-7 h-7 rounded-full bg-white/[0.05] hover:bg-white/[0.11] text-white/55 hover:text-white flex items-center justify-center transition active:scale-[0.94] cursor-pointer"
          >
            <EyeOff className="w-3.5 h-3.5" />
          </button>

          <button
            type="button"
            onClick={onClose}
            title="Close drawer"
            aria-label="Close Gu-won drawer"
            className="w-7 h-7 rounded-full bg-white/[0.07] hover:bg-white/[0.14] text-white/70 hover:text-white flex items-center justify-center transition active:scale-[0.94] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Editorial Tab Switcher */}
      <div className="relative z-10 px-4 flex items-center gap-6 border-b border-white/[0.06] bg-white/[0.015]">
        <button
          type="button"
          onClick={() => onTabChange('ask')}
          className={`relative py-2.5 text-[12.5px] transition-colors cursor-pointer ${
            activeTab === 'ask' ? 'font-semibold text-white' : 'font-medium text-white/50 hover:text-white/80'
          }`}
        >
          Ask
          {activeTab === 'ask' && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-gradient-to-r from-rose-400 to-amber-300" />
          )}
        </button>

        <button
          type="button"
          onClick={() => onTabChange('tea')}
          className={`relative py-2.5 text-[12.5px] inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
            activeTab === 'tea' ? 'font-semibold text-white' : 'font-medium text-white/50 hover:text-white/80'
          }`}
        >
          Hot Tea
          {hotItems.length > 0 && (
            <span className="text-[11px] font-medium tabular-nums text-amber-300/75">
              {hotItems.length}
            </span>
          )}
          {activeTab === 'tea' && (
            <span className="absolute inset-x-0 bottom-0 h-[2px] rounded-full bg-gradient-to-r from-rose-400 to-amber-300" />
          )}
        </button>
      </div>

      {/* Body */}
      {activeTab === 'ask' ? (
        <>
          <div ref={scrollRef} className="mascot-scroll relative z-10 flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-gradient-to-br from-rose-500/[0.1] via-white/[0.03] to-amber-500/[0.07] border border-white/[0.08] p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[10.5px] font-semibold uppercase tracking-[0.1em] text-rose-300">
                    <Sparkles className="w-3 h-3 text-amber-300" />
                    My Demon Insider
                  </div>
                  <p className="text-[13px] leading-relaxed text-white/88">
                    {context.currentDrama?.title
                      ? `Oh, inspecting ${context.currentDrama.title}? Pour an Iced Americano and ask me about cast chemistry, verified press news, or unconfirmed set rumors.`
                      : `You have ${context.watchingTitles.length} airing on deck, ${context.watchlistTitles.length} queued, and ${context.finishedCount} finished. Ready for fresh K-Drama tea or a Watchlist verdict?`}
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-[10.5px] font-semibold uppercase tracking-[0.1em] text-white/38 px-0.5">
                    Quick Sparks
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => sendMessage(prompt)}
                        className="group flex items-center justify-between gap-2 w-full text-left rounded-xl bg-white/[0.045] hover:bg-gradient-to-r hover:from-rose-500/[0.12] hover:to-amber-500/[0.06] border border-white/[0.07] hover:border-rose-400/25 px-3 py-2.5 text-[12.5px] text-white/85 hover:text-white transition active:scale-[0.985] cursor-pointer"
                      >
                        <span className="line-clamp-1">{prompt}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-rose-300/60 group-hover:text-amber-300 shrink-0 transition-transform group-hover:translate-x-0.5" />
                      </button>
                    ))}
                  </div>
                </div>
              </div>
            ) : (
              messages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex flex-col ${msg.role === 'user' ? 'items-end' : 'items-start'}`}
                >
                  {msg.role === 'user' ? (
                    <div className="max-w-[85%] rounded-2xl rounded-br-sm bg-gradient-to-br from-rose-500/25 to-amber-500/15 border border-rose-400/20 text-white px-3.5 py-2.5 text-[13px] leading-relaxed select-text">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="max-w-[96%] rounded-2xl rounded-bl-sm bg-white/[0.04] border border-white/[0.07] px-3.5 py-3 space-y-3">
                      <FormattedProse text={msg.content} />

                      {msg.sections && msg.sections.length > 0 && (
                        <div className="space-y-2.5 pt-0.5">
                          {msg.sections.map((sec, sIdx) => {
                            const isMelon = sec.type === 'melon'
                            return (
                              <div
                                key={sIdx}
                                className={`border-l-2 pl-3 py-0.5 space-y-0.5 ${
                                  isMelon
                                    ? 'border-amber-400/80'
                                    : 'border-emerald-400/80'
                                }`}
                              >
                                <div className="flex items-center gap-1.5">
                                  <span
                                    className={`w-1.5 h-1.5 rounded-full ${
                                      isMelon ? 'bg-amber-400' : 'bg-emerald-400'
                                    }`}
                                  />
                                  <span
                                    className={`text-[10.5px] font-semibold uppercase tracking-[0.06em] ${
                                      isMelon ? 'text-amber-300' : 'text-emerald-300'
                                    }`}
                                  >
                                    {isMelon ? 'Melon / Rumor' : 'Confirmed'}
                                  </span>
                                  {sec.heading && (
                                    <span className="text-[11px] font-medium text-white/55 truncate">
                                      · {sec.heading}
                                    </span>
                                  )}
                                </div>
                                <p className="text-[12.5px] leading-relaxed text-white/85 select-text">
                                  {renderCleanInlineText(sec.text)}
                                </p>
                              </div>
                            )
                          })}
                        </div>
                      )}

                      {msg.sources && msg.sources.length > 0 && (
                        <div className="pt-2 border-t border-white/[0.06] flex flex-wrap gap-1.5">
                          {msg.sources.map((src, idx) => (
                            <a
                              key={`${src.url}-${idx}`}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={src.title}
                              className={`inline-flex items-center gap-1.5 max-w-full rounded-lg px-2 py-1 text-[10.5px] font-medium transition border ${
                                src.badge === 'MELON'
                                  ? 'bg-amber-500/[0.1] hover:bg-amber-500/[0.18] border-amber-400/20 text-amber-200/90'
                                  : 'bg-emerald-500/[0.08] hover:bg-emerald-500/[0.16] border-emerald-400/20 text-emerald-200/90'
                              }`}
                            >
                              <span
                                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                  src.badge === 'MELON' ? 'bg-amber-400' : 'bg-emerald-400'
                                }`}
                              />
                              <span className="truncate max-w-[155px]">{src.source || src.title}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-65" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}

            {/* Inline animated status next to Gu-won's portrait avatar */}
            {sending && (
              <div className="flex items-center gap-2.5 px-1 py-1">
                <div className="w-7 h-7 rounded-full overflow-hidden bg-rose-500/15 ring-1 ring-rose-400/35 flex items-center justify-center shrink-0">
                  <img
                    src="/mascot/guwon-avatar.webp"
                    alt=""
                    className="w-full h-full object-cover select-none"
                    draggable={false}
                  />
                </div>
                <div className="flex items-center gap-2 text-[12px] text-white/60">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce [animation-duration:900ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-amber-300 animate-bounce [animation-duration:900ms] [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400 animate-bounce [animation-duration:900ms] [animation-delay:300ms]" />
                  </span>
                  <span className="text-white/65">Scanning K/C-ent dispatches…</span>
                </div>
              </div>
            )}
          </div>

          {/* Composer */}
          <form
            onSubmit={(e) => {
              e.preventDefault()
              sendMessage()
            }}
            className="relative z-10 p-3 border-t border-white/[0.06] bg-black/30"
          >
            <div className="flex items-center gap-2 rounded-xl bg-white/[0.05] border border-white/[0.08] focus-within:border-rose-400/35 px-3 py-1.5 transition-colors">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  context.currentDrama?.title
                    ? `Ask tea on ${context.currentDrama.title}…`
                    : 'Ask rumors, casting, recs…'
                }
                disabled={sending}
                className="flex-1 bg-transparent text-[13px] text-white placeholder:text-white/35 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Send message to Gu-won"
                className="w-7 h-7 rounded-lg bg-gradient-to-br from-rose-500 to-amber-500 text-white hover:brightness-110 disabled:opacity-30 disabled:grayscale flex items-center justify-center shrink-0 transition active:scale-[0.94] cursor-pointer disabled:cursor-default shadow-[0_3px_12px_rgba(244,63,94,0.35)]"
              >
                <ArrowUp className="w-3.5 h-3.5 stroke-[2.3]" />
              </button>
            </div>
          </form>
        </>
      ) : (
        /* Hot Tea Tab */
        <div className="relative z-10 flex-1 flex flex-col min-h-0">
          {/* Vibrant Filter Pills */}
          <div className="px-4 py-2.5 flex items-center gap-1.5 border-b border-white/[0.06] overflow-x-auto no-scrollbar">
            {([
              { id: 'All', activeCls: 'bg-gradient-to-r from-rose-500/25 to-amber-500/20 text-white ring-1 ring-rose-400/30' },
              { id: 'K-Drama', activeCls: 'bg-[#FB7185]/20 text-[#FDA4AF] ring-1 ring-[#FB7185]/35' },
              { id: 'C-Drama', activeCls: 'bg-[#FBBF24]/20 text-[#FDE68A] ring-1 ring-[#FBBF24]/35' },
              { id: 'Melons', activeCls: 'bg-[#C084FC]/20 text-[#D8B4FE] ring-1 ring-[#C084FC]/35' },
            ] as const).map(({ id, activeCls }) => (
              <button
                key={id}
                type="button"
                onClick={() => setHotFilter(id)}
                className={`px-2.5 py-1 rounded-full text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                  hotFilter === id
                    ? activeCls
                    : 'text-white/50 hover:text-white/85 hover:bg-white/[0.05]'
                }`}
              >
                {id}
              </button>
            ))}
          </div>

          {/* Hairline-divided Rich Rows */}
          <div className="mascot-scroll flex-1 overflow-y-auto divide-y divide-white/[0.06]">
            {hotLoading && hotItems.length === 0 ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div key={i} className="px-4 py-3 flex items-center gap-3 animate-pulse">
                  <div className="w-16 h-16 rounded-xl bg-white/[0.07] shrink-0" />
                  <div className="flex-1 space-y-2">
                    <div className="h-3 w-28 rounded bg-white/[0.07]" />
                    <div className="h-3.5 w-full rounded bg-white/[0.07]" />
                    <div className="h-3 w-1/2 rounded bg-white/[0.05]" />
                  </div>
                </div>
              ))
            ) : filteredHotItems.length === 0 ? (
              <div className="py-12 text-center space-y-2 px-4">
                <p className="text-[13px] text-white/60">No dispatches in this category right now.</p>
                <button
                  type="button"
                  onClick={() => loadHotTea(true)}
                  className="text-[12px] text-rose-300 hover:text-amber-300 underline underline-offset-4 cursor-pointer"
                >
                  Refresh feeds
                </button>
              </div>
            ) : (
              filteredHotItems.map((item) => {
                const chipClass =
                  item.category === 'Melon / Rumor'
                    ? 'bg-[#C084FC]/14 text-[#D8B4FE]'
                    : item.region === 'C-Drama'
                      ? 'bg-[#FBBF24]/14 text-[#FCD34D]'
                      : 'bg-[#FB7185]/14 text-[#FDA4AF]'

                const isMelon = item.badge === 'MELON'

                return (
                  <div
                    key={item.id}
                    className="group px-4 py-3 hover:bg-white/[0.035] transition-colors flex items-start gap-3"
                  >
                    <StoryThumbnail item={item} />

                    <div className="flex-1 min-w-0 space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <span
                          className={`inline-flex items-center px-2 py-0.5 rounded-full text-[10px] font-semibold tracking-wide ${chipClass}`}
                        >
                          {item.category}
                        </span>

                        <div className="flex items-center gap-1.5 text-[10.5px] text-white/45 shrink-0">
                          <span className="inline-flex items-center gap-1">
                            <span
                              className={`w-1.5 h-1.5 rounded-full ${
                                isMelon ? 'bg-[#C084FC]' : 'bg-emerald-400'
                              }`}
                            />
                            <span className={isMelon ? 'text-purple-200/80' : 'text-emerald-200/80'}>
                              {isMelon ? 'Rumor' : 'Official'}
                            </span>
                          </span>
                          <span className="text-white/25">·</span>
                          <span className="tabular-nums text-white/40">{item.relativeTime}</span>
                        </div>
                      </div>

                      <p className="text-[12.5px] font-medium leading-snug text-white/95 line-clamp-2 select-text">
                        {item.title}
                      </p>

                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <a
                          href={item.url}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1 text-[11px] text-white/45 hover:text-white/85 transition truncate max-w-[140px]"
                        >
                          <span className="truncate">{item.source}</span>
                          <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                        </a>

                        <button
                          type="button"
                          onClick={() =>
                            sendMessage(`Spill the tea on "${shortenTitle(item.title)}"`, {
                              title: item.title,
                              source: item.source,
                              url: item.url,
                              category: item.category,
                            })
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-semibold bg-gradient-to-r from-rose-300 to-amber-200 bg-clip-text text-transparent hover:brightness-110 transition active:scale-[0.96] cursor-pointer shrink-0"
                        >
                          <span>Spill details</span>
                          <ArrowUpRight className="w-3 h-3 text-amber-300" />
                        </button>
                      </div>
                    </div>
                  </div>
                )
              })
            )}
          </div>
        </div>
      )}
    </div>
  )
}
