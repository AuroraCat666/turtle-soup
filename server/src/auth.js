import { createHash, randomBytes, timingSafeEqual } from 'node:crypto'

const COOKIE_NAME = 'ts_admin'
const SESSION_MS = 12 * 60 * 60 * 1000
const WINDOW_MS = 5 * 60 * 1000
const MAX_ATTEMPTS = 10

function equalSecret(left, right) {
  const a = createHash('sha256').update(String(left)).digest()
  const b = createHash('sha256').update(String(right)).digest()
  return timingSafeEqual(a, b)
}

function parseCookies(header = '') {
  const result = Object.create(null)
  for (const part of header.split(';')) {
    const index = part.indexOf('=')
    if (index < 0) continue
    const key = part.slice(0, index).trim()
    const value = part.slice(index + 1).trim()
    if (key) result[key] = value
  }
  return result
}

export class AdminAuth {
  constructor(password) {
    this.password = password
    this.sessions = new Map()
    this.attempts = new Map()
  }

  login(password, ip) {
    if (!this.password) return { ok: false, status: 503, message: '管理口令尚未配置' }
    const key = ip || 'unknown'
    const now = Date.now()
    const record = this.attempts.get(key)
    if (record && record.resetAt > now && record.count >= MAX_ATTEMPTS) {
      return { ok: false, status: 429, message: '尝试次数过多，请稍后再试' }
    }

    if (!equalSecret(password, this.password)) {
      const current = record && record.resetAt > now ? record : { count: 0, resetAt: now + WINDOW_MS }
      current.count += 1
      this.attempts.set(key, current)
      return { ok: false, status: 401, message: '口令不正确' }
    }

    this.attempts.delete(key)
    const token = randomBytes(24).toString('hex')
    this.sessions.set(token, now + SESSION_MS)
    return { ok: true, token }
  }

  logout(req) {
    const token = this.#tokenFrom(req)
    if (token) this.sessions.delete(token)
  }

  isAuthenticated(req) {
    const token = this.#tokenFrom(req)
    if (!token) return false
    const expiresAt = this.sessions.get(token)
    if (!expiresAt || expiresAt <= Date.now()) {
      this.sessions.delete(token)
      return false
    }
    return true
  }

  setCookie(res, token) {
    res.setHeader(
      'Set-Cookie',
      `${COOKIE_NAME}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${SESSION_MS / 1000}${res.req.secure ? '; Secure' : ''}`,
    )
  }

  clearCookie(res) {
    res.clearCookie(COOKIE_NAME, { path: '/', httpOnly: true, sameSite: 'strict', secure: res.req.secure })
  }

  #tokenFrom(req) {
    const cookies = parseCookies(req.headers.cookie || '')
    if (cookies[COOKIE_NAME]) return cookies[COOKIE_NAME]
    const authorization = req.headers.authorization || ''
    return authorization.startsWith('Bearer ') ? authorization.slice(7) : ''
  }
}

export function requireAdmin(auth) {
  return (req, res, next) => {
    if (!auth.isAuthenticated(req)) {
      res.status(401).json({ error: '请先登录管理端' })
      return
    }
    next()
  }
}
