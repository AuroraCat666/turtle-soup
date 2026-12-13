import { SiteHeader } from './SiteHeader'
import { useEffect, useState, type FormEvent } from 'react'
import { ApiError, apiGet, apiPut, errorMessage } from '../api'
import type { PuzzleSubmission } from '../types'
import { reviewLabels } from './SubmissionPage'
import styles from './SocialPanel.module.css'

type Review = PuzzleSubmission & {
  username: string; name: string; surface: string; bottom: string; keyPoints: string[]; hasCover: boolean
}
type Filter = PuzzleSubmission['status']

function ReviewForm({ id, save, busy }: { id: number; save: (id: number, status: string, note: string) => void; busy: boolean }) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget, (event.nativeEvent as SubmitEvent).submitter)
    save(id, String(data.get('status')), String(data.get('note') ?? ''))
  }
  return <form className={styles.form} onSubmit={submit}>
    <label>审核备注<textarea name="note" className={styles.input} maxLength={500} rows={2} placeholder="驳回时请说明原因" /></label>
    <div className={styles.actions}>
      <button className={styles.primary} name="status" value="approved" disabled={busy}>通过并发布</button>
      <button className={styles.button} name="status" value="rejected" disabled={busy}>驳回</button>
    </div>
  </form>
}

export function ReviewQueuePage() {
  const [status, setStatus] = useState<Filter>('pending')
  const [rows, setRows] = useState<Review[]>([])
  const [offset, setOffset] = useState(0)
  const [more, setMore] = useState(false)
  const [revision, setRevision] = useState(0)
  const [error, setError] = useState('')
  const [unauthorized, setUnauthorized] = useState(false)
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  useEffect(() => {
    let active = true
    setLoading(true)
    setError('')
    apiGet<{ submissions: Review[]; hasMore: boolean }>(`/api/admin/submissions?status=${status}&offset=${offset}`).then(
      (value) => { if (active) { setRows(value.submissions); setMore(value.hasMore) } },
      (failure) => {
        if (!active) return
        setUnauthorized(failure instanceof ApiError && failure.status === 401)
        setError(errorMessage(failure))
      },
    ).finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [status, offset, revision])

  async function save(id: number, result: string, note: string) {
    if (busy) return
    setBusy(true)
    setError('')
    try {
      await apiPut('/api/admin/submissions/' + id, { status: result, note })
      setNotice('已发送审核结果。')
      setOffset(0)
      setRevision((number) => number + 1)
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }
  return <><SiteHeader /><main className={styles.layout}>
    <p><a href="/admin">← 管理后台</a></p>
    <header className="ef-head"><h1>投稿审核<small>Review</small></h1></header>
    <nav className={styles.actions} aria-label="审核状态">
      {(Object.keys(reviewLabels) as Filter[]).map((item) => <button type="button" key={item}
        aria-pressed={item === status} className="ef-chip"
        onClick={() => { setOffset(0); setStatus(item) }}>{reviewLabels[item]}</button>)}
    </nav>
    {notice && <p role="status">{notice}</p>}
    {error && <p className={styles.error} role="alert">{error} {unauthorized && <a href="/admin">前往登录</a>}</p>}
    {loading ? <p role="status">正在载入投稿…</p> : rows.length ? rows.map((row) => (
      <article className={styles.card} key={row.id}>
        <h2 className="ef-bar-title">{row.title}</h2>
        <p className={styles.muted}>{row.name} · @{row.username}</p>
        <p>{row.surface}</p>
        <details><summary>汤底、关键点与封面</summary>
          <p>{row.bottom}</p>
          {row.keyPoints.length > 0 && <ol>{row.keyPoints.map((point) => <li key={point}>{point}</li>)}</ol>}
          {row.hasCover && <img className={styles.reviewCover} src={'/api/admin/submissions/' + row.id + '/cover'} alt="投稿封面" />}
        </details>
        {row.status === 'pending' ? <ReviewForm id={row.id} save={(id, result, note) => void save(id, result, note)} busy={busy} />
          : row.reviewNote && <p>{row.reviewNote}</p>}
      </article>
    )) : !error && <p>当前没有{reviewLabels[status]}的投稿。</p>}
    {(offset > 0 || more) && <div className={styles.actions}>
      <button className={styles.button} disabled={offset === 0 || loading} onClick={() => setOffset(offset - 25)}>上一页</button>
      <button className={styles.button} disabled={!more || loading} onClick={() => setOffset(offset + 25)}>下一页</button>
    </div>}
  </main></>
}
