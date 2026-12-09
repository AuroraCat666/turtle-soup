import { createContext, useContext, useEffect, useState, type ReactNode } from 'react'
import { apiGet } from './api'
import type { Account, PlayerSession } from './types'

const PlayerContext = createContext<{
  session: PlayerSession | null
  sessionError: boolean
  updateAccount: (account: Account) => void
}>({ session: null, sessionError: false, updateAccount: () => {} })

export function PlayerProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<PlayerSession | null>(null)
  const [sessionError, setSessionError] = useState(false)
  useEffect(() => {
    const empty = { account: null }
    let active = true
    apiGet<PlayerSession>('/api/player/session').then(
      (value) => { if (active) setSession(value) },
      () => {
        if (active) {
          setSessionError(true)
          setSession(empty)
        }
      },
    )
    return () => { active = false }
  }, [])
  return (
    <PlayerContext.Provider value={{ session, sessionError, updateAccount: (account) => setSession({ account }) }}>
      {children}
    </PlayerContext.Provider>
  )
}

export function usePlayer() {
  return useContext(PlayerContext)
}

export function accountLink(path = window.location.pathname + window.location.search) {
  return '/account?next=' + encodeURIComponent(path)
}

export function returnPath() {
  const raw = new URLSearchParams(window.location.search).get('next')
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\')) return ''
  const url = new URL(raw, window.location.origin)
  if (url.origin !== window.location.origin || url.pathname.startsWith('/account')) return ''
  return url.pathname + url.search + url.hash
}
