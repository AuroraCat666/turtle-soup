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
  constructor(logDir, apiKey = '') {
    this.apiKey = apiKey
    this.logDir = logDir
    fs.mkdirSync(logDir, { recursive: true })
  }

  sanitize(entry) {
    const clean = { ...entry }
    // Keep structured diagnostics only, including when reading older files.
    delete clean.rawOutputs
    delete clean.raw
    return JSON.parse(JSON.stringify(clean, (_, value) => {
      if (typeof value !== 'string') return value
      const text = this.apiKey ? value.replaceAll(this.apiKey, '[REDACTED]') : value
      return text.replace(/Bearer\s+[^\s"']+|sk-[a-z0-9_-]{12,}/gi, '[REDACTED]')
    }))
  }

  aiFile() {
    return path.join(this.logDir, `ai-${shanghaiDate()}.log`)
  }

  writeAi(entry) {
    const line = JSON.stringify({ time: new Date().toISOString(), ...this.sanitize(entry) })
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
          entries.push(this.sanitize(JSON.parse(lines[index])))
        } catch {
          entries.push({ time: null, parseError: true })
        }
        if (entries.length >= limit) return entries
      }
    }
    return entries
  }
}
