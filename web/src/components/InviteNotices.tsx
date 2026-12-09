import { useEffect, useState } from 'react'
import { apiGet, apiPut, errorMessage } from '../api'
import { usePlayer } from '../playerSession'
import styles from './SocialPanel.module.css'

type Notice = { id: number; status: 'pending' | 'accepted' | 'declined'; code: string; roomName: string; playerName: string; incoming: 0 | 1 }

export function InviteNotices() {
  const account = usePlayer().session?.account
  const [notices, setNotices] = useState<Notice[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    if (!account?.id) return
    let active = true
    const load = () => apiGet<{ notices: Notice[] }>('/api/social/notices').then(
      (result) => { if (active) setNotices(result.notices) }, () => {},
    )
    void load()
    const timer = window.setInterval(load, 3500)
    return () => { active = false; window.clearInterval(timer) }
  }, [account?.id])

  async function respond(notice: Notice, action: 'accepted' | 'declined' | 'seen') {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      const result = await apiPut<{ code: string }>('/api/social/invites/' + notice.id, { action })
      setNotices((items) => items.filter((item) => item.id !== notice.id))
      if (action === 'accepted') location.assign('/room/' + result.code)
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  const notice = notices[0]
  if (!account || !notice) return null
  return <aside className={styles.noticeStack} aria-label="房间邀请">
    <div className={styles.notice}>
      <p role="status">{notice.incoming
        ? notice.playerName + ' 邀请你加入「' + notice.roomName + '」'
        : notice.playerName + (notice.status === 'accepted' ? ' 已接受' : ' 已拒绝') + '你的房间邀请'}</p>
      <div className={styles.actions}>{notice.incoming ? <>
        <button className={styles.primary} disabled={busy} onClick={() => void respond(notice, 'accepted')}>加入房间</button>
        <button className={styles.button} disabled={busy} onClick={() => void respond(notice, 'declined')}>拒绝</button>
      </> : <button className={styles.button} disabled={busy} onClick={() => void respond(notice, 'seen')}>知道了</button>}</div>
      {error && <div role="alert" className={styles.error}>{error}</div>}
    </div>
  </aside>
}