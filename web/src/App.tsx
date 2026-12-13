import { AccountGate } from './components/AccountGate'
import { SubmissionPage } from './components/SubmissionPage'
import { ReviewQueuePage } from './components/ReviewQueuePage'
import { SystemNoticePage } from './components/SystemNotices'
import { InviteNotices } from './components/InviteNotices'
import { FriendsPage } from './components/FriendsPage'
import { ProfilePage } from './components/ProfilePage'
import { PuzzlePreviewPage } from './components/PuzzlePreviewPage'
import { PlayerProvider } from './playerSession'
import { AccountPage } from './components/AccountPage'
import { AdminPage } from './components/AdminPage'
import { CreateRoomPage } from './components/CreateRoomPage'
import { JoinRoomPage } from './components/JoinRoomPage'
import { LobbyPage } from './components/LobbyPage'
import { PlayerApp } from './components/PlayerApp'

export function App() {
  return <PlayerProvider><div className="ef ef-contours"><Routes /><InviteNotices /></div></PlayerProvider>
}

function Routes() {
  const path = window.location.pathname.replace(/\/+$/, '') || '/'

  if (path === '/account') return <AccountPage />
  if (path === '/friends') return <AccountGate><FriendsPage /></AccountGate>
  if (path === '/submit') return <AccountGate><SubmissionPage /></AccountGate>
  if (path === '/inbox') return <AccountGate><SystemNoticePage /></AccountGate>
  if (path === '/admin/submissions') return <ReviewQueuePage />
  const profile = path.match(/^\/u\/([A-Za-z0-9_]{3,24})$/)
  if (profile) return <ProfilePage username={profile[1]} />
  const preview = path.match(/^\/puzzle\/(\d+)$/)
  if (preview) return <PuzzlePreviewPage id={Number(preview[1])} />

  if (path === '/admin' || path.startsWith('/admin/')) {
    return <AdminPage />
  }

  const roomMatch = path.match(/^\/room\/([a-zA-Z0-9]{4,12})$/)
  if (roomMatch) {
    return <AccountGate><PlayerApp roomCode={roomMatch[1].toUpperCase()} /></AccountGate>
  }

  const createMatch = path.match(/^\/create\/(\d+)$/)
  if (createMatch) {
    return <AccountGate><CreateRoomPage puzzleId={Number(createMatch[1])} /></AccountGate>
  }

  if (path === '/join') {
    return <AccountGate><JoinRoomPage /></AccountGate>
  }

  return <LobbyPage />
}
