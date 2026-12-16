export type MascotMood = 'idle' | 'tea' | 'thinking' | 'sit'
export type MascotPose = MascotMood | 'walk1' | 'walk2' | 'avatar'

export type MascotBadge = 'OFFICIAL' | 'MELON'
export type MascotCategory = 'K-Drama' | 'C-Drama' | 'Melon / Rumor'

export interface MascotSection {
  type: 'confirmed' | 'melon'
  heading: string
  text: string
}

export interface MascotSource {
  title: string
  url: string
  source?: string
  badge?: MascotBadge
}

export interface ChatMessage {
  id: string
  role: 'user' | 'assistant'
  content: string
  sections?: MascotSection[]
  mood?: MascotMood
  sources?: MascotSource[]
  timestamp: number
}

export interface HotTeaItem {
  id: string
  title: string
  originalTitle?: string
  summary: string
  source: string
  url: string
  imageUrl?: string
  publishedAt: string
  relativeTime: string
  badge: MascotBadge
  category: MascotCategory
  region: 'K-Drama' | 'C-Drama'
  lang: 'en' | 'ko' | 'zh'
}

export interface MascotCurrentDrama {
  id: number
  title: string
  nativeTitle?: string
  country?: string
  releaseYear?: number
  rating?: number
  airingStatus?: string
}

export interface MascotArchiveContext {
  currentDrama?: MascotCurrentDrama | null
  watchingTitles: string[]
  watchlistTitles: string[]
  finishedCount: number
  totalCount: number
}
