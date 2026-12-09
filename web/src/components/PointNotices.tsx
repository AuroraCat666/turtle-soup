import { useEffect, useRef, useState } from 'react'
import styles from './PlayerApp.module.css'

export function PointNotices({ points, hostName }: { points: (string | null)[]; hostName: string }) {
  const seen = useRef<Set<number> | null>(null)
  const timers = useRef(new Set<number>())
  const [notices, setNotices] = useState<number[]>([])

  useEffect(() => {
    const published = seen.current
    if (!published) {
      seen.current = new Set(points.flatMap((point, index) => point === null ? [] : [index]))
      return
    }
    const recent = points.flatMap((point, index) => {
      if (point === null || published.has(index)) return []
      published.add(index)
      return [index]
    })
    if (!recent.length) return
    setNotices((items) => [...items, ...recent].slice(-4))
    const timer = window.setTimeout(() => {
      setNotices((items) => items.filter((index) => !recent.includes(index)))
      timers.current.delete(timer)
    }, 4200)
    timers.current.add(timer)
  }, [points])

  useEffect(() => {
    const pending = timers.current
    return () => {
      pending.forEach((timer) => window.clearTimeout(timer))
      pending.clear()
    }
  }, [])

  return (
    <div className={styles.pointNotices} role="status" aria-atomic="false">
      {notices.map((index) => (
        <p key={index}>房主「{hostName}」公布了第 {index + 1} 条关键点</p>
      ))}
    </div>
  )
}
