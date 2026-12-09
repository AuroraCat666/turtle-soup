import { useCallback, useEffect, useMemo, useState } from 'react'
import { apiGet, apiPut, errorMessage } from '../api'
import { readingRoom, storyArtwork, storyGenre } from '../storyArtwork'
import { accountLink, usePlayer } from '../playerSession'
import type { LobbyData, LobbyPuzzle, PlayerLibrary } from '../types'
import { SiteHeader } from './SiteHeader'
import { PuzzleCredit } from './PuzzleCredit'
import styles from './LobbyPages.module.css'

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

  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.lobbyMain}>
        <section className={styles.hero} aria-labelledby="lobby-title">
          <div className={styles.heroCopy}>
            <h1 id="lobby-title" className={styles.heroTitle}>今晚，<br />解开一桩谜</h1>
            <p className={styles.heroLead}>挑一段离奇故事，和朋友轮流提问。把回答串起来，找出汤底。</p>
            <div className={styles.heroActions}>
              <a href="#story-title" className={styles.primaryButton}>浏览汤面 <span aria-hidden="true">↓</span></a>
              <a href="/join" className={styles.secondaryButton}>加入房间 <span aria-hidden="true">↗</span></a>
            </div>
          </div>
          <img src={readingRoom} className={styles.heroImage} alt="" width={1440} height={960} fetchPriority="high" />
        </section>

        {activeRooms.length > 0 && <section className={styles.liveShelf} aria-label="正在进行的房间">
          <div className={styles.liveHeading}><h2>正在开桌</h2><a href="/join">全部房间 →</a></div>
          <div className={styles.liveGrid}>{activeRooms.map((room) => (
            <a className={styles.lobbyRoomRow} key={room.code} href={'/room/' + room.code}>
              <span><strong>{room.name}</strong><small>{room.puzzle?.title || room.code} · {room.onlineCount} 人</small></span>
              <span aria-hidden="true">↗</span>
            </a>
          ))}</div>
        </section>}

        <section className={styles.storySection} aria-labelledby="story-title">
          <div className={styles.sectionHeading}>
            <div><h2 id="story-title">汤面档案</h2><p>{data ? '共 ' + data.puzzles.length + ' 条汤面' : '选择本局的故事'}</p></div>
            <div className={styles.sectionActions}>
              {account && <a className={styles.secondaryButton} href="/submit">投稿汤面</a>}
              <button type="button" className={styles.secondaryButton} onClick={() => {
                const puzzle = eligible[Math.floor(Math.random() * eligible.length)]
                if (puzzle) location.assign('/puzzle/' + puzzle.id)
              }} disabled={!eligible.length}>随机选题 <span aria-hidden="true">↗</span></button>
            </div>
          </div>
          <div className={styles.archiveTools}>
            <div className={styles.filters} aria-label="汤面筛选">
              {([['all', '全部'], ['红汤', '红汤'], ['清汤', '清汤']] as const).map(([key, label]) =>
                <button type="button" key={key} aria-pressed={filter === key} onClick={() => changeFilter(key)}>{label}</button>,
              )}
              {account ? <button type="button" aria-pressed={filter === 'saved'} onClick={() => changeFilter('saved')}>收藏</button>
                : <a href={accountLink()}>收藏</a>}
            </div>
            <input className={styles.storySearch} type="search" value={query} onChange={(event) => { setQuery(event.target.value); setPage(1) }} placeholder="搜索标题或内容" aria-label="搜索汤面" />
          </div>
          {favoriteError && <p role="alert" className={styles.formError}>{favoriteError}</p>}
          {loading && !data ? <div className={styles.loadingState} role="status">正在载入汤面…</div>
            : error && !data ? <div className={styles.errorState} role="alert"><p>{error}</p><button type="button" onClick={() => void load(true)} className={styles.secondaryButton}>重试</button></div>
            : visible.length ? <>
              <div className={styles.storyGrid}>
                {visible.map((puzzle) => {
                  const genre = storyGenre(puzzle.title)
                  return <article key={puzzle.id} className={styles.storyCard}>
                    <div className={styles.storyArt}>
                      <img className={styles.cardCover} src={storyArtwork(puzzle)} alt="" loading="lazy" />
                      {genre && <span className={styles.genre} data-genre={genre}>{genre}</span>}
                      {account ? <button type="button" className={styles.favorite} disabled={saving !== null}
                        aria-pressed={saved.includes(puzzle.id)} aria-label={'收藏「' + puzzle.title + '」'} onClick={() => void toggleFavorite(puzzle)}>
                        {saved.includes(puzzle.id) ? '★' : '☆'}
                      </button> : <a className={styles.favorite} aria-label={'登录后收藏「' + puzzle.title + '」'} href={accountLink()}>☆</a>}
                    </div>
                    <div className={styles.storyCopy}>
                      <PuzzleCredit source={puzzle.source} uploader={puzzle.uploader} played={data?.playedIds.includes(puzzle.id)} />
                      <h3><a href={'/puzzle/' + puzzle.id} aria-label={puzzle.title}>{puzzle.title.replace(/^【(?:红|清)汤】/, '')}</a></h3>
                      <p>{puzzle.surface}</p>
                      <div className={styles.storyFoot}>
                        <span>{puzzle.activeRooms > 0 ? puzzle.activeRooms + ' 桌进行中' : '查看汤面'}</span>
                        <span aria-hidden="true">↗</span>
                      </div>
                    </div>
                  </article>
                })}
              </div>
              {totalPages > 1 && <nav className={styles.pager} aria-label="汤面分页">
                <button type="button" className={styles.secondaryButton} disabled={currentPage === 1} onClick={() => pageTo(currentPage - 1)}>上一页</button>
                <span aria-live="polite">{currentPage} / {totalPages} 页</span>
                <button type="button" className={styles.secondaryButton} disabled={currentPage === totalPages} onClick={() => pageTo(currentPage + 1)}>下一页</button>
              </nav>}
            </> : <div className={styles.emptyState}>
              <strong>{query.trim() ? '没有找到匹配的汤面' : filter === 'saved' ? '还没有收藏' : '这里还没有汤面'}</strong>
              <button type="button" className={styles.secondaryButton} onClick={() => { setQuery(''); changeFilter('all') }}>浏览全部汤面</button>
            </div>}
        </section>
      </main>
      <footer className={styles.footer}><span>海龟汤 · 推理档案室</span><a href="/admin">管理端</a></footer>
    </div>
  )
}