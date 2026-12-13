import type { ReactNode } from 'react'
import { accountLink, usePlayer } from '../playerSession'
import { SiteHeader } from './SiteHeader'
import styles from './SocialPanel.module.css'

export function AccountGate({ children }: { children: ReactNode }) {
  const { session, sessionError } = usePlayer()
  if (session?.account) return children
  return <><SiteHeader /><main className={styles.layout}><section className={styles.card}><div className="ef-eyebrow slash">Account</div>
    {sessionError ? <><h1>暂时无法读取登录状态</h1><button className={styles.button} onClick={() => location.reload()}>重试</button></>
      : session ? <><h1>登录后继续</h1><a href={accountLink()} className={styles.primary}>登录或注册</a></>
        : <p role="status">正在读取登录状态…</p>}
  </section></main></>
}
