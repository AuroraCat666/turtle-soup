export interface Identity { id: string; name: string }
export interface Account extends Identity { username: string; role: 'player' | 'admin'; hasAvatar: boolean }
export interface Friend extends Identity { username: string; hasAvatar: boolean; requestedBy: string; accepted: 0 | 1; unread: number }
export interface DirectMessage { id: number; senderId: string; body: string; createdAt: number }
export interface StorySubmission {
  id: number; playerName: string; story: string; completion: number | null
  accepted: 0 | 1; status: 'pending' | 'reviewed' | 'cancelled'; feedback: string | null; createdAt: string
}
export interface PlayerSession { account: Account | null }
export interface PlayerLibrary {
  favoriteIds: number[]
  history: {
    code: string
    name: string
    status: 'playing' | 'ended'
    puzzleTitle: string | null
    visitedAt: number
    hosted: 0 | 1
  }[]
}

export type Answer = '是' | '不是' | '是又不是' | '无关' | '关键'

export interface GameMessage {
  id: number
  playerName: string
  question: string
  answer: Answer | null
  isKey: boolean
  notice: string | null
  status: 'pending' | 'answered'
  createdAt: string
  answeredAt: string | null
}

export interface AiClue {
  id: number
  content: string
  questionCount: number
  createdAt: string
  author: string | null
}

export interface GameState {
  room: {
    id: number
    code: string
    name: string
    status: 'playing' | 'ended'
    roundNo: number
    hostName: string
    aiEndRequested: boolean
    hostLeft: boolean
    locked: boolean
    judgeMode: 'ai' | 'manual'
    createdAt: string
  }
  phase: 'playing' | 'ended' | 'waiting'
  puzzle: {
    id: number
    title: string
    surface: string
    hasCover?: boolean
    bottom: string | null
  } | null
  messages: GameMessage[]
  clues: AiClue[]
  keyPoints: (string | null)[]
  hostKeyPoints?: string[]
  submissions: StorySubmission[]
  stats: {
    questionCount: number
    keyCount: number
    pendingCount: number
  }
  onlineCount: number
  viewer: {
    isHost: boolean
    muted: boolean
  }
  members?: RoomMember[]
  aiConfigured: boolean
  serverTime: string
}

export interface RoomMember {
  sessionId: string
  name: string
  isHost: boolean
  muted: boolean
  lastSeenAt: string
}

export interface PuzzleSource {
  source: 'user' | 'system'
  uploader: { id: string; username: string; name: string } | null
}

export interface PuzzleSubmission {
  id: number; title: string; status: 'pending' | 'approved' | 'rejected'
  reviewNote: string | null; puzzleId: number | null; createdAt: number; reviewedAt: number | null
}

export interface SystemNotice { id: number; title: string; body: string; createdAt: number; readAt: number | null }
export interface NoticePageData { notices: SystemNotice[]; unread: number; hasMore: boolean }

export interface LobbyPuzzle extends PuzzleSource {
  id: number
  title: string
  surface: string
  activeRooms: number
  hasCover: boolean
}

export interface LobbyRoom {
  code: string
  name: string
  hostName: string
  status: 'playing'
  locked: boolean
  roundNo: number
  createdAt: string
  onlineCount: number
  puzzle: {
    id: number
    title: string
    surface: string
  } | null
}

export interface LobbyData {
  puzzles: LobbyPuzzle[]
  rooms: LobbyRoom[]
  playedIds: number[]
  stats: {
    activeRooms: number
    onlinePlayers: number
  }
  aiConfigured: boolean
  serverTime: string
}

export interface Puzzle {
  id: number
  title: string
  surface: string
  bottom: string
  keyPoints: string[]
  hasCover: boolean
  used: boolean
  createdAt: string
}

export interface AiLogEntry {
  time: string | null
  room?: string
  question?: string
  answer?: string
  durationMs?: number | null
  retried?: boolean
  attempts?: number
  error?: string | null
  fallback?: boolean
  rawOutputs?: string[]
}
