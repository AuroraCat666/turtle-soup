import { useEffect, useState } from 'react'
import { apiGet, errorMessage } from '../api'
import { storyArtwork, storyGenre } from '../storyArtwork'
import type { LobbyPuzzle } from '../types'
import { usePlayer } from '../playerSession'
import { PuzzleCredit } from './PuzzleCredit'
import { SiteHeader } from './SiteHeader'
import styles from './LobbyPages.module.css'

export function PuzzlePreviewPage({ id }: { id: number }) {
  const account = usePlayer().session?.account
  const [puzzle, setPuzzle] = useState<(Omit<LobbyPuzzle, 'activeRooms'> & { played: boolean }) | null>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    apiGet<Omit<LobbyPuzzle, 'activeRooms'> & { played: boolean }>('/api/puzzles/' + id).then((result) => {
      setPuzzle(result)
      document.title = result.title + ' · 海龟汤'
    }, (failure) => setError(errorMessage(failure)))
  }, [id, account?.id])
  const ownPuzzle = Boolean(account && puzzle?.uploader?.id === account.id)
  return <div className={styles.page}>
    <SiteHeader />
    <main className={styles.innerMain}>
      <div className={styles.backRow}><a href="/#story-title">← 返回汤面库</a><span className={styles.routeNote}>故事预览</span></div>
      {error ? <p className={styles.errorState} role="alert">{error}</p> : !puzzle ? <p role="status">正在载入汤面…</p> :
        <article className={styles.previewGrid}>
          <figure className="ef-frame"><div className="window"><img src={storyArtwork(puzzle)} alt="" /></div><figcaption className="ef-plate">No.{String(puzzle.id).padStart(3, '0')}</figcaption></figure>
          <div className={styles.previewPanel}>
          <p className="ef-eyebrow slash">Case file {storyGenre(puzzle.title)}</p>
          <PuzzleCredit source={puzzle.source} uploader={puzzle.uploader} played={puzzle.played} />
          <h1 className={styles.previewTitle}>{puzzle.title}</h1>
          <p className={styles.previewSurface}>{puzzle.surface}</p>
          {puzzle.played && !ownPuzzle && <p>你已经玩过这道汤。</p>}
          <a className={styles.primaryButton} href={'/create/' + id}>
            {ownPuzzle ? '主持自己的汤' : puzzle.played ? '当房主裁判' : '用这道汤开房'}
          </a>
          </div>
        </article>}
    </main>
  </div>
}
