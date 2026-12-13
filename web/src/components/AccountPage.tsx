import { readingRoom } from '../storyArtwork'
import { useEffect, useState, type FormEvent } from 'react'
import { apiGet, apiPost, apiPut, errorMessage } from '../api'
import { returnPath, usePlayer } from '../playerSession'
import type { Account, LobbyData, PlayerLibrary } from '../types'
import { SiteHeader } from './SiteHeader'
import styles from './LobbyPages.module.css'

export function AccountPage() {
  const { session, sessionError, updateAccount } = usePlayer()
  const account = session?.account
  const next = returnPath()
  const [register, setRegister] = useState(new URLSearchParams(location.search).get('mode') === 'register')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [library, setLibrary] = useState<PlayerLibrary | null>(null)
  const [lobby, setLobby] = useState<LobbyData | null>(null)

  useEffect(() => { document.title = '我的档案 · 海龟汤' }, [])
  useEffect(() => {
    if (!account?.id) return
    let active = true
    Promise.all([apiGet<PlayerLibrary>('/api/player/library'), apiGet<LobbyData>('/api/lobby')]).then(
      ([data, rooms]) => { if (active) { setLibrary(data); setLobby(rooms) } },
      (failure) => { if (active) setError(errorMessage(failure)) },
    )
    return () => { active = false }
  }, [account?.id])

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const fields = Object.fromEntries(new FormData(event.currentTarget))
    setBusy(true)
    setNotice('')
    setError('')
    try {
      const url = account ? '/api/player/profile' : '/api/player/' + (register ? 'register' : 'login')
      const result = await (account ? apiPut : apiPost)<{ account: Account }>(url, fields)
      if (!account && next) {
        location.replace(next)
        return
      }
      updateAccount(result.account)
      if (account) setNotice('昵称已更新')
    } catch (failure) {
      setError(errorMessage(failure))
    } finally {
      setBusy(false)
    }
  }

  async function logout() {
    setBusy(true)
    setError('')
    try {
      await apiPost('/api/player/logout')
      location.replace('/')
    } catch (failure) {
      setError(errorMessage(failure))
      setBusy(false)
    }
  }

  return (
    <div className={styles.page}>
      <SiteHeader />
      <main className={styles.innerMain}>
        {!session ? <div className={styles.loadingState} role="status">正在读取账号状态…</div> : account ? (
          <div className={styles.accountLayout}>
            <section className={styles.formPanel}>
              <p className="ef-eyebrow slash">Account</p>
              <h1 className={styles.formTitle}>我的档案</h1>
              <p className={styles.formLead}>@{account.username}</p>
              <p><a href={'/u/' + account.username}>个人主页与账号设置 ↗</a></p>
              <p><a href="/submit">我的投稿 ↗</a> · <a href="/inbox">系统消息 ↗</a></p>
              {account.role === 'admin' && <p><a href="/admin">管理后台 ↗</a></p>}
              <form className={styles.roomForm} onSubmit={submit}>
                <label className={styles.fieldLabel} htmlFor="profile-name">房间昵称</label>
                <input className={styles.textInput} id="profile-name" name="name" defaultValue={account.name} maxLength={16} autoComplete="nickname" required />
                <button className={styles.primaryButton} disabled={busy}>保存昵称</button>
              </form>
              {notice && <p role="status">{notice}</p>}
              <button type="button" className={styles.secondaryButton} onClick={() => void logout()} disabled={busy}>退出登录</button>
              {next && <a className={styles.backLink} href={next}>返回上一页 →</a>}
            </section>
            <div className={styles.accountLists}>
              <section className={styles.roomsPanel}>
                <h2 className="ef-bar-title">收藏的汤面</h2>
                {library && lobby ? library.favoriteIds.length ? (
                  <div className={styles.roomList}>{library.favoriteIds.map((id) => {
                    const puzzle = lobby.puzzles.find((item) => item.id === id)
                    return puzzle ? <a className={styles.savedRow} key={id} href={'/puzzle/' + id}>{puzzle.title}<span>开一桌 ↗</span></a> : null
                  })}</div>
                ) : <p>在大厅点击星标收藏汤面。</p> : <p>正在读取收藏…</p>}
              </section>
              <section className={styles.roomsPanel}>
                <h2 className="ef-bar-title">最近对局</h2>
                {library ? library.history.length ? (
                  <div className={styles.roomList}>{library.history.map((room) => (
                    <a className={styles.savedRow} key={room.code} href={'/room/' + room.code}>
                      <span><strong>{room.name}</strong><small>{room.puzzleTitle || room.code} · {room.hosted ? '房主' : '参与者'}</small></span>
                      <span>{room.status === 'ended' ? '查看复盘' : '返回房间'} ↗</span>
                    </a>
                  ))}</div>
                ) : <p>登录后参与的房间会出现在这里。</p> : <p>正在读取对局…</p>}
              </section>
            </div>
          </div>
        ) : (
          <section className={styles.accountForm}>
            <figure className="ef-frame"><div className="window"><img src={readingRoom} alt="" /></div><figcaption className="ef-plate">海龟汤 · 玩家档案</figcaption></figure>
            <div className={styles.formPanel}>
              <p className="ef-eyebrow slash">{register ? 'Register' : 'Sign in'}</p>
              <h1 className={styles.formTitle}>{register ? '创建玩家账号' : '登录推理档案室'}</h1>
              <p className={styles.formLead}>在不同设备上查看收藏和参与过的房间。</p>
              <form key={String(register)} className={styles.roomForm} onSubmit={submit}>
                <label className={styles.fieldLabel} htmlFor="account-user">用户名</label>
                <input className={styles.textInput} id="account-user" name="username" autoComplete="username" autoCapitalize="none" spellCheck={false} required minLength={3} maxLength={24} pattern="[A-Za-z0-9_]{3,24}" />
                {register && <>
                  <label className={styles.fieldLabel} htmlFor="account-name">房间昵称</label>
                  <input className={styles.textInput} id="account-name" name="name" autoComplete="nickname" maxLength={16} required />
                </>}
                <label className={styles.fieldLabel} htmlFor="account-password">密码</label>
                <input className={styles.textInput} id="account-password" name="password" type="password" autoComplete={register ? 'new-password' : 'current-password'} minLength={8} maxLength={128} required />
                {register && <p className={styles.formFine}>用户名使用 3–24 位字母、数字或下划线。密码至少 8 个字符。</p>}
                <button className={styles.primaryButton} disabled={busy}>{busy ? '处理中…' : register ? '注册并登录' : '登录'}</button>
              </form>
              <div className={styles.accountLinks}>
                <button type="button" className={styles.textAction} disabled={busy} onClick={() => { setRegister(!register); setError('') }}>{register ? '已有账号？登录' : '没有账号？注册'}</button>
                <a href="/">返回汤面库</a>
              </div>
            </div>
          </section>
        )}
        {(error || sessionError) && <p className={styles.errorState} role="alert">{error || '账号状态暂时无法读取，请刷新页面。'}</p>}
      </main>
    </div>
  )
}
