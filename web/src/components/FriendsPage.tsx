import { useCallback, useEffect, useRef, useState, type FormEvent } from 'react'
import { apiGet, apiPost, apiPut, errorMessage } from '../api'
import { formatDateTime } from '../format'
import { playerImage } from '../media'
import { usePlayer } from '../playerSession'
import type { Friend, DirectMessage } from '../types'
import { SiteHeader } from './SiteHeader'
import styles from './FriendsPage.module.css'

type ChatResult = { messages: DirectMessage[]; hasMore: boolean }

function Avatar({ friend, large = false }: { friend: Friend; large?: boolean }) {
  const [failed, setFailed] = useState(false)
  return <span className={large ? styles.largeAvatar : styles.avatar} aria-hidden="true">
    {friend.hasAvatar && !failed ? <img src={playerImage(friend.id, 'avatar')} alt="" onError={() => setFailed(true)} /> : [...friend.name][0]}
  </span>
}

function ChatPanel({ friend, accountId, onBack }: { friend: Friend; accountId: string; onBack: () => void }) {
  const [items, setItems] = useState<DirectMessage[]>([])
  const [draft, setDraft] = useState('')
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [hasMore, setHasMore] = useState(false)
  const [error, setError] = useState('')
  const list = useRef<HTMLDivElement>(null)
  const stick = useRef(true)

  const merge = useCallback((newItems: DirectMessage[]) => {
    setItems((current) => {
      const found = new Set(current.map((item) => item.id))
      const extra = newItems.filter((item) => !found.has(item.id))
      return extra.length ? [...current, ...extra].sort((a, b) => a.id - b.id) : current
    })
  }, [])

  useEffect(() => {
    let active = true
    let initial = true
    const refresh = () => apiGet<ChatResult>('/api/social/chat/' + friend.id).then((result) => {
      if (!active) return
      merge(result.messages)
      if (initial) setHasMore(result.hasMore)
      initial = false
      setLoading(false)
      setError('')
    }, (failure) => {
      if (active) { setError(errorMessage(failure)); setLoading(false) }
    })
    void refresh()
    const timer = window.setInterval(refresh, 3000)
    return () => { active = false; window.clearInterval(timer) }
  }, [friend.id, merge])

  useEffect(() => {
    if (stick.current && list.current) list.current.scrollTop = list.current.scrollHeight
  }, [items])

  async function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const body = draft.trim()
    if (!body || busy) return
    setBusy(true)
    setError('')
    try {
      const message = await apiPost<DirectMessage>('/api/social/chat/' + friend.id, { body })
      stick.current = true
      merge([message])
      setDraft('')
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  async function earlier() {
    const oldest = items[0]?.id
    if (!oldest || !list.current || busy) return
    const element = list.current
    const before = element.scrollHeight - element.scrollTop
    stick.current = false
    setBusy(true)
    setError('')
    try {
      const result = await apiGet<ChatResult>('/api/social/chat/' + friend.id + '?before=' + oldest)
      merge(result.messages)
      setHasMore(result.hasMore)
      requestAnimationFrame(() => { element.scrollTop = element.scrollHeight - before })
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  return <section className={styles.chat} aria-label="当前私聊">
    <header className={styles.chatHead}>
      <button className={styles.mobileBack} onClick={onBack} aria-label="返回好友列表">←</button>
      <Avatar friend={friend} large />
      <div><h2>{friend.name}</h2><a href={'/u/' + encodeURIComponent(friend.username)}>@{friend.username} ↗</a></div>
    </header>
    <div className={styles.stream} ref={list} aria-label="私聊记录" role="log" onScroll={() => {
      if (list.current) stick.current = list.current.scrollHeight - list.current.scrollTop - list.current.clientHeight < 40
    }}>
      {hasMore && <button className={styles.older} type="button" disabled={busy} onClick={() => void earlier()}>加载更早消息</button>}
      {!items.length && <p className={styles.empty}>{loading ? '正在加载私聊…' : '还没有聊天消息。'}</p>}
      {items.map((item) => <div className={styles.message} data-own={item.senderId === accountId} key={item.id}>
        <p>{item.body}</p><time dateTime={new Date(item.createdAt).toISOString()}>{formatDateTime(new Date(item.createdAt).toISOString())}</time>
      </div>)}
    </div>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    <form className={styles.composer} onSubmit={send}>
      <input aria-label="聊天消息" placeholder={'给 ' + friend.name + ' 发消息'} value={draft} maxLength={1000} onChange={(event) => setDraft(event.target.value)} required />
      <button className={styles.primary} disabled={busy || !draft.trim()}>发送</button>
    </form>
  </section>
}

export function FriendsPage() {
  const account = usePlayer().session?.account
  const [friends, setFriends] = useState<Friend[]>([])
  const [username, setUsername] = useState('')
  const [query, setQuery] = useState('')
  const [tab, setTab] = useState<'contacts' | 'requests'>('contacts')
  const [selected, setSelected] = useState('')
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [busy, setBusy] = useState(false)
  const [loaded, setLoaded] = useState(false)

  const loadFriends = useCallback(async () => {
    const result = await apiGet<{ friends: Friend[] }>('/api/social/friends')
    setFriends(result.friends)
    setLoaded(true)
  }, [])
  useEffect(() => {
    document.title = '好友 · 海龟汤'
    if (!account) return
    const refresh = () => void loadFriends().catch((failure) => setError(errorMessage(failure)))
    refresh()
    const timer = window.setInterval(refresh, 4500)
    return () => window.clearInterval(timer)
  }, [account?.id, loadFriends])

  async function action(task: () => Promise<unknown>) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try { await task(); await loadFriends() }
    catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }
  function requestFriend(event: FormEvent) {
    event.preventDefault()
    void action(async () => {
      await apiPost('/api/social/friends', { username })
      setUsername('')
      setNotice('好友申请已发送')
    })
  }

  if (!account) return null
  const accepted = friends.filter((item) => item.accepted).sort((a, b) => b.unread - a.unread || a.name.localeCompare(b.name))
  const queryText = query.trim().toLowerCase()
  const contacts = accepted.filter((friend) => (friend.name + ' ' + friend.username).toLowerCase().includes(queryText))
  const pending = friends.filter((item) => !item.accepted)
  const incoming = pending.filter((item) => item.requestedBy !== account.id)
  const selectedFriend = accepted.find((friend) => friend.id === selected)

  function respond(friend: Friend, outcome: 'accept' | 'remove') {
    void action(async () => {
      if (friend.accepted && !window.confirm('移除此好友？')) return
      await apiPut('/api/social/friends/' + friend.id, { action: outcome })
      if (selected === friend.id) setSelected('')
    })
  }

  return <><SiteHeader /><main className={styles.page}>
    <header className="ef-head"><h1>好友<small>Friends</small></h1><p>{accepted.length} 位好友</p></header>
    <div className={styles.workspace} data-chat={Boolean(selectedFriend)}>
      <aside className={styles.roster} aria-label="好友列表">
        <div className={styles.filters}>
          <button type="button" className="ef-chip" aria-pressed={tab === 'contacts'} onClick={() => setTab('contacts')}>好友</button>
          <button type="button" className="ef-chip" aria-pressed={tab === 'requests'} onClick={() => setTab('requests')}>申请 {incoming.length > 0 && <span>{incoming.length}</span>}</button>
        </div>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {tab === 'contacts' ? <>
          <div className={styles.find}><input aria-label="查找好友" placeholder="搜索好友" value={query} onChange={(event) => setQuery(event.target.value)} /></div>
          <ul className={styles.rosterList}>{contacts.map((friend) => <li key={friend.id}>
            <button className={styles.contact} aria-current={selected === friend.id ? 'true' : undefined} onClick={() => setSelected(friend.id)}>
              <Avatar friend={friend} />
              <span className={styles.contactName}><strong>{friend.name}</strong><small>@{friend.username}</small></span>
              {friend.unread > 0 && selected !== friend.id && <span className={styles.count} aria-label={friend.unread + ' 条未读'}>{friend.unread}</span>}
            </button>
          </li>)}</ul>
          {!contacts.length && <p className={styles.empty}>{!loaded ? '正在加载好友…' : queryText ? '没有匹配的好友。' : '还没有好友。'}</p>}
          <div className={styles.rosterFoot}><button className={styles.ghost} type="button" onClick={() => setTab('requests')}>＋ 添加好友</button></div>
        </> : <>
          <form className={styles.request} onSubmit={requestFriend}>
            <label htmlFor="friend-name">添加好友</label>
            <input id="friend-name" value={username} onChange={(event) => setUsername(event.target.value)} placeholder="输入对方用户名" required />
            <button className={styles.primary} disabled={busy}>发送申请</button>
          </form>
          {notice && <p className={styles.empty} role="status">{notice}</p>}
          <ul className={styles.rosterList}>{pending.map((friend) => <li className={styles.requestRow} key={friend.id}>
            <Avatar friend={friend} />
            <span className={styles.contactName}><strong>{friend.name}</strong><small>@{friend.username}</small></span>
            {friend.requestedBy === account.id ? <span className={styles.empty}>等待接受</span>
              : <button type="button" className={styles.ghost} disabled={busy} onClick={() => respond(friend, 'accept')}>接受</button>}
            <button type="button" className={styles.ghost} disabled={busy} onClick={() => respond(friend, 'remove')}>{friend.requestedBy === account.id ? '撤回' : '拒绝'}</button>
          </li>)}</ul>
          {!pending.length && <p className={styles.empty}>暂无好友申请。</p>}
        </>}
      </aside>
      <div className={styles.conversation}>
        {selectedFriend ? <>
          <ChatPanel key={selectedFriend.id} friend={selectedFriend} accountId={account.id} onBack={() => setSelected('')} />
          <button type="button" className={styles.remove} disabled={busy} onClick={() => respond(selectedFriend, 'remove')}>移除好友</button>
        </> : <div className={styles.chatEmpty}><div className="ef-eyebrow slash">Messages</div><h2>私聊</h2><p>选择一位好友开始对话。</p></div>}
      </div>
    </div>
  </main></>
}
