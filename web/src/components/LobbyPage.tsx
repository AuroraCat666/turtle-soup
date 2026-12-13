import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet, apiPut, errorMessage } from '../api'
import { readingRoom, storyArtwork, storyGenre } from '../storyArtwork'
import { accountLink, usePlayer } from '../playerSession'
import type { LobbyData, LobbyPuzzle, PlayerLibrary } from '../types'
import { NoticeLink } from './SystemNotices'
import { wireTheme } from '../endfield/fx.js'
import '../endfield/endfield.css'
import './LobbyHome.css'

const recordNumber = (id: number) => String(id).padStart(3, '0')

function setupTheme(header: HTMLElement | null) {
  if (!header || header.dataset.wired) return
  wireTheme(header)
  header.dataset.wired = 'true'
}

const PAGE_SIZE = 12
type Filter = 'all' | '红汤' | '清汤' | 'saved'

export function LobbyPage() {
  const account = usePlayer().session?.account
  const [data, setData] = useState<LobbyData | null>(null)
  const [error, setError] = useState('')
  const [favoriteError, setFavoriteError] = useState('')
  const [loading, setLoading] = useState(true)
  const [query, setQuery] = useState('')
  const [page, setPage] = useState(1)
  const [saved, setSaved] = useState<number[]>([])
  const [saving, setSaving] = useState<number | null>(null)
  const [filter, setFilter] = useState<Filter>('all')

  const filtered = useMemo(() => {
    const keyword = query.trim().toLowerCase()
    return (data?.puzzles || []).filter((puzzle) => {
      if (filter === 'saved' && !saved.includes(puzzle.id)) return false
      if ((filter === '红汤' || filter === '清汤') && storyGenre(puzzle.title) !== filter) return false
      return !keyword || (puzzle.title + ' ' + puzzle.surface).toLowerCase().includes(keyword)
    })
  }, [data, query, saved, filter])
  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE))
  const currentPage = Math.min(page, totalPages)
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE)
  const activeRooms = data?.rooms.slice().sort((a, b) => b.onlineCount - a.onlineCount).slice(0, 3) || []
  const eligible = filtered.filter((puzzle) => !data?.playedIds.includes(puzzle.id) ||
    Boolean(account && puzzle.uploader?.id === account.id))

  const load = useCallback(async (initial = false) => {
    if (initial) { setLoading(true); setError('') }
    try {
      setData(await apiGet<LobbyData>('/api/lobby'))
      setError('')
    } catch (failure) {
      if (initial) setError(errorMessage(failure))
    } finally {
      if (initial) setLoading(false)
    }
  }, [])
  useEffect(() => {
    document.title = '海龟汤 · 推理大厅'
    void load(true)
    const timer = window.setInterval(() => { if (!document.hidden) void load() }, 15_000)
    return () => window.clearInterval(timer)
  }, [load, account?.id])
  useEffect(() => {
    if (!account) return
    let active = true
    apiGet<PlayerLibrary>('/api/player/library').then(
      (result) => { if (active) setSaved(result.favoriteIds) },
      (failure) => { if (active) setFavoriteError(errorMessage(failure)) },
    )
    return () => { active = false }
  }, [account])

  function changeFilter(next: Filter) {
    setFilter(next)
    setPage(1)
  }
  function pageTo(next: number) {
    setPage(next)
    document.getElementById('story-title')?.scrollIntoView({ block: 'start' })
  }
  async function toggleFavorite(puzzle: LobbyPuzzle) {
    if (saving !== null) return
    const shouldSave = !saved.includes(puzzle.id)
    setSaving(puzzle.id)
    setFavoriteError('')
    try {
      await apiPut('/api/player/favorites/' + puzzle.id, { saved: shouldSave })
      setSaved((ids) => shouldSave ? [...ids, puzzle.id] : ids.filter((id) => id !== puzzle.id))
    } catch (failure) {
      setFavoriteError(errorMessage(failure))
    } finally {
      setSaving(null)
    }
  }

  const latest = data?.puzzles.slice(0, 8) || []
  return (
    <div className="ef ef-contours lobby">
      <div className="ef-tri ef-in-sweep" aria-hidden="true"><i /><i /><i /></div>
      <header className="ef-cmdbar" ref={setupTheme}>
        <a className="brand" href="/" aria-label="海龟汤推理大厅"><span className="seal" aria-hidden="true">T</span>海龟汤</a>
        <nav aria-label="主导航">
          <a href="/" aria-current="page">推理大厅<small>Lobby</small></a>
          <a href="/friends">好友<small>Friends</small></a>
          <a href="/join">加入房间<small>Join</small></a>
          {account && <NoticeLink archive />}
        </nav>
        <div className="util">
          <button type="button" className="ef-btn small" data-theme-toggle aria-label="深色模式">切换深浅</button>
          <a href={accountLink()}>{account ? '我的档案' : '登录 / 注册'}</a>
        </div>
      </header>
      <main>
        <section className="hero" aria-labelledby="lobby-title">
          <p className="meta ef-field">
            <span>推理档案室</span>
            {data && <><span><b>{data.puzzles.length}</b> 条汤面</span><span>开桌中 <b>{data.rooms.length}</b></span></>}
          </p>
          <h1 id="lobby-title" className="ef-wordmark" aria-label="海龟汤">
            <span className="solid ef-in-drive">Turtle</span>
            <span className="hollow ef-in-drive">Soup</span>
          </h1>
          <div className="copy">
            <p className="claim"><span className="ef-marker ef-in-stroke">今晚，解开一桩谜</span></p>
            <p className="bio ef-read">挑一段离奇故事，和朋友轮流提问。把回答串起来，找出汤底。</p>
            <p className="ef-actions">
              <a href="#story-title" className="ef-btn go">浏览汤面 <span className="sub" aria-hidden="true">↓</span></a>
              <a href="/join" className="ef-btn">加入房间</a>
            </p>
          </div>
          <figure className="ef-frame">
            <div className="window"><img src={readingRoom} alt="" fetchPriority="high" /></div>
            <figcaption className="ef-plate">海龟汤 · 推理档案室</figcaption>
          </figure>
          {latest.length > 0 && <div className="ef-ticker" aria-label="最新汤面">
            <div className="track">{[false, true].map(copy =>
              <ul key={String(copy)} aria-hidden={copy || undefined}>
                {latest.map(p => <li key={p.id}><a href={'/puzzle/' + p.id} tabIndex={copy ? -1 : undefined}>
                  <b>No.{recordNumber(p.id)}</b>{p.title}
                </a></li>)}
              </ul>)}
            </div>
          </div>}
        </section>

        {activeRooms.length > 0 && <section className="index" aria-label="正在进行的房间">
          <p className="ef-eyebrow slash">Rooms</p>
          <h2 className="ef-bar-title">正在开桌</h2>
          <ul className="ef-records">{activeRooms.map(room => <li key={room.code}>
            <a className="ef-record" href={'/room/' + room.code}>
              <span className="ef-tag">{room.code}</span><span>{room.name}</span>
              <span className="name ef-read">{room.puzzle?.title}</span><span className="ef-field">{room.onlineCount} 人</span>
            </a>
          </li>)}</ul>
          <a className="ef-btn small" href="/join">全部房间</a>
        </section>}

        <section className="index" aria-labelledby="story-title">
          <p className="ef-eyebrow slash">Archive</p>
          <h2 className="ef-bar-title" id="story-title">汤面档案</h2>
          <div className="tools">
            <div className="ef-actions" aria-label="汤面筛选">
              {([['all', '全部'], ['红汤', '红汤'], ['清汤', '清汤']] as const).map(([key, label]) =>
                <button className="ef-chip" type="button" key={key} aria-pressed={filter === key} onClick={() => changeFilter(key)}>{label}</button>
              )}
              {account ? <button className="ef-chip" type="button" aria-pressed={filter === 'saved'} onClick={() => changeFilter('saved')}>收藏</button>
                : <a className="ef-chip" href={accountLink()}>收藏</a>}
            </div>
            <label className="ef-search"><input type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="搜索标题或内容" aria-label="搜索汤面" /></label>
            <div className="ef-actions">
              {account && <a className="ef-btn" href="/submit">投稿汤面</a>}
              <button type="button" className="ef-btn go" onClick={() => {
                const puzzle = eligible[Math.floor(Math.random() * eligible.length)]
                if (puzzle) location.assign('/puzzle/' + puzzle.id)
              }} disabled={!eligible.length}>随机选题</button>
            </div>
          </div>
          {favoriteError && <p role="alert">{favoriteError}</p>}
          {loading && !data ? <p role="status">正在载入汤面…</p>
            : error && !data ? <div role="alert"><p>{error}</p><button type="button" onClick={() => void load(true)} className="ef-btn">重试</button></div>
            : visible.length ? <>
              <ol className="ef-records">{visible.map(puzzle => (
                <li key={puzzle.id}>
                  <article>
                    <a className="ef-record" href={'/puzzle/' + puzzle.id} aria-label={puzzle.title}>
                      <span className="ef-tag">No.{recordNumber(puzzle.id)}</span>
                      <img src={storyArtwork(puzzle)} alt="" loading="lazy" />
                      <div className="name">
                        <h3>{puzzle.title.replace(/^【(?:红|清)汤】/, '')}</h3>
                        <p className="ef-read">{puzzle.surface}</p>
                        <div className="ef-field">
                          {storyGenre(puzzle.title)} <span>{puzzle.source === 'user' ? '用户汤面' : '系统汤面'}</span>
                          {puzzle.uploader && <span>上传 · {puzzle.uploader.name}</span>}
                          {data?.playedIds.includes(puzzle.id) && <span>已玩</span>}
                        </div>
                      </div>
                      <span className="ef-field">{puzzle.activeRooms > 0 ? puzzle.activeRooms + ' 桌进行中' : '查看汤面'}</span>
                    </a>
                    {account ? <button className="ef-chip" type="button" disabled={saving !== null}
                      aria-pressed={saved.includes(puzzle.id)} aria-label={'收藏「' + puzzle.title + '」'} onClick={() => void toggleFavorite(puzzle)}>
                      {saved.includes(puzzle.id) ? '已收藏' : '收藏'}
                    </button> : <a className="ef-chip" aria-label={'登录后收藏「' + puzzle.title + '」'} href={accountLink()}>收藏</a>}
                  </article>
                </li>
              ))}</ol>
              {totalPages > 1 && <nav className="ef-actions pager" aria-label="汤面分页">
                <button type="button" className="ef-btn" disabled={currentPage === 1} onClick={() => pageTo(currentPage - 1)}>上一页</button>
                <span className="ef-field" aria-live="polite">{currentPage} / {totalPages} 页</span>
                <button type="button" className="ef-btn" disabled={currentPage === totalPages} onClick={() => pageTo(currentPage + 1)}>下一页</button>
              </nav>}
            </> : <div>
              <p>{query.trim() ? '没有找到匹配的汤面' : filter === 'saved' ? '还没有收藏' : '这里还没有汤面'}</p>
              <button type="button" className="ef-btn" onClick={() => { setQuery(''); changeFilter('all') }}>浏览全部汤面</button>
            </div>}
        </section>
      </main>
      <footer className="ef-cmdbar"><span className="brand">海龟汤 · 推理档案室</span><div className="util"><a href="/admin">管理端</a></div></footer>
    </div>
  )
}
