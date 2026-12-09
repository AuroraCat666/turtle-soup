import { createHash, randomBytes, randomUUID, scrypt, timingSafeEqual } from 'node:crypto'
import { promisify } from 'node:util'
import { GameError } from './game.js'
import { imageValue, sendImage } from './media.js'

const derive = promisify(scrypt)
const hash = (value) => createHash('sha256').update(value).digest('hex')
const token = () => randomBytes(32).toString('hex')
const ACCOUNT_COOKIE = 'ts_player'
const ACCOUNT_MS = 30 * 24 * 60 * 60 * 1000
const WINDOW_MS = 10 * 60 * 1000

function cookieToken(req, name) {
  const prefix = name + '='
  const value = req.headers.cookie?.split(';').map((part) => part.trim())
    .find((part) => part.startsWith(prefix))?.slice(prefix.length)
  return /^[a-f0-9]{64}$/.test(value || '') ? hash(value) : null
}

function cookieOptions(req) {
  return { httpOnly: true, sameSite: 'lax', secure: req.secure, path: '/' }
}

function usernameOf(value) {
  const username = typeof value === 'string' ? value.trim().toLowerCase() : ''
  if (!/^[a-z0-9_]{3,24}$/.test(username)) {
    throw new GameError(400, '用户名须为 3–24 位英文字母、数字或下划线')
  }
  return username
}

function nameOf(value) {
  const name = typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : ''
  if (!name || Array.from(name).length > 16) throw new GameError(400, '昵称须为 1–16 个字')
  return name
}

async function passwordKey(password, salt) {
  return derive(password, salt, 64)
}

function passwordOf(value) {
  if (typeof value !== 'string' || value.length < 8 || Buffer.byteLength(value) > 128) {
    throw new GameError(400, '密码至少 8 个字符，且最多 128 字节')
  }
  return value
}

export async function initializeAdministrator(db, username, password) {
  if (!username || !password) return
  const login = usernameOf(username)
  const exists = db.prepare('SELECT role FROM player_accounts WHERE username = ?').get(login)
  if (exists?.role === 'admin' || db.prepare("SELECT id FROM player_accounts WHERE role = 'admin' LIMIT 1").get()) return
  if (exists) throw new Error('预设管理员用户名已被普通账号占用')
  const salt = randomBytes(16).toString('hex')
  const key = await passwordKey(passwordOf(password), salt)
  db.prepare(`
    INSERT INTO player_accounts (id, username, name, salt, password_hash, created_at, role)
    VALUES (?, ?, ?, ?, ?, ?, 'admin')
  `).run('account-' + randomUUID(), login, login, salt, key.toString('hex'), Date.now())
}

export function registerPlayerRoutes(app, db, onSessionRevoked = () => {}) {
  const session = db.prepare(`
    SELECT a.id, a.username, a.name, a.role, a.avatar IS NOT NULL AS hasAvatar FROM player_sessions s JOIN player_accounts a ON a.id = s.account_id
    WHERE s.token_hash = ? AND s.expires_at > ? AND a.banned_at IS NULL
  `)
  const findUser = db.prepare('SELECT * FROM player_accounts WHERE username = ?')
  const attempts = new Map()
  let activePasswordChecks = 0

  function account(req) {
    return session.get(cookieToken(req, ACCOUNT_COOKIE), Date.now()) || null
  }

  function requireAccount(req) {
    const user = account(req)
    if (!user) throw new GameError(401, '请先登录玩家账号')
    return user
  }

  function checkAttempts(req) {
    const now = Date.now()
    const key = req.ip
    const current = attempts.get(key)
    if (!current || current.until <= now) {
      for (const [ip, record] of attempts) {
        if (record.until <= now) attempts.delete(ip)
      }
      if (attempts.size >= 5000) throw new GameError(429, '请求过多，请稍后再试')
      attempts.set(key, { count: 1, until: now + WINDOW_MS })
    } else {
      if (current.count >= 15) throw new GameError(429, '尝试次数过多，请稍后再试')
      current.count += 1
    }
  }

  async function authenticate(req, res, register) {
    checkAttempts(req)
    const username = usernameOf(req.body?.username)
    const password = passwordOf(req.body?.password)
    const name = register ? nameOf(req.body?.name) : null
    const existing = findUser.get(username)
    if (register && existing) throw new GameError(409, '该用户名已被注册')
    if (activePasswordChecks >= 4) throw new GameError(429, '登录请求较多，请稍后重试')
    const salt = existing?.salt || randomBytes(16).toString('hex')
    activePasswordChecks += 1
    let key
    try {
      key = await passwordKey(password, salt)
    } finally {
      activePasswordChecks -= 1
    }
    const now = Date.now()
    const accountToken = token()
    const user = db.transaction(() => {
      let player = existing
      if (register) {
        const insert = db.prepare(`
          INSERT INTO player_accounts (id, username, name, salt, password_hash, created_at)
          VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(username) DO NOTHING
        `)
        player = { id: 'account-' + randomUUID(), username, name }
        if (!insert.run(player.id, username, name, salt, key.toString('hex'), now).changes) {
          throw new GameError(409, '该用户名已被注册')
        }
      } else if (!existing || !timingSafeEqual(key, Buffer.from(existing.password_hash, 'hex'))) {
        throw new GameError(401, '用户名或密码不正确')
      }
      if (!register) {
        const current = findUser.get(username)
        if (!current || current.password_hash !== player.password_hash) throw new GameError(409, '账号状态已更新，请重试')
        player = current
      }
      if (player.banned_at) throw new GameError(403, '该账号已封禁')
      db.prepare('DELETE FROM player_sessions WHERE expires_at <= ? OR token_hash = ?')
        .run(now, cookieToken(req, ACCOUNT_COOKIE))
      db.prepare('INSERT INTO player_sessions (token_hash, account_id, expires_at) VALUES (?, ?, ?)')
        .run(hash(accountToken), player.id, now + ACCOUNT_MS)
      return { id: player.id, username: player.username, name: player.name, role: player.role || 'player', hasAvatar: Boolean(player.avatar) }
    })()
    res.cookie(ACCOUNT_COOKIE, accountToken, { ...cookieOptions(req), maxAge: ACCOUNT_MS })
    res.status(register ? 201 : 200).json({ account: user })
  }

  app.get('/api/player/session', (req, res) => {
    const user = account(req)
    res.json({ account: user })
  })
  app.post('/api/player/register', (req, res, next) => authenticate(req, res, true).catch(next))
  app.post('/api/player/login', (req, res, next) => authenticate(req, res, false).catch(next))
  app.post('/api/player/logout', (req, res) => {
    const user = account(req)
    db.prepare('DELETE FROM player_sessions WHERE token_hash = ?').run(cookieToken(req, ACCOUNT_COOKIE))
    if (user) onSessionRevoked(user.id)
    res.clearCookie(ACCOUNT_COOKIE, cookieOptions(req))
    res.json({ ok: true })
  })
  app.post('/api/player/guest', (_req, res) => res.status(410).json({ error: '请注册或登录后游玩' }))
  app.put('/api/player/profile', (req, res) => {
    const user = requireAccount(req)
    const existing = findUser.get(user.username)
    const name = req.body?.name === undefined ? user.name : nameOf(req.body.name)
    const username = req.body?.username === undefined ? user.username : usernameOf(req.body.username)
    if (username !== user.username && findUser.get(username)) throw new GameError(409, '该用户名已被使用')
    const avatar = req.body?.avatar === undefined ? existing.avatar : imageValue(req.body.avatar)
    const background = req.body?.background === undefined ? existing.background : imageValue(req.body.background)
    db.prepare('UPDATE player_accounts SET name = ?, username = ?, avatar = ?, background = ? WHERE id = ?')
      .run(name, username, avatar, background, user.id)
    res.json({ account: { ...user, name, username, hasAvatar: Boolean(avatar) } })
  })

  app.put('/api/player/password', (req, res, next) => {
    async function change() {
      const user = requireAccount(req)
      checkAttempts(req)
      if (activePasswordChecks >= 4) throw new GameError(429, '请求较多，请稍后重试')
      const entered = passwordOf(req.body?.currentPassword)
      const newPassword = passwordOf(req.body?.newPassword)
      const row = findUser.get(user.username)
      const salt = randomBytes(16).toString('hex')
      activePasswordChecks += 1
      let key
      try {
        const currentKey = await passwordKey(entered, row.salt)
        if (!timingSafeEqual(currentKey, Buffer.from(row.password_hash, 'hex'))) throw new GameError(403, '当前密码不正确')
        key = await passwordKey(newPassword, salt)
      } finally {
        activePasswordChecks -= 1
      }
      db.transaction(() => {
        const update = db.prepare(`
          UPDATE player_accounts SET salt = ?, password_hash = ?
          WHERE id = ? AND password_hash = ? AND banned_at IS NULL
        `).run(salt, key.toString('hex'), user.id, row.password_hash)
        if (!update.changes) throw new GameError(409, '账号状态已更新，请重试')
        db.prepare('DELETE FROM player_sessions WHERE account_id = ? AND token_hash != ?')
          .run(user.id, cookieToken(req, ACCOUNT_COOKIE))
      })()
      onSessionRevoked(user.id)
      res.json({ ok: true })
    }
    change().catch(next)
  })

  app.get('/api/player/people/:username', (req, res) => {
    const user = findUser.get(usernameOf(req.params.username))
    if (!user || user.banned_at) throw new GameError(404, '玩家不存在')
    const stats = db.prepare(`
      SELECT COUNT(*) AS games, COALESCE(SUM(r.status = 'ended'), 0) AS completed,
             COALESCE(SUM(r.host_id = v.account_id), 0) AS hosted
      FROM player_visits v JOIN rooms r ON r.id = v.room_id WHERE v.account_id = ?
    `).get(user.id)
    const played = db.prepare(`
      SELECT p.id, p.title, 1 AS games, e.experienced_at AS lastPlayed
      FROM puzzle_experiences e JOIN puzzles p ON p.id = e.puzzle_id
      WHERE e.account_id = ? ORDER BY lastPlayed DESC LIMIT 50
    `).all(user.id)
    res.json({ id: user.id, username: user.username, name: user.name, hasAvatar: Boolean(user.avatar),
      hasBackground: Boolean(user.background), stats, played })
  })
  app.get('/api/player/people/:id/:image', (req, res) => {
    const field = req.params.image
    if (field !== 'avatar' && field !== 'background') throw new GameError(404, '图片不存在')
    const row = db.prepare('SELECT ' + field + ' FROM player_accounts WHERE id = ? AND banned_at IS NULL').get(req.params.id)
    sendImage(res, row?.[field])
  })
  app.get('/api/player/library', (req, res) => {
    const { id } = requireAccount(req)
    const favoriteIds = db.prepare('SELECT puzzle_id FROM player_favorites WHERE account_id = ? ORDER BY saved_at DESC')
      .all(id).map((row) => row.puzzle_id)
    const history = db.prepare(`
      SELECT r.code, r.name, r.status, COALESCE(json_extract(r.puzzle_snapshot, '$.title'), p.title) AS puzzleTitle,
             v.visited_at AS visitedAt,
             r.host_id = v.account_id AS hosted
      FROM player_visits v JOIN rooms r ON r.id = v.room_id
      LEFT JOIN puzzles p ON p.id = r.current_puzzle_id
      WHERE v.account_id = ? ORDER BY v.visited_at DESC LIMIT 50
    `).all(id)
    res.json({ favoriteIds, history })
  })
  app.put('/api/player/favorites/:id', (req, res) => {
    const { id } = requireAccount(req)
    const puzzleId = Number(req.params.id)
    if (!Number.isSafeInteger(puzzleId) || !db.prepare('SELECT 1 FROM puzzles WHERE id = ? AND archived = 0').get(puzzleId)) {
      throw new GameError(404, '汤面不存在')
    }
    if (req.body?.saved === true) {
      db.prepare('INSERT OR IGNORE INTO player_favorites VALUES (?, ?, ?)').run(id, puzzleId, Date.now())
    } else if (req.body?.saved === false) {
      db.prepare('DELETE FROM player_favorites WHERE account_id = ? AND puzzle_id = ?').run(id, puzzleId)
    } else {
      throw new GameError(400, '收藏状态无效')
    }
    res.json({ saved: req.body.saved })
  })

  const visit = db.prepare(`
    INSERT INTO player_visits (account_id, room_id, visited_at)
    SELECT ?, id, ? FROM rooms WHERE code = ?
    ON CONFLICT(account_id, room_id) DO UPDATE SET visited_at = excluded.visited_at
  `)
  return {
    account,
    requireAccount,
    visit(identity, code) {
      if (identity.username) visit.run(identity.id, Date.now(), code.toUpperCase())
    },
  }
}
