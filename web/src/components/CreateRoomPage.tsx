import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { storyArtwork } from '../storyArtwork'
import { apiGet, apiPost, errorMessage } from '../api'
import { usePlayer } from '../playerSession'
import type { LobbyData } from '../types'
import { SiteHeader } from './SiteHeader'
import styles from './LobbyPages.module.css'

export function CreateRoomPage({ puzzleId }: { puzzleId: number }) {
  const { session } = usePlayer()
  const account = session?.account
  const [judgeMode, setJudgeMode] = useState<'ai' | 'manual'>('ai')
  const [data, setData] = useState<LobbyData | null>(null)
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [roomName, setRoomName] = useState('')
  const [locked, setLocked] = useState(false)
  const [pin, setPin] = useState('')
  const [formError, setFormError] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    document.title = '创建房间 · 海龟汤'
    let active = true
    apiGet<LobbyData>('/api/lobby')
      .then((next) => {
        if (active) setData(next)
      })
      .catch((failure) => {
        if (active) setLoadError(errorMessage(failure))
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const puzzle = useMemo(
    () => data?.puzzles.find((item) => item.id === puzzleId) ?? null,
    [data, puzzleId],
  )

  const author = Boolean(account && puzzle?.uploader?.id === account.id)
  const played = Boolean(data?.playedIds.includes(puzzleId))
  const canUseAi = Boolean(data?.aiConfigured) && !author && !played
  const selectedMode = canUseAi ? judgeMode : 'manual'

  async function createRoom(event: FormEvent) {
    event.preventDefault()
    if (busy || !account) return
    setBusy(true)
    setFormError('')
    try {
      const state = await apiPost<{ room: { code: string } }>('/api/rooms', {
        puzzleId,
        judgeMode: selectedMode,
        roomName: roomName.trim() || undefined,
        pin: locked ? pin : undefined,
      })
      window.location.assign(`/room/${state.room.code}`)
    } catch (failure) {
      setFormError(errorMessage(failure))
      setBusy(false)
    }
  }

  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.innerMain}>
        <div className={styles.backRow}>
          <a href="/" className={styles.backLink}>
            <span aria-hidden="true">←</span>
            返回汤面库
          </a>
          <span className={styles.routeNote}>创建房间</span>
        </div>

        {loading ? (
          <div className={styles.loadingState}>正在载入汤面…</div>
        ) : loadError ? (
          <div className={styles.errorState}>
            <p>{loadError}</p>
            <button type="button" className={styles.secondaryButton} onClick={() => window.location.reload()}>
              重新加载
            </button>
          </div>
        ) : !puzzle ? (
          <div className={styles.emptyState}>
            <strong>这条汤面不存在</strong>
            <span>它可能已被删除，请返回汤面库重新选择。</span>
            <a href="/">返回汤面库</a>
          </div>
        ) : (
          <div className={styles.createGrid}>
            <section className={styles.previewPanel} aria-labelledby="create-title">
              <img className={styles.previewCover} src={storyArtwork(puzzle)} alt="" />
              <div className={styles.previewMeta}>
                <span className="ef-tag">No.{String(puzzle.id).padStart(3, '0')}</span>
                {puzzle.activeRooms > 0 ? <span>{puzzle.activeRooms} 桌正在进行</span> : null}
              </div>
              <h1 id="create-title" className={styles.previewTitle}>
                {puzzle.title}
              </h1>
              <p className={styles.previewSurface}>{puzzle.surface}</p>
              <div className={styles.previewNotes}>
                <div>
                  <span>玩法</span>
                  <p>玩家只能看到这段汤面，通过是非问题向裁判逼近汤底。</p>
                </div>
                <div>
                  <span>结束</span>
                  <p>房主裁判可宣布结局，AI 裁判也可在故事判定通过后结束本局。结局后问答可以只读复盘。</p>
                </div>
              </div>
            </section>

            <section className={styles.formPanel} aria-labelledby="room-form-title">
              <p className="ef-eyebrow slash">Create room</p>
              <h2 id="room-form-title" className={styles.formTitle}>
                设置你的房间
              </h2>
              <p className={styles.formLead}>
                创建后可复制邀请链接，邀请朋友一起推理。
              </p>
              <form className={styles.roomForm} onSubmit={createRoom}>
                <label className={styles.fieldLabel} htmlFor="create-room-name">
                  房间名 <span>可选</span>
                </label>
                <input
                  id="create-room-name"
                  className={styles.textInput}
                  value={roomName}
                  onChange={(event) => setRoomName(event.target.value)}
                  placeholder="例如：周五推理局"
                  maxLength={32}
                />
                <label className={styles.fieldLabel} htmlFor="judge-mode">裁判方式</label>
                <select id="judge-mode" className={styles.textInput} value={selectedMode} onChange={(event) => setJudgeMode(event.target.value as 'ai' | 'manual')}>
                  {canUseAi && <option value="ai">AI 裁判</option>}
                  <option value="manual">房主裁判</option>
                </select>
                <p className={styles.formFine}>{selectedMode === 'ai'
                  ? '所有玩家一起提问，由 AI 判定。'
                  : '房主可提前查看汤底，手动判定玩家的提问。'}</p>
                <label className={styles.fieldLabel}><input type="checkbox" checked={locked} onChange={(event) => setLocked(event.target.checked)} /> 密码房</label>
                {locked && <>
                  <label htmlFor="room-pin" className={styles.fieldLabel}>4 位数字密码</label>
                  <input id="room-pin" className={styles.textInput} type="password" inputMode="numeric" pattern="[0-9]{4}" value={pin}
                    onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 4))} required />
                </>}
                {formError ? (
                  <p className={styles.formError} role="alert">
                    {formError}
                  </p>
                ) : null}
                {played && !author && <p className={styles.formFine}>你已经玩过这道汤，可以开房担任房主裁判。</p>}
                {author && <p className={styles.formFine}>你是投稿人，可以作为房主裁判主持。</p>}
                <button type="submit" className={styles.primaryButton} disabled={busy || !account}>
                  {busy ? '正在创建…' : '创建房间并进入'}
                </button>
              </form>
            </section>
          </div>
        )}
      </main>
      <footer className={styles.footer}>
        <span>海龟汤 · 推理档案室</span>
        <span>创建后可在房间顶部看到房间码</span>
      </footer>
    </div>
  )
}
