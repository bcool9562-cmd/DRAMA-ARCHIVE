'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowUp,
  ArrowUpRight,
  ExternalLink,
  Minus,
  RefreshCw,
  RotateCcw,
  Sparkles,
  X,
} from 'lucide-react'
import MascotSprite from './MascotSprite'
import type {
  ChatMessage,
  HotTeaItem,
  MascotArchiveContext,
  MascotCategory,
  MascotMood,
} from './types'

const CHAT_STORAGE_KEY = 'scenova_mascot_chat_v1'
const HOT_CACHE_KEY = 'scenova_mascot_hot_v1'
const HOT_CACHE_TTL_MS = 10 * 60 * 1000

const MOOD_STATUS: Record<MascotMood, string> = {
  idle: 'On duty · Iced Americano in hand',
  tea: 'Spilling fresh industry tea',
  thinking: 'Digging through K/C-ent intel...',
  pout: 'Unimpressed... try harder',
}

interface MascotDrawerProps {
  context: MascotArchiveContext
  activeTab: 'ask' | 'tea'
  onTabChange: (tab: 'ask' | 'tea') => void
  onMoodChange: (mood: MascotMood) => void
  currentMood: MascotMood
  onClose: () => void
  onMinimizeToEdge: () => void
}

function renderFormattedLine(line: string, lineKey: number) {
  // Match [OFFICIAL] and [MELON / RUMOR] (even when wrapped in **bold**) before generic **bold** spans
  const tokenRegex =
    /((?:\*\*\s*)?\[OFFICIAL\](?:\s*\*\*)?|(?:\*\*\s*)?\[MELON(?:\s*\/\s*RUMOR)?\](?:\s*\*\*)?|\*\*[^*]+\*\*)/gi
  const parts = line.split(tokenRegex)

  return (
    <span key={lineKey}>
      {parts.map((part, idx) => {
        if (/^(?:\*\*\s*)?\[OFFICIAL\](?:\s*\*\*)?$/i.test(part)) {
          return (
            <span
              key={idx}
              className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25 text-[10px] font-semibold tracking-wide uppercase align-baseline"
            >
              OFFICIAL
            </span>
          )
        }
        if (/^(?:\*\*\s*)?\[MELON(?:\s*\/\s*RUMOR)?\](?:\s*\*\*)?$/i.test(part)) {
          return (
            <span
              key={idx}
              className="inline-flex items-center px-1.5 py-0.5 mx-0.5 rounded bg-amber-500/15 text-amber-300 border border-amber-500/25 text-[10px] font-semibold tracking-wide uppercase align-baseline"
            >
              MELON
            </span>
          )
        }
        if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
          return (
            <strong key={idx} className="font-semibold text-white">
              {part.slice(2, -2)}
            </strong>
          )
        }
        return <span key={idx}>{part}</span>
      })}
    </span>
  )
}

function FormattedReply({ text }: { text: string }) {
  const paragraphs = text.split(/\n{2,}/)
  return (
    <div className="space-y-2 text-[13px] leading-[1.55] text-white/88 select-text">
      {paragraphs.map((para, pIdx) => {
        const lines = para.split('\n').filter((l) => l.trim().length > 0)
        return (
          <div key={pIdx} className="space-y-1">
            {lines.map((line, lIdx) => {
              const trimmed = line.trim()
              const isBullet = /^[•\-*]\s+/.test(trimmed)
              const cleanLine = isBullet ? trimmed.replace(/^[•\-*]\s+/, '') : trimmed
              return isBullet ? (
                <div key={lIdx} className="flex items-start gap-2 pl-0.5">
                  <span className="mt-[7px] w-1 h-1 rounded-full bg-rose-400/80 shrink-0" />
                  <div className="flex-1">{renderFormattedLine(cleanLine, lIdx)}</div>
                </div>
              ) : (
                <p key={lIdx}>{renderFormattedLine(cleanLine, lIdx)}</p>
              )
            })}
          </div>
        )
      })}
    </div>
  )
}

export default function MascotDrawer({
  context,
  activeTab,
  onTabChange,
  onMoodChange,
  currentMood,
  onClose,
  onMinimizeToEdge,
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
  const [hotUpdatedAt, setHotUpdatedAt] = useState<string | null>(null)
  const [hotLoading, setHotLoading] = useState(false)
  const [hotFilter, setHotFilter] = useState<'All' | MascotCategory>('All')

  const scrollRef = useRef<HTMLDivElement>(null)
  const inputRef = useRef<HTMLInputElement>(null)

  // Save chat history to localStorage (pure client-side persistence, 0 Supabase touch)
  useEffect(() => {
    try {
      localStorage.setItem(CHAT_STORAGE_KEY, JSON.stringify(messages.slice(-24)))
    } catch {
      // Ignore quota errors
    }
  }, [messages])

  // Auto-scroll chat to bottom on new messages
  useEffect(() => {
    if (activeTab === 'ask' && scrollRef.current) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight
    }
  }, [messages, sending, activeTab])

  // Escape closes drawer cleanly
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
            setHotUpdatedAt(cached.updatedAt || null)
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
        setHotUpdatedAt(data?.updatedAt || null)
        try {
          sessionStorage.setItem(
            HOT_CACHE_KEY,
            JSON.stringify({ items, updatedAt: data?.updatedAt || null, ts: Date.now() })
          )
        } catch {
          // Ignore storage failure
        }
      }
    } finally {
      setHotLoading(false)
    }
  }, [])

  // Preload/fetch Hot Tea feed silently or when tab opens
  useEffect(() => {
    if (activeTab === 'tea' && hotItems.length === 0 && !hotLoading) {
      loadHotTea(false)
    }
  }, [activeTab, hotItems.length, hotLoading, loadHotTea])

  const sendMessage = useCallback(
    async (textOverride?: string) => {
      const text = (textOverride ?? input).trim()
      if (!text || sending) return

      onTabChange('ask')
      if (!textOverride) setInput('')

      const userMsg: ChatMessage = {
        id: `u-${Date.now()}`,
        role: 'user',
        content: text,
        timestamp: Date.now(),
      }
      const nextHistory = [...messages, userMsg]
      setMessages(nextHistory)
      setSending(true)
      onMoodChange('thinking')

      try {
        const res = await fetch('/api/mascot', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            message: text,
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
            : 'My demon intel hit a brief static wave. Give me a second and ask again.'
        const mood: MascotMood =
          data?.mood === 'tea' || data?.mood === 'thinking' || data?.mood === 'pout' || data?.mood === 'idle'
            ? data.mood
            : 'idle'

        onMoodChange(mood)
        const botMsg: ChatMessage = {
          id: `a-${Date.now()}`,
          role: 'assistant',
          content: replyText,
          mood,
          sources: Array.isArray(data?.sources) ? data.sources : [],
          timestamp: Date.now(),
        }
        setMessages((prev) => [...prev, botMsg])
      } catch {
        onMoodChange('pout')
        setMessages((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: 'assistant',
            content:
              'Connection slipped while grabbing your tea. Check your network and poke me again.',
            mood: 'pout',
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
      list.push(`Spoiler-free verdict: is ${title} worth sticking with?`)
    } else {
      list.push('Spill today’s hottest K-Drama & C-Drama tea')
      if (context.watchlistTitles.length > 0) {
        list.push('Pick my next binge from my Watchlist based on vibes')
      } else {
        list.push('Best currently airing K-Dramas everyone is buzzing about?')
      }
    }
    list.push('Any new Chinese drama melons or Weibo heat right now?')
    list.push('Latest confirmed Netflix / tvN drama casting news?')
    return list
  }, [context.currentDrama?.title, context.watchlistTitles.length])

  const filteredHotItems = useMemo(() => {
    if (hotFilter === 'All') return hotItems
    return hotItems.filter((item) => item.category === hotFilter)
  }, [hotItems, hotFilter])

  const activeSpriteMood: MascotMood = sending
    ? 'thinking'
    : activeTab === 'tea'
      ? 'tea'
      : currentMood

  return (
    <div
      role="dialog"
      aria-label="Gu-won Drama Companion"
      className="pointer-events-auto w-[380px] h-[540px] max-h-[calc(100vh-128px)] rounded-[24px] bg-[#111115]/94 backdrop-blur-2xl border border-white/[0.09] shadow-[0_28px_80px_rgba(0,0,0,0.85),inset_0_1px_0_rgba(255,255,255,0.07)] flex flex-col overflow-hidden origin-bottom-right mascot-drawer-enter"
    >
      {/* Header */}
      <div className="px-4 pt-3.5 pb-2.5 flex items-center justify-between gap-2 border-b border-white/[0.06]">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-10 h-10 rounded-full bg-white/[0.04] border border-white/[0.08] flex items-center justify-center shrink-0 overflow-hidden">
            <MascotSprite mood={activeSpriteMood} className="w-9 h-9" />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <h2 className="text-[14px] font-semibold tracking-tight text-white">Gu-won</h2>
              <span className="w-1.5 h-1.5 rounded-full bg-rose-400 shrink-0" />
            </div>
            <p className="text-[11px] text-white/45 truncate">
              {sending
                ? MOOD_STATUS.thinking
                : context.currentDrama?.title
                  ? `Eyeing ${context.currentDrama.title}`
                  : MOOD_STATUS[activeSpriteMood]}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1 shrink-0">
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
            onClick={onMinimizeToEdge}
            title="Tuck Gu-won to edge"
            aria-label="Minimize Gu-won to edge tab"
            className="w-7 h-7 rounded-full bg-white/[0.05] hover:bg-white/[0.11] text-white/55 hover:text-white flex items-center justify-center transition active:scale-[0.94] cursor-pointer"
          >
            <Minus className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={onClose}
            title="Close drawer"
            aria-label="Close Gu-won drawer"
            className="w-7 h-7 rounded-full bg-white/[0.06] hover:bg-white/[0.12] text-white/65 hover:text-white flex items-center justify-center transition active:scale-[0.94] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Editorial Tab Switcher */}
      <div className="px-4 flex items-center gap-6 border-b border-white/[0.06] bg-white/[0.015]">
        <button
          type="button"
          onClick={() => onTabChange('ask')}
          className={`relative py-2.5 text-[12.5px] transition-colors cursor-pointer ${
            activeTab === 'ask' ? 'font-semibold text-white' : 'font-medium text-white/50 hover:text-white/80'
          }`}
        >
          Ask
          {activeTab === 'ask' && (
            <span className="absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-rose-400" />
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
            <span className="text-[11px] font-medium tabular-nums text-white/40">
              {hotItems.length}
            </span>
          )}
          {activeTab === 'tea' && (
            <span className="absolute inset-x-0 bottom-0 h-[1.5px] rounded-full bg-rose-400" />
          )}
        </button>
      </div>

      {/* Body */}
      {activeTab === 'ask' ? (
        <>
          <div ref={scrollRef} className="mascot-scroll flex-1 overflow-y-auto px-4 py-3.5 space-y-3.5">
            {messages.length === 0 ? (
              <div className="space-y-4">
                <div className="rounded-2xl bg-white/[0.035] border border-white/[0.06] p-3.5 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-rose-300/90">
                    <Sparkles className="w-3 h-3" />
                    Demon Dispatch
                  </div>
                  <p className="text-[13px] leading-relaxed text-white/85">
                    {context.currentDrama?.title
                      ? `Oh, inspecting ${context.currentDrama.title}? Pour an Iced Americano and ask me about the cast buzz, confirmed news, or unverified melons.`
                      : `You have ${context.watchingTitles.length} airing on deck, ${context.watchlistTitles.length} queued, and ${context.finishedCount} finished. Want fresh K-Drama tea or a Watchlist verdict?`}
                  </p>
                </div>

                <div className="space-y-2">
                  <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/35 px-0.5">
                    Quick Sparks
                  </p>
                  <div className="flex flex-col gap-1.5">
                    {quickPrompts.map((prompt) => (
                      <button
                        key={prompt}
                        type="button"
                        onClick={() => sendMessage(prompt)}
                        className="group flex items-center justify-between gap-2 w-full text-left rounded-xl bg-white/[0.045] hover:bg-white/[0.08] border border-white/[0.06] px-3 py-2.5 text-[12.5px] text-white/82 hover:text-white transition active:scale-[0.985] cursor-pointer"
                      >
                        <span className="line-clamp-1">{prompt}</span>
                        <ArrowUpRight className="w-3.5 h-3.5 text-white/35 group-hover:text-white/75 shrink-0 transition-transform group-hover:translate-x-0.5" />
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
                    <div className="max-w-[85%] rounded-2xl rounded-br-md bg-white/[0.11] text-white px-3.5 py-2.5 text-[13px] leading-relaxed select-text">
                      {msg.content}
                    </div>
                  ) : (
                    <div className="max-w-[94%] rounded-2xl rounded-bl-md bg-white/[0.04] border border-white/[0.06] px-3.5 py-2.5 space-y-2.5">
                      <FormattedReply text={msg.content} />
                      {msg.sources && msg.sources.length > 0 && (
                        <div className="pt-2 border-t border-white/[0.06] flex flex-wrap gap-1.5">
                          {msg.sources.map((src, idx) => (
                            <a
                              key={`${src.url}-${idx}`}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              title={src.title}
                              className="inline-flex items-center gap-1 max-w-full rounded-md bg-white/[0.05] hover:bg-white/[0.1] border border-white/[0.07] px-2 py-1 text-[10.5px] text-white/70 hover:text-white transition"
                            >
                              {src.badge && (
                                <span
                                  className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                                    src.badge === 'OFFICIAL' ? 'bg-emerald-400' : 'bg-amber-400'
                                  }`}
                                />
                              )}
                              <span className="truncate max-w-[165px]">{src.source || src.title}</span>
                              <ExternalLink className="w-2.5 h-2.5 shrink-0 opacity-60" />
                            </a>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </div>
              ))
            )}

            {sending && (
              <div className="flex items-start">
                <div className="rounded-2xl rounded-bl-md bg-white/[0.04] border border-white/[0.06] px-3.5 py-2.5 inline-flex items-center gap-2 text-[12px] text-white/60">
                  <span className="inline-flex items-center gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400/80 animate-pulse" />
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400/60 animate-pulse [animation-delay:150ms]" />
                    <span className="w-1.5 h-1.5 rounded-full bg-rose-400/40 animate-pulse [animation-delay:300ms]" />
                  </span>
                  <span>Checking K/C-ent dispatches...</span>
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
            className="p-3 border-t border-white/[0.06] bg-black/25"
          >
            <div className="flex items-center gap-2 rounded-xl bg-white/[0.05] border border-white/[0.08] focus-within:border-white/25 px-3 py-1.5 transition-colors">
              <input
                ref={inputRef}
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={
                  context.currentDrama?.title
                    ? `Ask tea on ${context.currentDrama.title}...`
                    : 'Ask rumors, casting, recs...'
                }
                disabled={sending}
                className="flex-1 bg-transparent text-[13px] text-white placeholder:text-white/35 focus:outline-none"
              />
              <button
                type="submit"
                disabled={!input.trim() || sending}
                aria-label="Send message to Gu-won"
                className="w-7 h-7 rounded-lg bg-white text-black hover:bg-white/90 disabled:opacity-30 flex items-center justify-center shrink-0 transition active:scale-[0.94] cursor-pointer disabled:cursor-default"
              >
                <ArrowUp className="w-3.5 h-3.5 stroke-[2.2]" />
              </button>
            </div>
          </form>
        </>
      ) : (
        /* Hot Tea Feed Tab */
        <div className="flex-1 flex flex-col min-h-0">
          {/* Category Filter Bar */}
          <div className="px-4 py-2.5 flex items-center justify-between gap-2 border-b border-white/[0.05]">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
              {(['All', 'K-Drama', 'C-Drama', 'Cast Buzz'] as const).map((cat) => (
                <button
                  key={cat}
                  type="button"
                  onClick={() => setHotFilter(cat)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition cursor-pointer whitespace-nowrap ${
                    hotFilter === cat
                      ? 'bg-white/[0.12] text-white'
                      : 'text-white/50 hover:text-white/80 hover:bg-white/[0.05]'
                  }`}
                >
                  {cat}
                </button>
              ))}
            </div>
            {hotUpdatedAt && (
              <span className="text-[10px] text-white/30 tabular-nums shrink-0">
                Live
              </span>
            )}
          </div>

          {/* Scrollable Cards */}
          <div className="mascot-scroll flex-1 overflow-y-auto px-3.5 py-3 space-y-2">
            {hotLoading && hotItems.length === 0 ? (
              Array.from({ length: 4 }).map((_, i) => (
                <div
                  key={i}
                  className="rounded-xl bg-white/[0.03] border border-white/[0.05] p-3 space-y-2 animate-pulse"
                >
                  <div className="h-3 w-28 rounded bg-white/[0.07]" />
                  <div className="h-3.5 w-full rounded bg-white/[0.07]" />
                  <div className="h-3.5 w-3/4 rounded bg-white/[0.05]" />
                </div>
              ))
            ) : filteredHotItems.length === 0 ? (
              <div className="py-12 text-center space-y-2">
                <p className="text-[13px] text-white/60">No dispatches in this category right now.</p>
                <button
                  type="button"
                  onClick={() => loadHotTea(true)}
                  className="text-[12px] text-rose-300 hover:text-rose-200 underline underline-offset-4 cursor-pointer"
                >
                  Refresh feeds
                </button>
              </div>
            ) : (
              filteredHotItems.map((item) => (
                <div
                  key={item.id}
                  className="rounded-xl bg-white/[0.035] hover:bg-white/[0.06] border border-white/[0.06] p-3 transition-colors space-y-2"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <span
                        className={`inline-flex items-center px-1.5 py-0.5 rounded text-[9.5px] font-semibold tracking-wide uppercase border ${
                          item.badge === 'OFFICIAL'
                            ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/25'
                            : 'bg-amber-500/15 text-amber-300 border-amber-500/25'
                        }`}
                      >
                        {item.badge}
                      </span>
                      <span className="text-[10.5px] font-medium text-white/45 truncate">
                        {item.category}
                      </span>
                    </div>
                    <span className="text-[10.5px] text-white/35 tabular-nums shrink-0">
                      {item.relativeTime}
                    </span>
                  </div>

                  <p className="text-[12.5px] font-medium leading-snug text-white/92 select-text">
                    {item.title}
                  </p>

                  {item.summary && !item.summary.endsWith(' report') && (
                    <p className="text-[11px] text-white/45 line-clamp-1">{item.summary}</p>
                  )}

                  <div className="flex items-center justify-between gap-2 pt-0.5">
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-[11px] text-white/45 hover:text-white/80 transition truncate max-w-[175px]"
                    >
                      <span className="truncate">{item.source}</span>
                      <ExternalLink className="w-2.5 h-2.5 shrink-0" />
                    </a>

                    <button
                      type="button"
                      onClick={() =>
                        sendMessage(
                          `Spill the full tea and background on this story: "${item.title}" (${item.source}) — separate [OFFICIAL] facts from [MELON / RUMOR] speculation.`
                        )
                      }
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-rose-300 hover:text-rose-200 transition active:scale-[0.96] cursor-pointer shrink-0"
                    >
                      <span>Spill details</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      )}
    </div>
  )
}
