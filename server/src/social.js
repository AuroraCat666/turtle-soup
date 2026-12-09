import { GameError } from './game.js'

export function registerSocialRoutes(app, db, players, access) {
  const byName = db.prepare('SELECT id FROM player_accounts WHERE username = ? AND banned_at IS NULL')
  const byId = db.prepare('SELECT id FROM player_accounts WHERE id = ? AND banned_at IS NULL')
  const relationship = db.prepare('SELECT * FROM friendships WHERE first_id = ? AND second_id = ?')
  const pair = (a, b) => [a, b].sort()

  function friendship(user, other, accepted = true) {
    if (user.id === other || !byId.get(other)) throw new GameError(404, '找不到该玩家')
    const ids = pair(user.id, other)
    const row = relationship.get(...ids)
    if (!row || (accepted && !row.accepted)) throw new GameError(403, '对方尚未成为好友')
    return { ids, row }
  }

  app.get('/api/social/friends', (req, res) => {
    const { id } = players.requireAccount(req)
    const friends = db.prepare(`
      SELECT a.id, a.username, a.name, a.avatar IS NOT NULL AS hasAvatar, f.accepted,
             f.requested_by AS requestedBy,
             (SELECT COUNT(*) FROM direct_messages d WHERE d.first_id = f.first_id AND d.second_id = f.second_id
                AND d.sender_id = a.id AND d.read_at IS NULL) AS unread
      FROM friendships f JOIN player_accounts a ON a.id = CASE WHEN f.first_id = ? THEN f.second_id ELSE f.first_id END
      WHERE (f.first_id = ? OR f.second_id = ?) AND a.banned_at IS NULL
      ORDER BY f.accepted DESC, a.username
    `).all(id, id, id)
    res.json({ friends })
  })

  app.post('/api/social/friends', (req, res) => {
    const { id } = players.requireAccount(req)
    const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : ''
    const other = byName.get(username)
    if (!other || other.id === id) throw new GameError(404, '找不到可添加的玩家')
    const ids = pair(id, other.id)
    const added = db.prepare('INSERT OR IGNORE INTO friendships (first_id, second_id, requested_by) VALUES (?, ?, ?)').run(...ids, id)
    if (!added.changes) throw new GameError(409, '已有好友关系或待处理申请')
    res.status(201).json({ ok: true })
  })

  app.put('/api/social/friends/:id', (req, res) => {
    const user = players.requireAccount(req)
    const { ids, row } = friendship(user, req.params.id, false)
    if (req.body?.action === 'accept' && !row.accepted && row.requested_by !== user.id) {
      db.prepare('UPDATE friendships SET accepted = 1 WHERE first_id = ? AND second_id = ?').run(...ids)
    } else if (req.body?.action === 'remove') {
      db.prepare('DELETE FROM friendships WHERE first_id = ? AND second_id = ?').run(...ids)
    } else throw new GameError(409, '该好友申请无法处理')
    res.json({ ok: true })
  })

  app.get('/api/social/chat/:id', (req, res) => {
    const user = players.requireAccount(req)
    const { ids } = friendship(user, req.params.id)
    const before = Number(req.query.before ?? Number.MAX_SAFE_INTEGER)
    if (!Number.isSafeInteger(before) || before < 1) throw new GameError(400, '分页无效')
    const result = db.transaction(() => {
      const rows = db.prepare(`
        SELECT id, sender_id AS senderId, body, created_at AS createdAt FROM direct_messages
        WHERE first_id = ? AND second_id = ? AND id < ? ORDER BY id DESC LIMIT 51
      `).all(...ids, before)
      const messages = rows.slice(0, 50).reverse()
      if (messages.length) db.prepare(`
        UPDATE direct_messages SET read_at = ? WHERE first_id = ? AND second_id = ? AND sender_id != ?
          AND id BETWEEN ? AND ? AND read_at IS NULL
      `).run(Date.now(), ...ids, user.id, messages[0].id, messages.at(-1).id)
      return { messages, hasMore: rows.length > 50 }
    })()
    res.json(result)
  })

  app.post('/api/social/chat/:id', (req, res) => {
    const user = players.requireAccount(req)
    const { ids } = friendship(user, req.params.id)
    const body = typeof req.body?.body === 'string' ? req.body.body.trim() : ''
    if (!body || [...body].length > 1000) throw new GameError(400, '消息须为 1–1000 个字')
    const createdAt = Date.now()
    const inserted = db.prepare(`
      INSERT INTO direct_messages (first_id, second_id, sender_id, body, created_at) VALUES (?, ?, ?, ?, ?)
    `).run(...ids, user.id, body, createdAt)
    res.status(201).json({ id: Number(inserted.lastInsertRowid), senderId: user.id, body, createdAt })
  })

  app.post('/api/social/invites', (req, res) => {
    const user = players.requireAccount(req)
    const recipient = req.body?.recipientId
    if (typeof recipient !== 'string') throw new GameError(400, '请选择好友')
    friendship(user, recipient)
    const room = access.check(req.body?.code, user)
    if (room.status !== 'playing') throw new GameError(409, '房间已关闭')
    access.assertEligible(room, { id: recipient })
    const existing = db.prepare(`
      SELECT 1 FROM room_invites WHERE room_id = ? AND sender_id = ? AND recipient_id = ? AND status = 'pending'
    `).get(room.id, user.id, recipient)
    if (existing) throw new GameError(409, '这条邀请尚未处理')
    db.prepare('INSERT INTO room_invites (room_id, sender_id, recipient_id, created_at) VALUES (?, ?, ?, ?)')
      .run(room.id, user.id, recipient, Date.now())
    res.status(201).json({ ok: true })
  })

  app.get('/api/social/notices', (req, res) => {
    const { id } = players.requireAccount(req)
    const notices = db.prepare(`
      SELECT i.id, i.status, r.code, r.name AS roomName, a.name AS playerName, i.recipient_id = ? AS incoming
      FROM room_invites i JOIN rooms r ON r.id = i.room_id
      JOIN player_accounts a ON a.id = CASE WHEN i.recipient_id = ? THEN i.sender_id ELSE i.recipient_id END
      WHERE (i.recipient_id = ? AND i.status = 'pending' AND r.status = 'playing' AND a.banned_at IS NULL)
         OR (i.sender_id = ? AND i.status IN ('accepted', 'declined') AND i.seen_at IS NULL)
      ORDER BY i.id DESC LIMIT 20
    `).all(id, id, id, id)
    res.json({ notices })
  })

  app.put('/api/social/invites/:id', (req, res) => {
    const user = players.requireAccount(req)
    const id = Number(req.params.id)
    if (!Number.isSafeInteger(id)) throw new GameError(404, '邀请不存在')
    const invite = db.prepare(`
      SELECT i.*, r.code, r.status AS roomStatus FROM room_invites i JOIN rooms r ON r.id = i.room_id WHERE i.id = ?
    `).get(id)
    if (!invite) throw new GameError(404, '邀请不存在')
    const action = req.body?.action
    if (action === 'seen' && invite.sender_id === user.id && ['accepted', 'declined'].includes(invite.status)) {
      db.prepare('UPDATE room_invites SET seen_at = ? WHERE id = ?').run(Date.now(), id)
    } else if (['accepted', 'declined'].includes(action) && invite.recipient_id === user.id && invite.status === 'pending') {
      if (action === 'accepted' && invite.roomStatus !== 'playing') throw new GameError(409, '房间已关闭')
      if (action === 'accepted') {
        friendship(user, invite.sender_id)
        access.assertEligible(access.room(invite.code), user)
      }
      db.transaction(() => {
        db.prepare('UPDATE room_invites SET status = ? WHERE id = ?').run(action, id)
        if (action === 'accepted') access.grant(invite.room_id, user.id)
      })()
    } else throw new GameError(409, '邀请已处理或已失效')
    res.json({ code: invite.code })
  })
}