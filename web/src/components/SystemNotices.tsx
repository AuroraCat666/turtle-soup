import { useEffect, useState } from 'react'
import { apiGet, apiPut, errorMessage } from '../api'
import { formatDateTime } from '../format'
import { usePlayer } from '../playerSession'
import type { NoticePageData, SystemNotice } from '../types'
import { SiteHeader } from './SiteHeader'
import styles from './SocialPanel.module.css'

export function NoticeLink({ compact = false }: { compact?: boolean }) {
  const account = usePlayer().session?.account
  const [unread, setUnread] = useState(0)
  useEffect(() => {
    if (!account) return
    let mounted = true
    const load = () => void apiGet<NoticePageData>('/api/player/notices').then(
      (data) => { if (mounted) setUnread(data.unread) }, () => {},
    )
    load()
    const timer = window.setInterval(load, 15000)
    return () => { mounted = false; window.clearInterval(timer) }
  }, [account?.id])
  if (!account) return null
  return <a href="/inbox" aria-current={location.pathname === '/inbox' ? 'page' : undefined}>系统消息{!compact && <small>Inbox</small>}{unread > 0 && <span className={compact ? 'ef-tag' : 'count'} aria-label={unread + ' 条未读'}>{unread}</span>}</a>
}

export function SystemNoticePage() {
  const [items, setItems] = useState<SystemNotice[]>([])
  const [more, setMore] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  async function load(before?: number) {
    setLoading(true)
    setError('')
    try {
      const data = await apiGet<NoticePageData>('/api/player/notices' + (before ? '?before=' + before : ''))
      setItems((existing) => before ? [...existing, ...data.notices] : data.notices)
      setMore(data.hasMore)
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setLoading(false) }
  }
  useEffect(() => {
    document.title = '系统消息 · 海龟汤'
    void load()
  }, [])
  async function markRead() {
    if (!items[0]) return
    try {
      await apiPut('/api/player/notices/read', { through: items[0].id })
      setItems((existing) => existing.map((notice) => ({ ...notice, readAt: notice.readAt ?? Date.now() })))
    } catch (failure) { setError(errorMessage(failure)) }
  }
  return <><SiteHeader /><main className={styles.layout}>
    <header className="ef-head"><h1>系统消息<small>Inbox</small></h1></header>
    {error && <p className={styles.error} role="alert">{error}</p>}
    <section className={styles.card}>
      <button className={styles.button} disabled={loading} onClick={() => void load()}>刷新</button>
      {items.some((notice) => !notice.readAt) && <button className={styles.button} onClick={() => void markRead()}>全部标为已读</button>}
      {!items.length && <p role="status">{loading ? '正在载入…' : '暂无系统消息。'}</p>}
      <ul className={styles.list}>{items.map((notice) => <li className={styles.row} key={notice.id}>
        <div><strong>{notice.title}</strong>{!notice.readAt && <small> · 未读</small>}<p>{notice.body}</p></div>
        <small>{formatDateTime(new Date(notice.createdAt).toISOString())}</small>
      </li>)}</ul>
      {more && <button className={styles.button} disabled={loading} onClick={() => void load(items.at(-1)?.id)}>加载更早消息</button>}
    </section>
  </main></>
}
