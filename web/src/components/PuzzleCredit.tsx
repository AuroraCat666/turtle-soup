import type { PuzzleSource } from '../types'
import styles from './LobbyPages.module.css'

export function PuzzleCredit({ source, uploader, played }: PuzzleSource & { played?: boolean }) {
  return <div className={styles.puzzleCredit}>
    <span>{source === 'user' ? '用户汤面' : '系统汤面'}</span>
    {uploader && <span>上传 · {uploader.name}</span>}
    {played && <span>已玩</span>}
  </div>
}