import fs from 'node:fs'
import path from 'node:path'
import express from 'express'
import { createPuzzle, deletePuzzle, getPuzzleById, listPuzzles, markPuzzlePlayed, updatePuzzle } from './db.js'
import { GameError } from './game.js'
import { requireAdmin } from './auth.js'
import { registerPlayerRoutes } from './playerAuth.js'
import { createRoomAccess, roomPin } from './roomAccess.js'
import { registerSocialRoutes } from './social.js'
import { imageValue, sendCover } from './media.js'
import { registerSubmissionRoutes } from './submissions.js'

function textField(value, label, max) {
  if (typeof value !== 'string') throw new GameError(400, `${label}格式不正确`)
  const cleaned = value.trim()
  if (!cleaned) throw new GameError(400, `${label}不能为空`)
  if (Array.from(cleaned).length > max) throw new GameError(400, `${label}不能超过 ${max} 个字`)
  return cleaned
}

function puzzlePayload(body) {
  if (!body || typeof body !== 'object') throw new GameError(400, '提交内容为空')
  const title = textField(body.title, '标题', 80)
  const surface = textField(body.surface, '汤面', 600)
  const bottom = textField(body.bottom, '汤底', 4000)
  const points = body.keyPoints ?? []
  if (!Array.isArray(points)) throw new GameError(400, '关键点必须为列表')
  if (points.length > 20) throw new GameError(400, '关键点最多 20 条')
  const keyPoints = [
    ...new Set(
      points
        .map((item) => (typeof item === 'string' ? item.trim() : ''))
        .filter(Boolean)
        .map((item) => {
          if (Array.from(item).length > 120) throw new GameError(400, '单条关键点不能超过 120 个字')
          return item
        }),
    ),
  ]
  return { title, surface, bottom, keyPoints, cover: body.cover === undefined ? undefined : imageValue(body.cover) }
}

export function createApp({ db, game, logger, adminAuth, webDist, trustProxy = false }) {
  const app = express()
  app.disable('x-powered-by')
  app.set('trust proxy', trustProxy)
  app.use((req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Referrer-Policy', 'same-origin')
    res.setHeader('X-Frame-Options', 'DENY')
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'",
    )
    next()
  })
  const json = express.json({ limit: '64kb' })
  const uploadJson = express.json({ limit: '2mb' })
  app.use((req, res, next) => (
    /^\/api\/(?:player\/profile|admin\/puzzles(?:\/\d+)?|player\/submissions)$/.test(req.path) ? uploadJson : json
  )(req, res, next))

  app.use('/api', (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store')
    const origin = req.get('origin')
    if (!['GET', 'HEAD', 'OPTIONS'].includes(req.method) && origin) {
      let originHost
      try { originHost = new URL(origin).host } catch { /* Invalid origins are rejected below. */ }
      if (!originHost || originHost !== req.get('host')) {
        res.status(403).json({ error: '请从本站发起请求' })
        return
      }
    }
    next()
  })

  const players = registerPlayerRoutes(app, db, (id) => game.revalidateSessions(id))
  const access = createRoomAccess(db)
  const markSolution = (player, snapshot) => {
    if (snapshot.puzzle?.bottom) markPuzzlePlayed(db, player.id, snapshot.puzzle.id, snapshot.room.id)
  }
  registerSocialRoutes(app, db, players, access)

  app.get('/api/puzzles/:id', (req, res) => {
    const puzzle = getPuzzleById(db, Number(req.params.id))
    if (!puzzle || puzzle.archived) throw new GameError(404, '汤面不存在')
    const player = players.account(req)
    res.json({
      id: puzzle.id, title: puzzle.title, surface: puzzle.surface, hasCover: puzzle.hasCover,
      source: puzzle.authorId ? 'user' : 'system', uploader: puzzle.uploader,
      played: Boolean(player && access.playedIds(player).includes(puzzle.id))
    })
  })

  app.get('/api/puzzles/:id/cover', (req, res, next) => {
    const row = db.prepare('SELECT cover FROM puzzles WHERE id = ? AND archived = 0').get(Number(req.params.id))
    sendCover(res, row?.cover, req.query.size).catch(next)
  })

  app.get('/api/health', (req, res) => {
    res.json({ ok: true, aiConfigured: game.aiConfigured, time: new Date().toISOString() })
  })

  app.get('/api/lobby', (req, res, next) => {
    try {
      const player = players.account(req)
      res.json({ ...game.getLobby(), playedIds: player ? access.playedIds(player) : [] })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms', (req, res, next) => {
    try {
      const player = players.requireAccount(req)
      const { puzzleId, roomName, judgeMode, pin } = req.body || {}
      const puzzle = getPuzzleById(db, Number(puzzleId))
      if (!puzzle || puzzle.archived) throw new GameError(404, '请选择一条可用的汤面')
      const mode = access.beforeCreate(player, puzzle, judgeMode)
      const state = game.createRoom({ puzzleId, nickname: player.name, sessionId: player.id, roomName, judgeMode: mode, ...roomPin(pin) })
      players.visit(player, state.room.code)
      res.status(201).json(state)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms/:code/access', (req, res) => {
    const player = players.requireAccount(req)
    access.unlock(req.params.code, player, req.body?.pin, req.ip)
    res.json({ ok: true })
  })

  app.use('/api/rooms/:code', (req, res, next) => {
    access.check(req.params.code, players.requireAccount(req))
    next()
  })

  app.post('/api/rooms/:code/stories', (req, res) => {
    const player = players.requireAccount(req)
    res.status(202).json(game.submitStory(req.params.code, player, req.body?.story))
  })

  app.put('/api/rooms/:code/stories/:id', (req, res) => {
    const player = players.requireAccount(req)
    game.reviewStory(req.params.code, player, Number(req.params.id), req.body?.completion, req.body?.accepted)
    res.json({ ok: true })
  })

  app.post('/api/rooms/:code/hints', (req, res) => {
    game.publishClue(req.params.code, players.requireAccount(req), req.body?.text)
    res.status(201).json({ ok: true })
  })

  app.post('/api/rooms/:code/key-points/:index', (req, res) => {
    game.publishPoint(req.params.code, players.requireAccount(req), Number(req.params.index))
    res.json({ ok: true })
  })

  app.get('/api/rooms/:code', (req, res, next) => {
    try {
      const player = players.requireAccount(req)
      const snapshot = game.getSnapshot(req.params.code, player.id)
      markSolution(player, snapshot)
      res.json(snapshot)
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/rooms/:code/events', (req, res, next) => {
    try {
      const player = players.requireAccount(req)
      const code = req.params.code
      const current = game.getSnapshot(code, player.id)
      if (current.phase === 'playing') players.visit(player, code)
      game.subscribe(req, res, code, player.id, player.name, {
        authorized: () => {
          try {
            const connected = players.requireAccount(req)
            return connected.id === player.id && Boolean(access.check(code, connected))
          } catch { return false }
        },
        onSnapshot: (snapshot) => markSolution(player, snapshot),
      })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms/:code/presence', (req, res, next) => {
    try {
      const player = players.requireAccount(req)
      const state = game.heartbeat(req.params.code, player.id, player.name)
      res.json(state)
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms/:code/leave', (req, res, next) => {
    try {
      const { id: sessionId } = players.requireAccount(req)
      res.json(game.leave(req.params.code, sessionId))
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms/:code/questions', (req, res, next) => {
    try {
      const { id: sessionId, name: nickname } = players.requireAccount(req)
      const { question } = req.body || {}
      res.status(202).json(game.ask(req.params.code, { sessionId, nickname, question }))
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms/:code/questions/:id/answer', (req, res) => {
    const player = players.requireAccount(req)
    const { answer } = req.body || {}
    res.json(game.answerByHost(req.params.code, player.id, Number(req.params.id), answer))
  })

  app.post('/api/rooms/:code/clues', async (req, res, next) => {
    try {
      const { id: sessionId, name: nickname } = players.requireAccount(req)
      res.status(201).json(await game.addClue(req.params.code, { sessionId, nickname }))
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms/:code/end', (req, res, next) => {
    try {
      const { id: sessionId } = players.requireAccount(req)
      res.json(game.endRoundByHost(req.params.code, sessionId))
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms/:code/members/:memberId/mute', (req, res, next) => {
    try {
      const { id: sessionId } = players.requireAccount(req)
      const { muted } = req.body || {}
      res.json(
        game.muteMember(req.params.code, {
          sessionId,
          memberId: req.params.memberId,
          muted: muted !== false,
        }),
      )
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/rooms/:code/members/:memberId/remove', (req, res, next) => {
    try {
      const { id: sessionId } = players.requireAccount(req)
      res.json(game.removeMember(req.params.code, { sessionId, memberId: req.params.memberId }))
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/login', (req, res) => {
    const result = adminAuth.login(req.body?.password, req.ip)
    if (!result.ok) {
      res.status(result.status).json({ error: result.message })
      return
    }
    adminAuth.setCookie(res, result.token)
    res.json({ ok: true })
  })

  app.post('/api/admin/logout', (req, res) => {
    adminAuth.logout(req)
    adminAuth.clearCookie(res)
    res.json({ ok: true })
  })

  app.get('/api/admin/session', (req, res) => {
    res.json({ authenticated: players.account(req)?.role === 'admin' || adminAuth.isAuthenticated(req) })
  })

  const legacyAdmin = requireAdmin(adminAuth)
  const adminOnly = (req, res, next) => {
    if (players.account(req)?.role === 'admin') next()
    else legacyAdmin(req, res, next)
  }

  registerSubmissionRoutes(app, db, players, adminOnly, puzzlePayload)

  app.get('/api/admin/users', adminOnly, (req, res) => {
    const query = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 40) : ''
    res.json({ users: db.prepare(`
      SELECT id, username, name, role, banned_at AS bannedAt, created_at AS createdAt
      FROM player_accounts WHERE instr(username, ?) > 0 OR instr(name, ?) > 0
      ORDER BY created_at DESC LIMIT 100
    `).all(query.toLowerCase(), query) })
  })

  app.put('/api/admin/users/:id', adminOnly, (req, res) => {
    const banned = req.body?.banned
    if (typeof banned !== 'boolean') throw new GameError(400, '封禁状态无效')
    const id = req.params.id
    const current = db.prepare('SELECT role FROM player_accounts WHERE id = ?').get(id)
    if (!current) throw new GameError(404, '账号不存在')
    if (current.role === 'admin') throw new GameError(403, '不能封禁管理员')
    db.transaction(() => {
      db.prepare('UPDATE player_accounts SET banned_at = ? WHERE id = ?').run(banned ? Date.now() : null, id)
      if (banned) db.prepare('DELETE FROM player_sessions WHERE account_id = ?').run(id)
    })()
    if (banned) game.disconnectIdentity(id)
    res.json({ ok: true })
  })

  app.get('/api/admin/overview', adminOnly, (req, res, next) => {
    try {
      res.json({
        ...game.getAdminOverview(),
        puzzles: listPuzzles(db),
      })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/puzzles', adminOnly, (req, res, next) => {
    try {
      res.status(201).json(createPuzzle(db, puzzlePayload(req.body)))
    } catch (error) {
      next(error)
    }
  })

  app.put('/api/admin/puzzles/:id', adminOnly, (req, res, next) => {
    try {
      const puzzle = updatePuzzle(db, Number(req.params.id), puzzlePayload(req.body))
      if (!puzzle) {
        res.status(404).json({ error: '汤面不存在' })
        return
      }
      res.json(puzzle)
    } catch (error) {
      next(error)
    }
  })

  app.delete('/api/admin/puzzles/:id', adminOnly, (req, res, next) => {
    try {
      const id = Number(req.params.id)
      const useCount = db
        .prepare('SELECT COUNT(*) AS count FROM rooms WHERE current_puzzle_id = ?')
        .get(id).count
      if (useCount > 0) {
        db.prepare('UPDATE puzzles SET archived = 1 WHERE id = ?').run(id)
        res.json({ ok: true, archived: true })
        return
      }
      if (!deletePuzzle(db, id)) {
        res.status(404).json({ error: '汤面不存在' })
        return
      }
      res.json({ ok: true })
    } catch (error) {
      next(error)
    }
  })

  app.post('/api/admin/rooms/:code/end', adminOnly, (req, res, next) => {
    try {
      res.json(game.endRound(req.params.code))
    } catch (error) {
      next(error)
    }
  })

  app.get('/api/admin/logs', adminOnly, (req, res) => {
    const requested = Number(req.query.limit || 200)
    const limit = Number.isFinite(requested) ? Math.min(500, Math.max(1, requested)) : 200
    res.json({ entries: logger.readAi(limit) })
  })

  if (fs.existsSync(path.join(webDist, 'index.html'))) {
    app.use(express.static(webDist, { index: false, maxAge: '7d', immutable: true }))
    app.get('*', (req, res) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: '接口不存在' })
        return
      }
      res.setHeader('Cache-Control', 'no-cache')
      res.sendFile(path.join(webDist, 'index.html'))
    })
  } else {
    app.get('/', (req, res) => {
      res
        .status(503)
        .type('text')
        .send('前端尚未构建。请运行 npm run build，或在开发时使用 npm run dev:web。')
    })
  }

  app.use((req, res) => {
    res.status(404).json({ error: '资源不存在' })
  })

  app.use((error, req, res, next) => {
    if (res.headersSent) {
      next(error)
      return
    }
    if (error instanceof GameError) {
      res.status(error.status).json({ error: error.message })
      return
    }
    if (error.status === 413) {
      res.status(413).json({ error: '上传内容过大' })
      return
    }
    if (error instanceof SyntaxError && 'body' in error) {
      res.status(400).json({ error: '请求内容不是合法 JSON' })
      return
    }
    console.error(error)
    res.status(500).json({ error: '服务器内部错误' })
  })

  return app
}
