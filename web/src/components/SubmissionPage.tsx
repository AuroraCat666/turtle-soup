import { useEffect, useState, type FormEvent } from 'react'
import { apiGet, apiPost, errorMessage } from '../api'
import { formatDateTime } from '../format'
import type { PuzzleSubmission } from '../types'
import { PhotoField } from './PhotoField'
import { SiteHeader } from './SiteHeader'
import styles from './SocialPanel.module.css'

export const reviewLabels = { pending: '待审核', approved: '已通过', rejected: '未通过' }

export function SubmissionPage() {
  const [submissions, setSubmissions] = useState<PuzzleSubmission[]>([])
  const [cover, setCover] = useState<string | null>()
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)

  async function load() {
    const data = await apiGet<{ submissions: PuzzleSubmission[] }>('/api/player/submissions')
    setSubmissions(data.submissions)
  }
  useEffect(() => {
    document.title = '投稿 · 海龟汤'
    void load().catch((failure) => setError(errorMessage(failure)))
  }, [])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    const form = event.currentTarget
    const fields = new FormData(form)
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await apiPost('/api/player/submissions', {
        title: fields.get('title'), surface: fields.get('surface'), bottom: fields.get('bottom'),
        keyPoints: String(fields.get('points') ?? '').split('\n').map((line) => line.trim()).filter(Boolean), cover,
      })
      form.reset()
      setCover(undefined)
      setNotice('已提交，审核结果会发到系统消息。')
      await load()
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  return <><SiteHeader /><main className={styles.layout}>
    <header className="ef-head"><h1>汤面投稿<small>Submissions</small></h1></header>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {notice && <p role="status">{notice}</p>}
    <div className={styles.columns}>
      <section className={styles.card}>
        <h2 className="ef-bar-title">我的投稿</h2>
        {!submissions.length && <p className={styles.muted}>暂无投稿记录。</p>}
        <ul className={styles.list}>{submissions.map((submission) => <li className={styles.row} key={submission.id}>
          <div><strong>{submission.title}</strong><br /><small>{formatDateTime(new Date(submission.createdAt).toISOString())}</small>
            {submission.reviewNote && <p>{submission.reviewNote}</p>}
            {submission.puzzleId && <a href={'/puzzle/' + submission.puzzleId}>查看汤面</a>}
          </div><small>{reviewLabels[submission.status]}</small>
        </li>)}</ul>
      </section>
      <section className={styles.card}>
        <h2 className="ef-bar-title">提交新汤面</h2>
        <form className={styles.form} onSubmit={submit}>
          <label>标题<input name="title" className={styles.input} maxLength={80} required /></label>
          <label>汤面<textarea name="surface" className={styles.input} rows={4} maxLength={600} required /></label>
          <label>汤底<textarea name="bottom" className={styles.input} rows={7} maxLength={4000} required /></label>
          <label>关键点（可选，每行一条）<textarea name="points" className={styles.input} rows={4} /></label>
          <PhotoField label="题目封面（可选）" value={cover} side={1280} onChange={setCover} onError={(failure) => setError(errorMessage(failure))} />
          <button className={styles.primary} disabled={busy}>{busy ? '提交中…' : '提交审核'}</button>
        </form>
      </section>
    </div>
  </main></>
}
