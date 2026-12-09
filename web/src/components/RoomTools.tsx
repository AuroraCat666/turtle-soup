import { useState, type FormEvent } from 'react'
import { apiGet, apiPost, apiPut, errorMessage } from '../api'
import type { Friend, GameState, StorySubmission } from '../types'
import styles from './PlayerApp.module.css'

function StoryReview({ story, submit }: { story: StorySubmission; submit: (id: number, score: number, end: boolean) => void }) {
  const [score, setScore] = useState('')
  const [end, setEnd] = useState(false)
  return <form className={styles.toolForm} onSubmit={(event) => {
    event.preventDefault()
    if (score !== '' && (!end || window.confirm('判定通过后会结束游戏并公开汤底。继续？'))) submit(story.id, Number(score), end)
  }}>
    <label>完成度（0–100）<input className={styles.textInput} type="number" min="0" max="100" required value={score} onChange={(event) => setScore(event.target.value)} /></label>
    <label><input type="checkbox" checked={end} onChange={(event) => setEnd(event.target.checked)} /> 通过并结束本局</label>
    <button className={styles.button}>提交判定</button>
  </form>
}

export function RoomTools({ state, account, active, refresh }: {
  state: GameState; account: boolean; active: boolean; refresh: () => void
}) {
  const [draft, setDraft] = useState('')
  const [friends, setFriends] = useState<Friend[] | null>(null)
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const base = '/api/rooms/' + state.room.code
  const host = state.viewer.isHost
  const playing = state.phase === 'playing'
  const judge = state.room.judgeMode === 'manual' && host

  async function action(task: () => Promise<unknown>, success?: string) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await task()
      if (success) setNotice(success)
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  function submit(event: FormEvent) {
    event.preventDefault()
    const story = draft.trim()
    if (!story) return
    void action(async () => {
      await apiPost(base + '/stories', { story })
      setDraft('')
      refresh()
    })
  }

  return <div className={styles.tools}>
    <details open>
      <summary>关键点 <span>{state.keyPoints.filter(Boolean).length}/{state.keyPoints.length}</span></summary>
      {state.keyPoints.length ? <ol className={styles.points}>{state.keyPoints.map((point, index) => <li key={index}>
        <span>{point ?? (judge ? state.hostKeyPoints?.[index] : null) ?? '未公布'}</span>
        {judge && !point && state.hostKeyPoints?.[index] && <small className={styles.privatePoint}>仅裁判可见</small>}
        {!point && playing && host && <button type="button" className={styles.button} disabled={busy} onClick={() => void action(async () => {
          await apiPost(base + '/key-points/' + index)
          refresh()
        })}>公布</button>}
      </li>)}</ol> : <p className={styles.clueEmpty}>本题没有预设关键点。</p>}
      {playing && host && !judge && state.hostKeyPoints?.some((_, index) => !state.keyPoints[index]) && <details>
        <summary>查看待公布内容（仅房主）</summary>
        <ol className={styles.points}>{state.hostKeyPoints.map((point, index) => <li key={index}>{state.keyPoints[index] ? '已公布' : point}</li>)}</ol>
      </details>}
    </details>
    {(playing && active || state.submissions.length > 0) && <details>
      <summary>{judge ? '评审故事' : '故事推理'}{state.submissions.length > 0 && <span>{state.submissions.length}</span>}</summary>
      {playing && active && !judge && !state.viewer.muted && <form className={styles.toolForm} onSubmit={submit}>
        <textarea className={styles.textInput} aria-label="完整故事" placeholder="写下你还原的完整故事" rows={4} value={draft} maxLength={1200} onChange={(event) => setDraft(event.target.value)} required />
        <button className={styles.button} disabled={busy || !draft.trim()}>提交故事</button>
      </form>}
      {state.submissions.map((story) => <article className={styles.storyReview} key={story.id}>
        {judge && <strong>{story.playerName}</strong>}
        <p>{story.story}</p>
        <p className={styles.clueEmpty}>{story.status === 'reviewed' ? `完成度 ${story.completion}% · ${story.accepted ? '通过' : '继续推理'}`
          : story.status === 'pending' ? '等待裁判判定' : story.feedback || '已取消'}</p>
        {judge && playing && story.status === 'pending' && <StoryReview story={story} submit={(id, completion, accepted) => void action(async () => {
          await apiPut(base + '/stories/' + id, { completion, accepted })
          refresh()
        })} />}
      </article>)}
    </details>}
    {playing && account && <details onToggle={(event) => {
      if (event.currentTarget.open && !friends) void action(async () => {
        const result = await apiGet<{ friends: Friend[] }>('/api/social/friends')
        setFriends(result.friends.filter((friend) => friend.accepted))
      })
    }}>
      <summary>邀请好友</summary>
      {friends && (friends.length ? <form className={styles.toolForm} onSubmit={(event) => {
        event.preventDefault()
        void action(() => apiPost('/api/social/invites', { code: state.room.code, recipientId: selected }), '邀请已发送')
      }}>
        <select aria-label="选择好友" className={styles.textInput} value={selected} onChange={(event) => setSelected(event.target.value)} required>
          <option value="">选择好友</option>
          {friends.map((friend) => <option key={friend.id} value={friend.id}>{friend.name} · @{friend.username}</option>)}
        </select>
        <button className={styles.button} disabled={busy || !selected}>发送邀请</button>
      </form> : <p><a href="/friends">添加好友 ↗</a></p>)}
    </details>}
    {notice && <p className={styles.clueEmpty} role="status">{notice}</p>}
    {error && <p className={styles.errorText} role="alert">{error}</p>}
  </div>
}
