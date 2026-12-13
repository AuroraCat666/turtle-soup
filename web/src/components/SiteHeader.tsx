import { useLayoutEffect, useRef } from 'react'
import { accountLink, usePlayer } from '../playerSession'
import { NoticeLink } from './SystemNotices'
import { wireTheme } from '../endfield/fx.js'

export function ThemeToggle() {
  const button = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    if (button.current) return wireTheme(button.current)
  }, [])
  return <button type="button" className="ef-btn small" ref={button}
    data-theme-toggle aria-label="深色模式">切换深浅</button>
}

export function SiteHeader() {
  const account = usePlayer().session?.account
  const path = location.pathname
  return <>
      <div className="ef-tri ef-in-sweep" aria-hidden="true"><i /><i /><i /></div>
      <header className="ef-cmdbar">
        <a className="brand" href="/" aria-label="海龟汤推理大厅"><span className="seal" aria-hidden="true">T</span>海龟汤</a>
        <nav aria-label="主导航">
          <a href="/" aria-current={path === '/' ? 'page' : undefined}>推理大厅<small>Lobby</small></a>
          <a href="/friends" aria-current={path === '/friends' ? 'page' : undefined}>好友<small>Friends</small></a>
          <a href="/join" aria-current={path === '/join' ? 'page' : undefined}>加入房间<small>Join</small></a>
          {account && <NoticeLink />}
        </nav>
        <div className="util">
          <ThemeToggle />
          <a href={path === '/account' ? '/account' : accountLink()}>{account ? '我的档案' : '登录 / 注册'}</a>
        </div>
      </header>
  </>
}
