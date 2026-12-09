import { createPuzzle } from './db.js'
import { GameError } from './game.js'
import { sendImage } from './media.js'

function idOf(value) {
  const id = Number(value)
  if (!Number.isSafeInteger(id) || id < 1) throw new GameError(404, '记录不存在')
  return id
}

export function registerSubmissionRoutes(app, db, players, adminOnly, puzzlePayload) {
  app.get('/api/player/submissions', (req, res) => {
    const player = players.requireAccount(req)
    res.json({ submissions: db.prepare(`
      SELECT id, title, status, review_note AS reviewNote, puzzle_id AS puzzleId,
             created_at AS createdAt, reviewed_at AS reviewedAt
      FROM puzzle_submissions WHERE author_id = ? ORDER BY id DESC
    `).all(player.id) })
  })

  app.post('/api/player/submissions', (req, res) => {
    const player = players.requireAccount(req)
    const puzzle = puzzlePayload(req.body)
    const id = db.transaction(() => {
      const pending = db.prepare("SELECT COUNT(*) AS count FROM puzzle_submissions WHERE author_id = ? AND status = 'pending'").get(player.id)
      if (pending.count >= 10) throw new GameError(409, '待审投稿已达 10 条，请等待审核')
      return db.prepare(`
        INSERT INTO puzzle_submissions (author_id, title, surface, bottom, key_points, cover, created_at)
        VALUES (?, ?, ?, ?, ?, ?, ?)
      `).run(player.id, puzzle.title, puzzle.surface, puzzle.bottom, JSON.stringify(puzzle.keyPoints), puzzle.cover ?? null, Date.now()).lastInsertRowid
    })()
    res.status(201).json({ id: Number(id), status: 'pending' })
  })

  app.get('/api/admin/submissions', adminOnly, (req, res) => {
    const status = req.query.status
    if (!['pending', 'approved', 'rejected'].includes(status)) throw new GameError(400, '请选择审核状态')
    const offset = Number(req.query.offset ?? 0)
    if (!Number.isSafeInteger(offset) || offset < 0) throw new GameError(400, '分页无效')
    const rows = db.prepare(`
      SELECT s.id, s.title, s.surface, s.bottom, s.key_points AS keyPoints, s.cover IS NOT NULL AS hasCover,
             s.status, s.created_at AS createdAt, s.reviewed_at AS reviewedAt, s.review_note AS reviewNote,
             s.puzzle_id AS puzzleId, a.username, a.name
      FROM puzzle_submissions s JOIN player_accounts a ON a.id = s.author_id
      WHERE s.status = ? ORDER BY CASE WHEN s.status = 'pending' THEN s.id ELSE -s.id END LIMIT 26 OFFSET ?
    `).all(status, offset)
    res.json({ submissions: rows.slice(0, 25).map((row) => ({ ...row, keyPoints: JSON.parse(row.keyPoints) })), hasMore: rows.length > 25 })
  })

  app.get('/api/admin/submissions/:id/cover', adminOnly, (req, res) => {
    const row = db.prepare('SELECT cover FROM puzzle_submissions WHERE id = ?').get(idOf(req.params.id))
    sendImage(res, row?.cover)
  })

  app.put('/api/admin/submissions/:id', adminOnly, (req, res) => {
    const id = idOf(req.params.id)
    const status = req.body?.status
    const note = typeof req.body?.note === 'string' ? req.body.note.trim() : ''
    if (!['approved', 'rejected'].includes(status) || Array.from(note).length > 500 || (status === 'rejected' && !note)) {
      throw new GameError(400, '驳回请填写原因，审核备注最多 500 字')
    }
    const result = db.transaction(() => {
      const row = db.prepare('SELECT * FROM puzzle_submissions WHERE id = ?').get(id)
      if (!row) throw new GameError(404, '投稿不存在')
      if (row.status !== 'pending') throw new GameError(409, '这条投稿已审核')
      const now = Date.now()
      const puzzle = status === 'approved' ? createPuzzle(db, {
        title: row.title, surface: row.surface, bottom: row.bottom, keyPoints: JSON.parse(row.key_points),
        cover: row.cover, authorId: row.author_id,
      }) : null
      db.prepare(`
        UPDATE puzzle_submissions SET status = ?, reviewer_id = ?, review_note = ?, puzzle_id = ?, reviewed_at = ? WHERE id = ?
      `).run(status, players.account(req)?.id ?? null, note || null, puzzle?.id ?? null, now, id)
      db.prepare(`
        INSERT INTO system_notices (account_id, submission_id, title, body, created_at) VALUES (?, ?, ?, ?, ?)
      `).run(row.author_id, id, status === 'approved' ? '投稿已通过' : '投稿未通过',
        '《' + row.title + '》' + (status === 'approved' ? '已在汤面库发布。' : '未通过审核。') + (note ? ' ' + note : ''), now)
      return { status, puzzleId: puzzle?.id ?? null }
    })()
    res.json(result)
  })

  app.get('/api/player/notices', (req, res) => {
    const player = players.requireAccount(req)
    const before = idOf(req.query.before ?? Number.MAX_SAFE_INTEGER)
    const rows = db.prepare(`
      SELECT id, title, body, created_at AS createdAt, read_at AS readAt
      FROM system_notices WHERE account_id = ? AND id < ? ORDER BY id DESC LIMIT 31
    `).all(player.id, before)
    const { unread } = db.prepare('SELECT COUNT(*) AS unread FROM system_notices WHERE account_id = ? AND read_at IS NULL').get(player.id)
    res.json({ notices: rows.slice(0, 30), unread, hasMore: rows.length > 30 })
  })

  app.put('/api/player/notices/read', (req, res) => {
    const player = players.requireAccount(req)
    const through = idOf(req.body?.through)
    db.prepare('UPDATE system_notices SET read_at = ? WHERE account_id = ? AND id <= ? AND read_at IS NULL')
      .run(Date.now(), player.id, through)
    res.json({ ok: true })
  })
}