import { accountLink, usePlayer } from '../playerSession'
import { NoticeLink } from './SystemNotices'
import styles from './SiteHeader.module.css'

export function SiteHeader({ section }: { section?: 'join' | 'create' | 'account' }) {
  const { session } = usePlayer()
  const account = session?.account
  return (
    <header className={styles.header}>
      <div className={styles.inner}>
        <a href="/" className={styles.brand} aria-label="海龟汤推理大厅">
          <span className={styles.brandMark} aria-hidden="true"><i /></span>
          <span>海龟汤<small>推理档案室</small></span>
        </a>
        <nav className={styles.nav} aria-label="主导航">
          <a href="/" aria-current={window.location.pathname === '/' ? 'page' : undefined}>推理大厅</a>
          <a href="/friends" aria-current={window.location.pathname === '/friends' ? 'page' : undefined}>好友</a>
          <a href="/join" aria-current={section === 'join' ? 'page' : undefined}>加入房间</a>
          {account && <NoticeLink />}
        </nav>
        <a href={section === 'account' ? '/account' : accountLink()} className={styles.account}>
          {account ? <><span aria-hidden="true">{Array.from(account.name)[0]}</span><b>我的档案</b></> : '登录 / 注册'}
        </a>
      </div>
    </header>
  )
}
