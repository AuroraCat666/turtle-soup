import fs from 'node:fs'
import path from 'node:path'

function shanghaiDate() {
  const formatter = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Shanghai',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
  return formatter.format(new Date())
}

export class AppLogger {
  constructor(logDir) {
    this.logDir = logDir
    fs.mkdirSync(logDir, { recursive: true })
  }

  aiFile() {
    return path.join(this.logDir, `ai-${shanghaiDate()}.log`)
  }

  writeAi(entry) {
    const line = JSON.stringify({ time: new Date().toISOString(), ...entry })
    fs.appendFileSync(this.aiFile(), `${line}\n`, 'utf8')
  }

  readAi(limit = 200) {
    const files = fs
      .readdirSync(this.logDir)
      .filter((name) => /^ai-\d{4}-\d{2}-\d{2}\.log$/.test(name))
      .sort()
      .reverse()

    const entries = []
    for (const file of files) {
      const lines = fs.readFileSync(path.join(this.logDir, file), 'utf8').split('\n').filter(Boolean)
      for (let index = lines.length - 1; index >= 0; index -= 1) {
        try {
          entries.push(JSON.parse(lines[index]))
        } catch {
          entries.push({ time: null, parseError: true, raw: lines[index] })
        }
        if (entries.length >= limit) return entries
      }
    }
    return entries
  }
}
