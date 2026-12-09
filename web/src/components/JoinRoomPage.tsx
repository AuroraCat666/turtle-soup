import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ApiError, apiGet, errorMessage } from '../api'
import type { LobbyData } from '../types'
import { SiteHeader } from './SiteHeader'
import styles from './LobbyPages.module.css'

export function JoinRoomPage() {
  const [data, setData] = useState<LobbyData | null>(null)
  const [code, setCode] = useState('')
  const [roomsError, setRoomsError] = useState('')
  const [roomsLoading, setRoomsLoading] = useState(true)
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    try {
      setData(await apiGet<LobbyData>('/api/lobby'))
      setRoomsError('')
    } catch (failure) {
      setRoomsError(errorMessage(failure))
    } finally {
      setRoomsLoading(false)
    }
  }, [])

  useEffect(() => {
    document.title = '加入房间 · 海龟汤'
    void load()
    const timer = window.setInterval(() => { if (!document.hidden) void load() }, 15_000)
    return () => window.clearInterval(timer)
  }, [load])

  async function joinRoom(event: FormEvent) {
    event.preventDefault()
    const roomCode = code.trim().toUpperCase()
    if (!/^[A-Z0-9]{4,12}$/.test(roomCode)) {
      setError('请输入有效的房间码')
      return
    }
    setBusy(true)
    setError('')
    try {
      await apiGet(`/api/rooms/${encodeURIComponent(roomCode)}`)
      window.location.assign(`/room/${roomCode}`)
    } catch (failure) {
      if (failure instanceof ApiError && failure.status === 423) { location.assign('/room/' + roomCode); return }
      setError(errorMessage(failure))
      setBusy(false)
    }
  }

  return (
    <div className={styles.page}>
      <SiteHeader section="join" />
      <main className={styles.joinMain}>
        <div className={styles.backRow}>
          <a href="/" className={styles.backLink}>
            <span aria-hidden="true">←</span>
            返回汤面库
          </a>
          <span className={styles.routeNote}>加入房间</span>
        </div>

        <div className={styles.joinGrid}>
          <section className={styles.joinEntry} aria-labelledby="join-title">
            <p className={styles.eyebrow}>已有房间</p>
            <h1 id="join-title" className={styles.joinTitle}>
              输入房间码，
              <br />
              <span className={styles.heroQuiet}>进入同一桌。</span>
            </h1>
            <p className={styles.joinLead}>
              输入朋友发来的房间码，或者在右侧选择正在进行的房间。
            </p>
            <form className={styles.codeForm} onSubmit={joinRoom}>
              <label className={styles.fieldLabel} htmlFor="room-code">
                房间码
              </label>
              <div className={styles.codeRow}>
                <input
                  id="room-code"
                  className={styles.codeInput}
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.replace(/[^a-zA-Z0-9]/g, '').slice(0, 12).toUpperCase())
                  }
                  placeholder="例如 A7K9Q2"
                  autoComplete="off"
                  autoCapitalize="characters"
                  spellCheck={false}
                />
                <button type="submit" className={styles.primaryButton} disabled={busy}>
                  {busy ? '正在进入…' : '加入'}
                </button>
              </div>
              {error ? (
                <p className={styles.formError} role="alert">
                  {error}
                </p>
              ) : null}
            </form>
            <div className={styles.joinAlternative}>
              <span>没有房间码？</span>
              <a href="/">从汤面库新开一桌</a>
            </div>
          </section>

          <section className={styles.roomsPanel} aria-labelledby="active-rooms-title">
            <div className={styles.roomsHeader}>
              <div>
                <p className={styles.kicker}>大厅</p>
                <h2 id="active-rooms-title">正在进行的房间</h2>
              </div>
              <span>{data ? `${data.rooms.length} 桌` : '—'}</span>
            </div>

            {roomsLoading ? <p role="status">正在刷新房间…</p> : data && data.rooms.length ? (
              <div className={styles.roomList}>
                {data.rooms.map((room) => (
                  <a className={styles.roomRow} href={`/room/${room.code}`} key={room.code}>
                    <span className={styles.roomCode}>{room.code}</span>
                    <span className={styles.roomInfo}>
                      <strong>{room.name}{room.locked && ' · 密码房'}</strong>
                      <span>{room.puzzle?.title || '汤面已删除'}</span>
                    </span>
                    <span className={styles.roomOnline}>{room.onlineCount} 人在线</span>
                    <span className={styles.roomArrow} aria-hidden="true">
                      →
                    </span>
                  </a>
                ))}
              </div>
            ) : roomsError ? (
              <div className={styles.roomsEmpty} role="alert"><span>{roomsError}</span><button type="button" className={styles.secondaryButton} onClick={() => void load()}>重新加载</button></div>
            ) : (
              <div className={styles.roomsEmpty}>
                <strong>现在没有进行中的房间</strong>
                <span>回到汤面库，选一条故事开第一桌。</span>
              </div>
            )}
          </section>
        </div>
      </main>
      <footer className={styles.footer}>
        <span>海龟汤 · 局域网推理房间</span>
        <span>房间码由六位字母与数字组成</span>
      </footer>
    </div>
  )
}
