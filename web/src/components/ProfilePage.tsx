import { readingRoom } from '../storyArtwork'
import { useEffect, useState, type FormEvent } from 'react'
import { apiGet, apiPut, errorMessage } from '../api'
import { playerImage } from '../media'
import { usePlayer } from '../playerSession'
import { PhotoField } from './PhotoField'
import { SiteHeader } from './SiteHeader'
import styles from './SocialPanel.module.css'

type Profile = {
  id: string; username: string; name: string; hasAvatar: boolean; hasBackground: boolean
  stats: { games: number; completed: number; hosted: number }
  played: { id: number; title: string; games: number }[]
}

export function ProfilePage({ username }: { username: string }) {
  const { session, updateAccount } = usePlayer()
  const account = session?.account
  const [profile, setProfile] = useState<Profile | null>(null)
  const [error, setError] = useState('')
  const [note, setNote] = useState('')
  const [avatar, setAvatar] = useState<string | null>()
  const [background, setBackground] = useState<string | null>()
  const [busy, setBusy] = useState(false)
  const [stamp, setStamp] = useState(0)
  const own = account && account.id === profile?.id

  async function fetchProfile(name: string) {
    const value = await apiGet<Profile>('/api/player/people/' + encodeURIComponent(name))
    setProfile(value)
    document.title = value.name + ' · 玩家主页'
  }
  useEffect(() => {
    void fetchProfile(username).catch((failure) => setError(errorMessage(failure)))
  }, [username])

  async function update(event: FormEvent<HTMLFormElement>, password = false) {
    event.preventDefault()
    if (!account || busy) return
    const form = event.currentTarget
    const fields = Object.fromEntries(new FormData(form))
    setBusy(true)
    setError('')
    setNote('')
    try {
      if (password) {
        if (fields.confirmPassword !== fields.newPassword) throw new Error('两次输入的新密码不同')
        await apiPut('/api/player/password', fields)
        form.reset()
        setNote('密码已更新，其他设备需重新登录')
      } else {
        const result = await apiPut<{ account: typeof account }>('/api/player/profile', { ...fields, avatar, background })
        updateAccount(result.account)
        setAvatar(undefined)
        setBackground(undefined)
        setStamp(Date.now())
        history.replaceState(null, '', '/u/' + result.account.username)
        await fetchProfile(result.account.username)
        setNote('资料已保存')
      }
    } catch (failure) { setError(errorMessage(failure)) }
    finally { setBusy(false) }
  }

  const photoError = (failure: unknown) => setError(errorMessage(failure))
  const image = (kind: 'avatar' | 'background') => profile ? playerImage(profile.id, kind) + '?v=' + stamp : ''
  return <><SiteHeader /><main className={styles.layout}>
    {error && <p role="alert" className={styles.error}>{error}</p>}
    {note && <p role="status">{note}</p>}
    {!profile ? !error && <p role="status">正在读取主页…</p> : <>
      <header className={styles.profileHero}>
        <figure className="ef-frame"><div className="window"><img src={profile.hasBackground ? image('background') : readingRoom} alt="" /></div></figure>
        <div className={styles.identity}>
          <p className="ef-eyebrow slash">Profile</p>
          {profile.hasAvatar ? <img className={styles.avatar} src={image('avatar')} alt="" /> : <span className={styles.avatar} aria-hidden="true">{[...profile.name][0]}</span>}
          <h1>{profile.name}</h1><p>@{profile.username}</p>
          <dl className={styles.counters}>
            <div><dt>参与局数</dt><dd>{profile.stats.games}</dd></div>
            <div><dt>已结束</dt><dd>{profile.stats.completed}</dd></div>
            <div><dt>主持局数</dt><dd>{profile.stats.hosted}</dd></div>
          </dl>
        </div>
      </header>
      <div className={styles.columns}>
        <section className={styles.card}>
          <h2 className="ef-bar-title">玩过的汤</h2>
          {!profile.played.length && <p className={styles.muted}>暂时没有对局记录。</p>}
          <ul className={styles.list}>{profile.played.map((puzzle) => <li className={styles.row} key={puzzle.id}>
            <span>{puzzle.title}</span><small>{puzzle.games} 局</small>
          </li>)}</ul>
          {own && <a href="/account">查看收藏和对局记录 ↗</a>}
        </section>
        {own && <section className={styles.card}>
          <h2 className="ef-bar-title">编辑主页</h2>
          <form className={styles.form} onSubmit={update}>
            <label>显示昵称<input className={styles.input} name="name" defaultValue={profile.name} maxLength={16} required /></label>
            <label>用户名<input className={styles.input} name="username" defaultValue={profile.username} pattern="[A-Za-z0-9_]{3,24}" required /></label>
            <PhotoField label="头像" value={avatar} existingUrl={profile.hasAvatar ? image('avatar') : undefined} side={384} onChange={setAvatar} onError={photoError} />
            <PhotoField label="主页背景" value={background} existingUrl={profile.hasBackground ? image('background') : undefined} side={1280} onChange={setBackground} onError={photoError} />
            <button className={styles.primary} disabled={busy}>保存资料</button>
          </form>
          <details><summary>修改密码</summary>
            <form className={styles.form} onSubmit={(event) => void update(event, true)}>
              <label>当前密码<input className={styles.input} name="currentPassword" type="password" autoComplete="current-password" required /></label>
              <label>新密码<input className={styles.input} name="newPassword" type="password" autoComplete="new-password" minLength={8} required /></label>
              <label>再输一次新密码<input className={styles.input} name="confirmPassword" type="password" autoComplete="new-password" minLength={8} required /></label>
              <button className={styles.primary} disabled={busy}>保存密码</button>
            </form>
          </details>
        </section>}
      </div>
    </>}
  </main></>
}
