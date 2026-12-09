import { preparePhoto } from '../media'
import styles from './SocialPanel.module.css'

export function PhotoField({ label, value, existingUrl, side, onChange, onError }: {
  label: string; value?: string | null; existingUrl?: string; side: number
  onChange: (value: string | null) => void; onError: (error: unknown) => void
}) {
  const picture = value === undefined ? existingUrl : value
  return <div className={styles.file}>
    <label>{label}<input type="file" className={styles.input} accept="image/png,image/jpeg,image/webp" onChange={async (event) => {
      const input = event.currentTarget
      const file = input.files?.[0]
      input.value = ''
      if (file) {
        try { onChange(await preparePhoto(file, side)) }
        catch (failure) { onError(failure) }
      }
    }} /></label>
    {picture && <div className={styles.actions}><img src={picture} alt={label + '预览'} /><button type="button" className={styles.button} onClick={() => onChange(null)}>移除</button></div>}
  </div>
}