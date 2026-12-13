import { useCallback, useEffect, useRef, useState, type FormEvent, type MouseEvent } from 'react'
import { ApiError, apiGet, apiPost, errorMessage } from '../api'
import { formatClock } from '../format'
import { storyArtwork } from '../storyArtwork'
import { accountLink, usePlayer } from '../playerSession'
import { RoomTools } from './RoomTools'
import { PointNotices } from './PointNotices'
import { NoticeLink } from './SystemNotices'
import { SiteHeader, ThemeToggle } from './SiteHeader'
import type { Answer, GameMessage, GameState, RoomMember } from '../types'
import styles from './PlayerApp.module.css'

const ANSWERS: Answer[] = ['是', '不是', '是又不是', '无关', '关键']

function AnswerMark({ message, manual }: { message: GameMessage; manual: boolean }) {
  if (message.status === 'pending') {
    return <span className={styles.pending}>{manual ? '等待房主回答' : '裁判正在判定…'}</span>
  }

  const answer = message.notice && message.answer === '无关' ? null : message.answer
  const tone = answer === '是' || answer === '关键' ? 'positive' : answer === '不是' ? 'negative' : 'neutral'
  return (
    <div className={styles.answerLine}>
      <span className={styles.answerValue} data-tone={tone}>{answer || '未判定'}</span>
      {message.isKey && answer !== '关键' && <span className={styles.answerValue} data-tone="positive">关键</span>}
      {message.notice && <span className={styles.answerNotice}>{message.notice}</span>}
    </div>
  )
}

export function PlayerApp({ roomCode }: { roomCode: string }) {
  const [state, setState] = useState<GameState | null>(null)
  const { session } = usePlayer()
  const identity = session?.account
  const [joining, setJoining] = useState(false)
  const [locked, setLocked] = useState(false)
  const [pin, setPin] = useState('')
  const [answering, setAnswering] = useState<number | null>(null)
  const [joinError, setJoinError] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [connection, setConnection] = useState<'connecting' | 'connected' | 'disconnected'>(
    'connecting',
  )
  const [error, setError] = useState('')
  const [input, setInput] = useState('')
  const [sending, setSending] = useState(false)
  const [ending, setEnding] = useState(false)
  const [leaving, setLeaving] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const [atBottom, setAtBottom] = useState(true)
  const [copied, setCopied] = useState(false)
  const [memberError, setMemberError] = useState('')
  const [memberBusy, setMemberBusy] = useState(false)
  const [removedByHost, setRemovedByHost] = useState(false)
  const [clueBusy, setClueBusy] = useState(false)

  const scrollRef = useRef<HTMLDivElement>(null)
  const membersDialog = useRef<HTMLDialogElement>(null)
  const clueDetails = useRef<HTMLDetailsElement>(null)
  const stickToBottom = useRef(true)
  const eventCount = useRef(0)

  const applyState = useCallback((next: GameState) => {
    setState(next)
    document.title = `${next.puzzle?.title || '推理房间'} · ${next.room.code} · 海龟汤`
  }, [])

  const loadState = useCallback(
    async (showLoading = false) => {
      if (showLoading) setLoading(true)
      const startedAt = eventCount.current
      try {
        const next = await apiGet<GameState>('/api/rooms/' + encodeURIComponent(roomCode))
        if (eventCount.current === startedAt) applyState(next)
        setLoadError('')
        setLocked(false)
      } catch (loadFailure) {
        if (loadFailure instanceof ApiError && loadFailure.status === 423) {
          setLocked(true)
          return
        }
        if (
          loadFailure instanceof ApiError &&
          loadFailure.status === 403 &&
          loadFailure.message.includes('移出')
        ) {
          setRemovedByHost(true)
        } else {
          setLoadError(errorMessage(loadFailure))
          if (loadFailure instanceof ApiError && [401, 403, 409].includes(loadFailure.status)) setState(null)
        }
      } finally {
        if (showLoading) setLoading(false)
      }
    },
    [applyState, roomCode],
  )

  const ready = Boolean(state)
  const ended = state?.phase === 'ended'
  useEffect(() => {
    if (session) void loadState(true)
  }, [loadState, session, identity?.id])


  useEffect(() => {
    if (!identity || removedByHost || !ready || ended || locked) return
    setConnection('connecting')
    const source = new EventSource('/api/rooms/' + encodeURIComponent(roomCode) + '/events')

    const onState = (event: MessageEvent) => {
      try {
        const snapshot = JSON.parse(event.data) as GameState
        eventCount.current += 1
        applyState(snapshot)
        setConnection('connected')
      } catch {
        setError('收到的房间数据格式异常，请刷新页面')
      }
    }
    const onRemoved = () => {
      setRemovedByHost(true)
      membersDialog.current?.close()
      source.close()
    }
    source.addEventListener('state', onState as EventListener)
    source.addEventListener('removed', onRemoved as EventListener)
    source.onopen = () => setConnection('connected')
    source.onerror = () => { setConnection('disconnected'); void loadState() }

    return () => {
      source.removeEventListener('state', onState as EventListener)
      source.removeEventListener('removed', onRemoved as EventListener)
      source.close()
    }
  }, [identity, applyState, roomCode, removedByHost, ready, ended, locked, loadState])

  useEffect(() => {
    if (!identity || removedByHost || state?.phase !== 'playing') return
    let stopped = false
    const heartbeat = async () => {
      try {
        await apiPost('/api/rooms/' + encodeURIComponent(roomCode) + '/presence')
      } catch (failure) {
        if (stopped) return
        if (failure instanceof ApiError && failure.status === 403) setRemovedByHost(true)
        else if (failure instanceof ApiError && failure.status === 401) setError('登录状态已失效，请刷新页面')
      }
    }
    const timer = window.setInterval(heartbeat, 12_000)
    return () => {
      stopped = true
      window.clearInterval(timer)
    }
  }, [identity, roomCode, removedByHost, state?.phase])

  const messages = state?.messages
  const clues = state?.clues
  const latestHostHint = clues?.filter((clue) => clue.author).at(-1)?.id
  useEffect(() => {
    if (latestHostHint && clueDetails.current) clueDetails.current.open = true
  }, [latestHostHint])

  useEffect(() => {
    if (!messages || !stickToBottom.current) return
    const element = scrollRef.current
    if (!element) return
    const frame = window.requestAnimationFrame(() => {
      element.scrollTop = element.scrollHeight
    })
    return () => window.cancelAnimationFrame(frame)
  }, [messages, clues])

  const manualHost = Boolean(state?.viewer.isHost && state.room.judgeMode === 'manual')
  const inputLimit = manualHost ? 20 : 100
  const inputLength = Array.from(input).length
  const surfaceLong = Boolean(state?.puzzle && Array.from(state.puzzle.surface).length > 150)
  const muted = Boolean(state?.viewer?.muted)
  const canAsk = Boolean(identity && state?.phase === 'playing' && (state.room.judgeMode === 'manual' || state.aiConfigured) && !muted && !sending)

  function handleScroll() {
    const element = scrollRef.current
    if (!element) return
    const distance = element.scrollHeight - element.scrollTop - element.clientHeight
    const nearBottom = distance < 32
    setAtBottom(nearBottom)
    stickToBottom.current = nearBottom
  }

  function scrollToLatest() {
    const element = scrollRef.current
    if (!element) return
    element.scrollTop = element.scrollHeight
    stickToBottom.current = true
    setAtBottom(true)
  }

  async function unlockRoom(event: FormEvent) {
    event.preventDefault()
    if (joining) return
    setJoining(true)
    setJoinError('')
    try {
      await apiPost('/api/rooms/' + encodeURIComponent(roomCode) + '/access', { pin })
      setPin('')
      await loadState(true)
    } catch (failure) {
      setJoinError(errorMessage(failure))
    } finally { setJoining(false) }
  }

  async function copyInvite() {
    const url = `${window.location.origin}/room/${roomCode}`
    try {
      if (!navigator.clipboard?.writeText) throw new Error('clipboard unavailable')
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      window.prompt('复制房间地址', url)
    }
  }

  async function sendQuestion(event: FormEvent) {
    event.preventDefault()
    if (!identity || !canAsk) return
    const question = input.trim()
    if (!question) {
      setError('请输入问题后再发送')
      return
    }
    setSending(true)
    setError('')
    try {
      stickToBottom.current = true
      const base = '/api/rooms/' + encodeURIComponent(roomCode)
      if (manualHost) await apiPost(base + '/hints', { text: question })
      else await apiPost(base + '/questions', { question })
      setInput('')
      if (connection !== 'connected') await loadState()
    } catch (sendFailure) {
      setError(errorMessage(sendFailure))
      void loadState()
    } finally {
      setSending(false)
    }
  }

  async function answerQuestion(messageId: number, answer: Answer) {
    if (answering !== null) return
    setAnswering(messageId)
    setError('')
    try {
      await apiPost('/api/rooms/' + encodeURIComponent(roomCode) + '/questions/' + messageId + '/answer', { answer })
      if (connection !== 'connected') await loadState()
    } catch (failure) {
      setError(errorMessage(failure))
      await loadState()
    } finally {
      setAnswering(null)
    }
  }

  async function leaveRoom(event: MouseEvent<HTMLAnchorElement>) {
    if (!identity || state?.phase === 'ended' || event.button !== 0 ||
        event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (leaving) return
    if (state?.viewer.isHost && !window.confirm('退出会关闭房间并结束本局。确认退出？')) return
    const destination = event.currentTarget.href
    setLeaving(true)
    setError('')
    try {
      await apiPost('/api/rooms/' + encodeURIComponent(roomCode) + '/leave')
      window.location.assign(destination)
    } catch (failure) {
      setError(errorMessage(failure))
      setLeaving(false)
    }
  }

  async function endGame() {
    if (!identity || ending || state?.phase !== 'playing' || !state?.viewer?.isHost) return
    if (!window.confirm('确认结束本局？结束后会立即揭晓汤底，问答记录转为只读。')) return
    setEnding(true)
    setError('')
    try {
      await apiPost(`/api/rooms/${encodeURIComponent(roomCode)}/end`)
      await loadState()
    } catch (endError) {
      setError(errorMessage(endError))
      await loadState()
    } finally {
      setEnding(false)
    }
  }

  async function requestClue() {
    if (!identity || clueBusy || state?.phase !== 'playing') return
    setClueBusy(true)
    setError('')
    try {
      await apiPost(`/api/rooms/${encodeURIComponent(roomCode)}/clues`)
      await loadState()
      if (clueDetails.current) clueDetails.current.open = true
    } catch (clueError) {
      setError(errorMessage(clueError))
    } finally {
      setClueBusy(false)
    }
  }

  async function toggleMute(member: RoomMember) {
    if (!identity || memberBusy) return
    setMemberBusy(true)
    setMemberError('')
    try {
      await apiPost(
        `/api/rooms/${encodeURIComponent(roomCode)}/members/${encodeURIComponent(member.sessionId)}/mute`,
        {
          muted: !member.muted,
        },
      )
      await loadState()
    } catch (memberError) {
      setMemberError(errorMessage(memberError))
    } finally {
      setMemberBusy(false)
    }
  }

  async function removeMemberAction(member: RoomMember) {
    if (!identity || memberBusy) return
    if (!window.confirm(`确认将「${member.name}」移出房间？`)) return
    setMemberBusy(true)
    setMemberError('')
    try {
      await apiPost(
        `/api/rooms/${encodeURIComponent(roomCode)}/members/${encodeURIComponent(member.sessionId)}/remove`,
      )
      await loadState()
    } catch (memberError) {
      setMemberError(errorMessage(memberError))
    } finally {
      setMemberBusy(false)
    }
  }


  function handleInput(value: string) {
    const next = Array.from(value).slice(0, inputLimit).join('')
    setInput(next)
  }

  if (locked && !removedByHost) {
    return <div className={styles.joinPage}>
      <SiteHeader />
      <main className={styles.entryMain}><section className={styles.entryPanel}>
        <div className="ef-eyebrow slash">Private room</div><p className={styles.entryMeta}>密码房 <code>{roomCode}</code></p>
        <h1>输入房间密码</h1>
        <form className={styles.joinForm} onSubmit={unlockRoom}>
          <label>4 位数字密码<input className={styles.textInput} type="password" inputMode="numeric" pattern="[0-9]{4}" value={pin}
            onChange={(event) => setPin(event.target.value.replace(/\D/g, '').slice(0, 4))} required /></label>
          {joinError && <p role="alert" className={styles.errorText}>{joinError}</p>}
          <button className={styles.sendButton} disabled={joining}>进入房间</button>
        </form>
      </section></main>
    </div>
  }

  if (removedByHost || !state) {
    return (
      <div className={styles.joinPage}>
        <SiteHeader />
        <main className={styles.entryMain}>
          <section className={styles.entryPanel}>
            {removedByHost ? (
              <>
                <h1>你已被移出房间</h1>
                <a href="/" className={styles.button}>返回大厅</a>
              </>
            ) : loading ? (
              <p role="status">正在载入房间…</p>
            ) : (
              <>
                <h1>房间暂时无法打开</h1>
                <p className={styles.errorText} role="alert">{loadError || '网络连接异常，请稍后重试'}</p>
                <div className={styles.entryActions}>
                  <button type="button" className={styles.button} onClick={() => void loadState(true)}>重新加载</button>
                  <a href="/">返回大厅</a>
                </div>
              </>
            )}
          </section>
        </main>
      </div>
    )
  }

  const { room, puzzle, phase, stats, viewer } = state
  const playing = phase === 'playing'
  const manual = room.judgeMode === 'manual'
  const canRequestClue = playing && !manual && state.aiConfigured
  const confirmed = state.messages.filter((message) =>
    message.status === 'answered' && (message.answer === '是' || message.answer === '关键' || message.isKey),
  )
  const clueCount = confirmed.length + state.clues.length
  const timeline = [
    ...state.messages.map((message) => ({ type: 'question' as const, entry: message })),
    ...state.clues.filter((clue) => clue.author).map((clue) => ({ type: 'hint' as const, entry: clue })),
  ].sort((a, b) => a.entry.createdAt.localeCompare(b.entry.createdAt))

  return (
    <div className={styles.app}>
      <header className={styles.topbar}>
        <a href="/" className={styles.backLink} onClick={leaveRoom} aria-disabled={leaving || undefined}>
          <span aria-hidden="true">←</span> {playing ? (leaving ? '正在退出…' : '退出房间') : '大厅'}
        </a>
        <div className={styles.roomContext}>
          <span className={styles.roomName}>{room.name}</span>
          <span className={styles.roomCode} aria-label={'房间码 ' + room.code}>{room.code}</span>
        </div>
        <div className={styles.topActions}>
          {viewer.isHost ? (
            <button type="button" className={styles.quietButton} aria-haspopup="dialog" onClick={() => {
              setMemberError('')
              membersDialog.current?.showModal()
            }}>成员 {state.onlineCount}</button>
          ) : playing && <span className={styles.onlineCount}>{state.onlineCount} 人在线</span>}
          <button type="button" className={styles.button} onClick={() => void copyInvite()}>
            <span aria-live="polite">{copied ? '已复制' : '复制邀请'}</span>
          </button>
        </div>
      </header>

      <main className={styles.workspace}>
        <aside className={styles.casePanel} aria-labelledby="surface-title">
          <div className={styles.caseContent}>
            {puzzle && <img className={styles.caseArtwork} src={storyArtwork(puzzle, true)} alt=""
              onError={({ currentTarget }) => {
                const fallback = storyArtwork({ ...puzzle, hasCover: false })
                if (currentTarget.getAttribute('src') !== fallback) currentTarget.src = fallback
              }} />}
            <div className={styles.caseLabel}>
              <span className="ef-tag">{puzzle ? 'No.' + String(puzzle.id).padStart(3, '0') : '汤面'}</span>
              {ended && <span>已揭晓</span>}
              {playing && <span>{manual ? '房主裁判' : 'AI 裁判'}</span>}
            </div>
            <h1 id="surface-title">{puzzle?.title || '汤面不可用'}</h1>
            {puzzle ? (
              <>
                <p id="surface-text" className={`${styles.surfaceText} ${surfaceLong && !expanded ? styles.surfaceCollapsed : ''}`}>{puzzle.surface}</p>
                {surfaceLong && (
                  <button type="button" className={styles.textButton} onClick={() => setExpanded(!expanded)}
                    aria-controls="surface-text" aria-expanded={expanded}>{expanded ? '收起汤面' : '展开汤面'}</button>
                )}
                {ended && puzzle.bottom ? (
                  <section className={styles.reveal} aria-labelledby="bottom-title">
                    <h2 id="bottom-title">汤底</h2>
                    <p>{puzzle.bottom}</p>
                  </section>
                ) : puzzle.bottom && viewer.isHost && manual && (
                  <details className={styles.reveal}>
                    <summary>查看汤底 · 仅房主可见</summary>
                    <p>{puzzle.bottom}</p>
                  </details>
                )}
              </>
            ) : <p className={styles.surfaceText}>这局的汤面已无法读取。<a href="/">回大厅重新选题</a></p>}
          </div>

          {puzzle && (
            <section className={styles.clueSection} aria-label="线索">
              {canRequestClue && (
                <button type="button" className={styles.button} onClick={() => void requestClue()} disabled={clueBusy}>
                  {clueBusy ? '整理中…' : '请求提示'}
                </button>
              )}
              <details ref={clueDetails} className={styles.clues}>
                <summary>线索 <span>{clueCount}</span></summary>
                {clueCount ? (
                  <>
                    {state.clues.map((clue) => <p className={styles.hint} key={clue.id}>{clue.content}</p>)}
                    {!!confirmed.length && (
                      <ul className={styles.clueList}>
                        {confirmed.map((message) => (
                          <li key={message.id}>
                            <span>{message.isKey && message.answer !== '关键' ? `${message.answer} · 关键` : message.answer}</span>
                            {message.question}
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                ) : <p className={styles.clueEmpty}>暂无线索。</p>}
              </details>
            </section>
          )}

          <RoomTools state={state} account={Boolean(session?.account)} active={Boolean(identity)} refresh={() => void loadState()} />
          <div className={styles.caseFooter}>
            <NoticeLink compact />
            <ThemeToggle />
            <a href={accountLink()} onClick={leaveRoom}>{session?.account ? '我的档案' : '登录'}</a>
            {viewer.isHost && playing && (
              <button type="button" className={styles.quietButton} onClick={() => void endGame()} disabled={ending}>
                {ending ? '正在结束…' : '结束本局'}
              </button>
            )}
          </div>
        </aside>

        <section className={styles.conversation} aria-labelledby="conversation-title">
          <div className={styles.conversationHeader}>
            <div><div className="ef-eyebrow slash">{ended ? 'Review' : 'Investigation'}</div><h2 id="conversation-title">推理记录</h2></div>
            <div className={styles.conversationMeta}>
              <span>{stats.questionCount} 个问题</span>
              {!viewer.isHost && playing && <span className={styles.mobileOnline}>{state.onlineCount} 人在线</span>}
              {ended ? <span>{stats.keyCount} 条关键</span> : stats.pendingCount > 0 && <span>{stats.pendingCount} 待判定</span>}
            </div>
          </div>
          <PointNotices key={room.code} points={state.keyPoints} hostName={room.hostName} />

          {identity && !ended && connection !== 'connected' && (
            <p className={styles.statusNotice} role="status">
              {connection === 'disconnected' ? '连接中断，正在重连…' : '正在连接房间…'}
            </p>
          )}
          {playing && !manual && !state.aiConfigured && <p className={styles.statusNotice}>AI 裁判暂不可用。</p>}
          {playing && room.aiEndRequested && (
            <div className={styles.notice}>
              <span>裁判建议揭晓汤底。</span>
              {viewer.isHost && <button type="button" className={styles.button} onClick={() => void endGame()} disabled={ending}>结束并揭晓</button>}
            </div>
          )}
          {error && (
            <div className={styles.errorBanner} role="alert">
              <span>{error}</span>
              <button type="button" className={styles.quietButton} onClick={() => setError('')}>关闭</button>
            </div>
          )}

          <div className={styles.stream} ref={scrollRef} onScroll={handleScroll} tabIndex={0} role="region" aria-label="房间问答">
            {timeline.length ? (
              <ol className={styles.messageList}>
                {timeline.map((item) => {
                  if (item.type === 'hint') return <li className={styles.publicHint} key={'hint-' + item.entry.id}>
                    <span>房主提示 · {item.entry.author}</span><p>{item.entry.content}</p>
                  </li>
                  const message = item.entry
                  return <li className={styles.messageRow} key={'question-' + message.id}>
                    <div className={styles.messageMeta}>
                      <span>{message.playerName}</span>
                      <time dateTime={message.createdAt}>{formatClock(message.createdAt)}</time>
                    </div>
                    <p className={styles.questionText}>{message.question}</p>
                    <AnswerMark message={message} manual={manual} />
                    {playing && manual && viewer.isHost && message.status === 'pending' && (
                      <div className={styles.answerControls} role="group" aria-label="判定问题">
                        {ANSWERS.map((answer) => (
                          <button key={answer} type="button" className={styles.button} disabled={answering !== null}
                            onClick={() => void answerQuestion(message.id, answer)}>{answer}</button>
                        ))}
                      </div>
                    )}
                  </li>
                })}
              </ol>
            ) : <p className={styles.emptyStream}>{ended ? '本局没有问答记录。' : '还没有人提问。'}</p>}
          </div>

          {!atBottom && !!timeline.length && (
            <button type="button" className={`${styles.button} ${styles.latestButton}`} onClick={scrollToLatest}>↓ 最新问题</button>
          )}

          {playing && !muted ? (
            <form className={styles.composer} onSubmit={sendQuestion} aria-label={manualHost ? '给出提示' : '发送问题'}>
              <textarea
                className={styles.questionInput}
                value={input}
                rows={1}
                onChange={(event) => handleInput(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== 'Enter' || event.shiftKey || event.nativeEvent.isComposing || event.keyCode === 229) return
                  event.preventDefault()
                  event.currentTarget.form?.requestSubmit()
                }}
                placeholder={manualHost ? '输入最多 20 字的提示' : '输入一个是非问题'}
                aria-label={manualHost ? '房主提示' : '问题'}
                enterKeyHint="send"
              />
              {(manualHost || inputLength >= 80) && <span className={styles.charCount}>{inputLength}/{inputLimit}</span>}
              <button type="submit" className={styles.sendButton} disabled={!canAsk || !input.trim()}>
                {sending ? '发送中' : manualHost ? '给出提示' : '发送'} <span aria-hidden="true">↑</span>
              </button>
            </form>
          ) : (
            <p className={styles.closedComposer}>
              {ended ? (room.hostLeft ? '房主已退出，房间已关闭' : '本局已结束') : muted ? '你已被房主禁言' : '本局尚未开始'}
            </p>
          )}
        </section>
      </main>

      {viewer.isHost && (
        <dialog ref={membersDialog} className={styles.membersDialog} aria-labelledby="members-title"
          onClick={(event) => {
            if (event.target !== event.currentTarget) return
            const rect = event.currentTarget.getBoundingClientRect()
            if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) {
              event.currentTarget.close()
            }
          }}>
          <div className={styles.drawer}>
            <header className={styles.drawerHeader}>
              <h2 className="ef-bar-title" id="members-title">房间成员</h2>
              <form method="dialog"><button className={styles.button}>关闭</button></form>
            </header>
            {memberError && <p className={styles.errorText} role="alert">{memberError}</p>}
            {state.members?.length ? (
              <ul className={styles.memberList}>
                {state.members.map((member) => (
                  <li className={styles.memberRow} key={member.sessionId}>
                    <div className={styles.memberIdentity}>
                      <span className={styles.memberAvatar} aria-hidden="true">{[...member.name][0]}</span>
                      <div><strong>{member.name}</strong><small>{member.isHost ? '房主' : member.muted ? '已禁言' : '在线玩家'}</small></div>
                    </div>
                    {!member.isHost && (
                      <div className={styles.memberActions}>
                        <button type="button" className={styles.button} onClick={() => void toggleMute(member)} disabled={memberBusy}>
                          {member.muted ? '解除禁言' : '禁言'}
                        </button>
                        <button type="button" className={styles.quietButton} onClick={() => void removeMemberAction(member)} disabled={memberBusy}>移除</button>
                      </div>
                    )}
                  </li>
                ))}
              </ul>
            ) : <p className={styles.clueEmpty}>当前没有在线成员。</p>}
          </div>
        </dialog>
      )}
    </div>
  )
}
