import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { ApiError, apiDelete, apiGet, apiPost, apiPut, errorMessage } from '../api'
import { coverUrl } from '../media'
import { PhotoField } from './PhotoField'
import { formatDateTime, truncate } from '../format'
import type { AiLogEntry, Puzzle } from '../types'
import styles from './AdminPage.module.css'

interface AdminRoom {
  code: string
  name: string
  hostName: string
  status: 'playing' | 'ended'
  roundNo: number
  createdAt: string
  endedAt: string | null
  onlineCount: number
  puzzleTitle: string
  questionCount: number
}

interface Overview {
  puzzles: Puzzle[]
  rooms: AdminRoom[]
  stats: {
    puzzleCount: number
    playingRooms: number
    onlinePlayers: number
  }
  aiConfigured: boolean
}

interface AdminUser { id: string; name: string; username: string; role: string; bannedAt: number | null }

interface PuzzleDraft {
  title: string
  surface: string
  bottom: string
  keyPointsText: string
  hasCover?: boolean
  cover?: string | null
}

const EMPTY_DRAFT: PuzzleDraft = {
  title: '',
  surface: '',
  bottom: '',
  keyPointsText: '',
}

export function AdminPage() {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null)
  const [password, setPassword] = useState('')
  const [username, setUsername] = useState('')
  const [users, setUsers] = useState<AdminUser[]>([])
  const [userSearch, setUserSearch] = useState('')
  const [loginError, setLoginError] = useState('')
  const [overview, setOverview] = useState<Overview | null>(null)
  const [logs, setLogs] = useState<AiLogEntry[]>([])
  const [tab, setTab] = useState<'rooms' | 'puzzles' | 'logs' | 'users'>('rooms')
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState('')
  const [formOpen, setFormOpen] = useState(false)
  const [editingId, setEditingId] = useState<number | null>(null)
  const [draft, setDraft] = useState<PuzzleDraft>(EMPTY_DRAFT)
  const [expandedLog, setExpandedLog] = useState<number | null>(null)

  useEffect(() => {
    document.title = '管理端 · 海龟汤'
    void (async () => {
      try {
        const session = await apiGet<{ authenticated: boolean }>('/api/admin/session')
        setAuthenticated(session.authenticated)
      } catch {
        setAuthenticated(false)
      }
    })()
  }, [])

  const loadOverview = useCallback(async () => {
    try {
      const data = await apiGet<Overview>('/api/admin/overview')
      setOverview(data)
      setAuthenticated(true)
      setLoginError('')
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAuthenticated(false)
      } else {
        setNotice(errorMessage(error))
      }
    }
  }, [])

  const loadLogs = useCallback(async () => {
    try {
      const data = await apiGet<{ entries: AiLogEntry[] }>('/api/admin/logs?limit=200')
      setLogs(data.entries)
    } catch (error) {
      if (error instanceof ApiError && error.status === 401) {
        setAuthenticated(false)
      } else {
        setNotice(errorMessage(error))
      }
    }
  }, [])

  useEffect(() => {
    if (authenticated) {
      void loadOverview()
      void loadLogs()
    }
  }, [authenticated, loadOverview, loadLogs])

  async function handleLogin(event: FormEvent) {
    event.preventDefault()
    if (!password) {
      setLoginError('请输入管理口令')
      return
    }
    setBusy(true)
    setLoginError('')
    try {
      if (username.trim()) {
        const result = await apiPost<{ account: { role: string } }>('/api/player/login', { username: username.trim(), password })
        if (result.account.role !== 'admin') {
          await apiPost('/api/player/logout')
          throw new Error('该账号没有管理权限')
        }
        location.reload()
        return
      }
      await apiPost('/api/admin/login', { password })
      setPassword('')
      setAuthenticated(true)
    } catch (error) {
      setLoginError(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function handleLogout() {
    setBusy(true)
    try {
      await apiPost('/api/admin/logout')
      const session = await apiGet<{ authenticated: boolean }>('/api/admin/session')
      if (session.authenticated) await apiPost('/api/player/logout')
    } catch {
      // 本地管理状态仍需清除
    } finally {
      setAuthenticated(false)
      setOverview(null)
      setLogs([])
      setBusy(false)
    }
  }

  function openCreateForm() {
    setEditingId(null)
    setDraft(EMPTY_DRAFT)
    setFormOpen(true)
    setNotice('')
    setTab('puzzles')
  }

  function openEditForm(puzzle: Puzzle) {
    setEditingId(puzzle.id)
    setDraft({
      title: puzzle.title,
      surface: puzzle.surface,
      bottom: puzzle.bottom,
      keyPointsText: puzzle.keyPoints.join('\n'),
      hasCover: puzzle.hasCover,
    })
    setFormOpen(true)
    setNotice('')
    setTab('puzzles')
  }

  async function savePuzzle(event: FormEvent) {
    event.preventDefault()
    setBusy(true)
    setNotice('')
    const payload = {
      title: draft.title.trim(),
      surface: draft.surface.trim(),
      bottom: draft.bottom.trim(),
      cover: draft.cover,
      keyPoints: draft.keyPointsText
        .split('\n')
        .map((line) => line.trim())
        .filter(Boolean),
    }
    try {
      if (editingId === null) {
        await apiPost('/api/admin/puzzles', payload)
        setNotice('汤面已添加')
      } else {
        await apiPut(`/api/admin/puzzles/${editingId}`, payload)
        setNotice('汤面已保存')
      }
      setFormOpen(false)
      setDraft(EMPTY_DRAFT)
      setEditingId(null)
      await loadOverview()
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function removePuzzle(puzzle: Puzzle) {
    if (!window.confirm(`确认删除「${puzzle.title}」？此操作不可撤销。`)) return
    setBusy(true)
    setNotice('')
    try {
      await apiDelete(`/api/admin/puzzles/${puzzle.id}`)
      setNotice('汤面已删除')
      await loadOverview()
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function endRoom(room: AdminRoom) {
    if (!window.confirm(`确认结束房间「${room.name}」？结束后玩家将看到汤底。`)) return
    setBusy(true)
    setNotice('')
    try {
      await apiPost(`/api/admin/rooms/${room.code}/end`)
      setNotice(`房间 ${room.code} 已结束`)
      await loadOverview()
    } catch (error) {
      setNotice(errorMessage(error))
    } finally {
      setBusy(false)
    }
  }

  async function switchTab(next: 'rooms' | 'puzzles' | 'logs' | 'users') {
    setTab(next)
    setNotice('')
    if (next === 'logs') await loadLogs()
    if (next === 'users') await loadUsers()
  }

  async function loadUsers() {
    try {
      const data = await apiGet<{ users: AdminUser[] }>('/api/admin/users?q=' + encodeURIComponent(userSearch.trim()))
      setUsers(data.users)
    } catch (failure) { setNotice(errorMessage(failure)) }
  }

  async function banUser(user: AdminUser) {
    if (!user.bannedAt && !window.confirm('封禁 @' + user.username + ' 并撤销其登录会话？')) return
    setBusy(true)
    setNotice('')
    try {
      await apiPut('/api/admin/users/' + user.id, { banned: !user.bannedAt })
      await loadUsers()
      setNotice(user.bannedAt ? '账号已解除封禁' : '账号已封禁')
    } catch (failure) { setNotice(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  if (authenticated === null) {
    return (
      <div className={styles.centered}>
        <p className={styles.mutedText}>正在检查登录状态…</p>
      </div>
    )
  }

  if (!authenticated) {
    return (
      <div className={styles.loginPage}>
        <header className={styles.loginHeader}>
          <a href="/" className={styles.brandLine}>
            <span className={styles.brandMark}>汤</span>
            <span>海龟汤</span>
          </a>
          <a href="/" className={styles.textLink}>
            返回大厅
          </a>
        </header>
        <main className={styles.loginMain}>
          <section className={styles.loginPanel} aria-labelledby="admin-login-title">
            <div className={styles.kicker}>房间管理</div>
            <h1 id="admin-login-title" className={styles.loginTitle}>
              管理端登录
            </h1>
            <p className={styles.loginDescription}>
              维护汤面库、结束房间，并查看裁判调用记录。
            </p>
            <form className={styles.loginForm} onSubmit={handleLogin}>
              <label className={styles.fieldLabel} htmlFor="admin-username">管理员用户名</label>
              <input id="admin-username" className={styles.textInput} value={username} onChange={(event) => setUsername(event.target.value)}
                autoComplete="username" placeholder="旧管理口令登录可留空" />
              <label className={styles.fieldLabel} htmlFor="admin-password">
                密码
              </label>
              <input
                id="admin-password"
                type="password"
                className={styles.textInput}
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                autoComplete="current-password"
                autoFocus
              />
              {loginError ? (
                <p className={styles.fieldError} role="alert">
                  {loginError}
                </p>
              ) : null}
              <button type="submit" className={styles.primaryButton} disabled={busy}>
                {busy ? '正在登录…' : '登录'}
              </button>
            </form>
          </section>
        </main>
      </div>
    )
  }

  return (
    <div className={styles.page}>
      <header className={styles.header}>
        <div className={styles.headerInner}>
          <a href="/" className={styles.brandLine}>
            <span className={styles.brandMark}>汤</span>
            <span>海龟汤</span>
            <span className={styles.headerDivider}>/</span>
            <span className={styles.headerSection}>管理端</span>
          </a>
          <div className={styles.headerActions}>
            <a href="/admin/submissions" className={styles.textLink}>投稿审核</a>
            <a href="/" className={styles.textLink}>
              返回大厅
            </a>
            <button type="button" className={styles.secondaryButton} onClick={() => void handleLogout()}>
              退出登录
            </button>
          </div>
        </div>
      </header>

      <main className={styles.main}>
        <div className={styles.pageHeading}>
          <div>
            <div className={styles.kicker}>房间管理</div>
            <h1 className={styles.pageTitle}>大厅与内容</h1>
          </div>
          <button type="button" className={styles.primaryButton} onClick={openCreateForm}>
            新增汤面
          </button>
        </div>

        {notice ? (
          <div className={styles.notice} role="status">
            {notice}
          </div>
        ) : null}

        {overview ? (
          <section className={styles.summary} aria-label="运行概况">
            <div className={styles.summaryItem}>
              <span>汤面库</span>
              <strong className={styles.numeric}>{overview.stats.puzzleCount} 条</strong>
            </div>
            <div className={styles.summaryItem}>
              <span>进行中房间</span>
              <strong className={styles.numeric}>{overview.stats.playingRooms} 桌</strong>
            </div>
            <div className={styles.summaryItem}>
              <span>在线玩家</span>
              <strong className={styles.numeric}>{overview.stats.onlinePlayers} 人</strong>
            </div>
            <div className={styles.summaryItem}>
              <span>裁判服务</span>
              <strong>{overview.aiConfigured ? '已就绪' : '未配置'}</strong>
            </div>
          </section>
        ) : (
          <div className={styles.loadingPanel}>正在载入管理数据…</div>
        )}

        <div className={styles.tabs} role="tablist" aria-label="管理内容">
          <button type="button" role="tab" aria-selected={tab === 'users'} className={`${styles.tab} ${tab === 'users' ? styles.tabActive : ''}`}
            onClick={() => void switchTab('users')}>用户</button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'rooms'}
            className={`${styles.tab} ${tab === 'rooms' ? styles.tabActive : ''}`}
            onClick={() => void switchTab('rooms')}
          >
            房间
            {overview ? <span className={styles.tabCount}>{overview.rooms.length}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'puzzles'}
            className={`${styles.tab} ${tab === 'puzzles' ? styles.tabActive : ''}`}
            onClick={() => void switchTab('puzzles')}
          >
            汤库
            {overview ? <span className={styles.tabCount}>{overview.puzzles.length}</span> : null}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'logs'}
            className={`${styles.tab} ${tab === 'logs' ? styles.tabActive : ''}`}
            onClick={() => void switchTab('logs')}
          >
            调用日志
            {logs.length ? <span className={styles.tabCount}>{logs.length}</span> : null}
          </button>
        </div>

        {formOpen ? (
          <section className={styles.editor} aria-labelledby="editor-title">
            <div className={styles.sectionHeading}>
              <h2 id="editor-title">{editingId === null ? '新增汤面' : '编辑汤面'}</h2>
              <button
                type="button"
                className={styles.textButton}
                onClick={() => {
                  setFormOpen(false)
                  setEditingId(null)
                }}
              >
                取消
              </button>
            </div>
            <form className={styles.editorForm} onSubmit={savePuzzle}>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>标题</span>
                <input
                  className={styles.textInput}
                  value={draft.title}
                  onChange={(event) => setDraft({ ...draft, title: event.target.value })}
                  placeholder="例如：停在八楼的电梯"
                  required
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>汤面</span>
                <textarea
                  className={styles.textarea}
                  value={draft.surface}
                  onChange={(event) => setDraft({ ...draft, surface: event.target.value })}
                  rows={3}
                  required
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>汤底</span>
                <textarea
                  className={styles.textarea}
                  value={draft.bottom}
                  onChange={(event) => setDraft({ ...draft, bottom: event.target.value })}
                  rows={4}
                  required
                />
              </label>
              <label className={styles.field}>
                <span className={styles.fieldLabel}>关键点（每行一条）</span>
                <textarea
                  className={styles.textarea}
                  value={draft.keyPointsText}
                  onChange={(event) => setDraft({ ...draft, keyPointsText: event.target.value })}
                  rows={4}
                />
              </label>
              <PhotoField label="题目封面（可选）" value={draft.cover} existingUrl={draft.hasCover && editingId !== null ? coverUrl(editingId) : undefined}
                side={1280} onChange={(cover) => setDraft((current) => ({ ...current, cover }))} onError={(failure) => setNotice(errorMessage(failure))} />
              <div className={styles.formActions}>
                <button type="submit" className={styles.primaryButton} disabled={busy}>
                  {busy ? '正在保存…' : '保存汤面'}
                </button>
                <span className={styles.mutedText}>关键点用于裁判识别“关键”结论。</span>
              </div>
            </form>
          </section>
        ) : null}

        {tab === 'users' ? (
          <section className={styles.listSection} aria-label="用户管理">
            <div className={styles.sectionHeading}><h2>用户管理</h2></div>
            <form className={styles.formActions} onSubmit={(event) => { event.preventDefault(); void loadUsers() }}>
              <input aria-label="搜索账号" className={styles.textInput} value={userSearch} onChange={(event) => setUserSearch(event.target.value)} placeholder="用户名或昵称" />
              <button className={styles.secondaryButton}>搜索</button>
            </form>
            <div className={styles.adminUsers}>{users.map((user) => <div className={styles.adminUser} key={user.id}>
              <span><strong>{user.name}</strong> @{user.username}</span>
              <span>{user.role === 'admin' ? '管理员' : user.bannedAt ? '已封禁' : '正常'}</span>
              {user.role !== 'admin' && <button className={user.bannedAt ? styles.secondaryButton : styles.dangerButton} disabled={busy}
                onClick={() => void banUser(user)}>{user.bannedAt ? '解封' : '封号'}</button>}
            </div>)}</div>
            {!users.length && <p className={styles.mutedText}>没有匹配的用户。</p>}
          </section>
        ) : tab === 'rooms' ? (
          <section className={styles.listSection} aria-labelledby="rooms-title">
            <div className={styles.sectionHeading}>
              <h2 id="rooms-title">房间记录</h2>
              <span>按创建时间倒序，最多显示最近 100 个房间</span>
            </div>
            {overview && overview.rooms.length ? (
              <div className={styles.adminRoomList}>
                <div className={styles.roomHeader} aria-hidden="true">
                  <span>房间</span>
                  <span>汤面</span>
                  <span>状态</span>
                  <span>在线</span>
                  <span>提问</span>
                  <span>操作</span>
                </div>
                {overview.rooms.map((room) => (
                  <div className={styles.adminRoomRow} key={room.code}>
                    <div className={styles.roomIdentity}>
                      <strong>{room.name}</strong>
                      <span>
                        {room.code} · 房主 {room.hostName || '未知'}
                      </span>
                    </div>
                    <div className={styles.roomPuzzle}>{room.puzzleTitle}</div>
                    <div className={styles.roomStatus}>
                      {room.status === 'playing' ? '进行中' : '已结束'}
                    </div>
                    <div className={styles.roomNumber}>{room.onlineCount}</div>
                    <div className={styles.roomNumber}>{room.questionCount}</div>
                    <div className={styles.roomActions}>
                      <a href={`/room/${room.code}`} className={styles.textButton}>
                        查看
                      </a>
                      {room.status === 'playing' ? (
                        <button
                          type="button"
                          className={styles.dangerButton}
                          onClick={() => void endRoom(room)}
                          disabled={busy}
                        >
                          结束
                        </button>
                      ) : null}
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={styles.emptyState}>
                <strong>还没有房间</strong>
                <span>玩家从大厅选择汤面后，房间会出现在这里。</span>
              </div>
            )}
          </section>
        ) : tab === 'puzzles' ? (
          <section className={styles.listSection} aria-labelledby="library-title">
            <div className={styles.sectionHeading}>
              <h2 id="library-title">汤库</h2>
              <span>被房间引用的汤面不能删除</span>
            </div>
            {overview && overview.puzzles.length ? (
              <div className={styles.puzzleList}>
                <div className={styles.puzzleHeader} aria-hidden="true">
                  <span>标题</span>
                  <span>汤面</span>
                  <span>状态</span>
                  <span>操作</span>
                </div>
                {overview.puzzles.map((puzzle) => (
                  <div className={styles.puzzleRow} key={puzzle.id}>
                    <div className={styles.puzzleTitle}>{puzzle.title}</div>
                    <div className={styles.puzzleSurface}>{truncate(puzzle.surface, 78)}</div>
                    <div className={styles.usedState}>{puzzle.used ? '已用过' : '未使用'}</div>
                    <div className={styles.rowActions}>
                      <button
                        type="button"
                        className={styles.textButton}
                        onClick={() => openEditForm(puzzle)}
                      >
                        编辑
                      </button>
                      <button
                        type="button"
                        className={styles.dangerButton}
                        onClick={() => void removePuzzle(puzzle)}
                        disabled={busy}
                      >
                        删除
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            ) : (
              <div className={styles.emptyState}>
                <strong>汤库为空</strong>
                <span>新增一条汤面后，玩家就能在大厅选择它。</span>
              </div>
            )}
          </section>
        ) : (
          <section className={styles.listSection} aria-labelledby="logs-title">
            <div className={styles.sectionHeading}>
              <h2 id="logs-title">裁判调用日志</h2>
              <button type="button" className={styles.textButton} onClick={() => void loadLogs()}>
                刷新
              </button>
            </div>
            {logs.length ? (
              <div className={styles.logList}>
                <div className={styles.logHeader} aria-hidden="true">
                  <span>时间</span>
                  <span>房间 / 问题</span>
                  <span>结论</span>
                  <span>耗时</span>
                  <span>详情</span>
                </div>
                {logs.map((entry, index) => (
                  <div className={styles.logItem} key={`${entry.time || 'unknown'}-${index}`}>
                    <div className={styles.logRow}>
                      <span className={styles.logTime}>{formatDateTime(entry.time)}</span>
                      <span className={styles.logQuestion}>
                        <em>{entry.room || '—'}</em>
                        {entry.question || '—'}
                      </span>
                      <span className={styles.logAnswer}>
                        {entry.answer || '—'}
                        {entry.fallback ? <em>兜底</em> : null}
                        {entry.retried ? <em>重试</em> : null}
                      </span>
                      <span className={styles.logDuration}>
                        {typeof entry.durationMs === 'number' ? `${entry.durationMs} ms` : '—'}
                      </span>
                      <button
                        type="button"
                        className={styles.textButton}
                        onClick={() => setExpandedLog(expandedLog === index ? null : index)}
                      >
                        {expandedLog === index ? '收起' : '详情'}
                      </button>
                    </div>
                    {expandedLog === index ? (
                      <div className={styles.logDetail}>
                        {entry.error ? <p>错误：{entry.error}</p> : null}
                        {entry.rawOutputs?.length ? (
                          <pre>{entry.rawOutputs.join('\n---\n')}</pre>
                        ) : (
                          <p>没有原始输出。</p>
                        )}
                      </div>
                    ) : null}
                  </div>
                ))}
              </div>
            ) : (
              <div className={styles.emptyState}>
                <strong>还没有调用记录</strong>
                <span>玩家开始提问后，这里会记录每次裁判调用的耗时与结果。</span>
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  )
}
