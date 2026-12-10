import { randomInt } from 'node:crypto'
import {
  createRoomRecord,
  getPuzzleById,
  getRoomByCode,
  listPuzzles,
  listRooms,
  markPuzzlePlayed,
} from './db.js'

const PRESENCE_TIMEOUT_MS = 30_000

export class GameError extends Error {
  constructor(status, message) {
    super(message)
    this.status = status
  }
}

const ANSWERS = new Set(['是', '不是', '是又不是', '无关', '关键'])
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'

function assertText(value, field, max) {
  if (typeof value !== 'string') throw new GameError(400, `${field}格式不正确`)
  const cleaned = value.trim().replace(/\s+/g, ' ')
  if (!cleaned) throw new GameError(400, `${field}不能为空`)
  if (Array.from(cleaned).length > max) throw new GameError(400, `${field}不能超过 ${max} 个字`)
  return cleaned
}

function cleanSessionId(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(value)) {
    throw new GameError(400, '会话已失效，请刷新页面')
  }
  return value
}

function cleanCode(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9]{4,12}$/.test(value)) {
    throw new GameError(404, '房间不存在')
  }
  return value.toUpperCase()
}

function newRoomCode() {
  let code = ''
  for (let index = 0; index < 6; index += 1) {
    code += CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]
  }
  return code
}

export class GameService {
  constructor({ db, judge, logger, aiConfigured = false }) {
    this.db = db
    this.judge = judge
    this.logger = logger
    this.aiConfigured = aiConfigured
    this.presence = new Map()
    this.clients = new Map()
    this.mutedMembers = new Map()
    this.removedMembers = new Map()
    this.clueRequests = new Set()
    this.storyRequests = new Set()
    this.awaitingHosts = new Set(db.prepare("SELECT code FROM rooms WHERE status = 'playing'").all().map((room) => room.code))
    this.startupDeadline = Date.now() + PRESENCE_TIMEOUT_MS

    this.presenceTimer = setInterval(() => this.#cleanupPresence(), 5000)
    this.presenceTimer.unref?.()
  }

  close() {
    clearInterval(this.presenceTimer)
    for (const roomClients of this.clients.values()) {
      for (const client of roomClients) client.res.end()
    }
    this.clients.clear()
  }

  getLobby() {
    const puzzles = listPuzzles(this.db)
    const rooms = listRooms(this.db, 100, 'playing')
      .map((room) => {
        const puzzle = this.#roomPuzzle(room)
        return {
          code: room.code,
          name: room.name,
          hostName: room.hostName,
          status: room.status,
          locked: room.locked,
          roundNo: room.roundNo,
          createdAt: room.createdAt,
          onlineCount: this.#onlineIds(room.code).length,
          puzzle: puzzle
            ? {
                id: puzzle.id,
                title: puzzle.title,
                hasCover: puzzle.hasCover,
                surface: puzzle.surface,
              }
            : null,
        }
      })

    const activeByPuzzle = new Map()
    for (const room of rooms) {
      if (!room.puzzle) continue
      activeByPuzzle.set(room.puzzle.id, (activeByPuzzle.get(room.puzzle.id) || 0) + 1)
    }

    return {
      puzzles: puzzles.map((puzzle) => ({
        id: puzzle.id,
        title: puzzle.title,
        hasCover: puzzle.hasCover,
        source: puzzle.authorId ? 'user' : 'system',
        uploader: puzzle.uploader,
        surface: puzzle.surface,
        activeRooms: activeByPuzzle.get(puzzle.id) || 0,
      })),
      rooms: rooms.map((room) => room.locked ? { ...room, puzzle: null } : room),
      stats: {
        activeRooms: rooms.length,
        onlinePlayers: new Set(
          [...this.presence.values()]
            .filter((item) => this.#isPresent(item))
            .map((item) => item.sessionId),
        ).size,
      },
      aiConfigured: this.aiConfigured,
      serverTime: new Date().toISOString(),
    }
  }

  createRoom({ puzzleId, nickname, sessionId, roomName, judgeMode, pinHash, pinSalt }) {
    const id = cleanSessionId(sessionId)
    const name = assertText(nickname, '昵称', 16)
    const puzzle = getPuzzleById(this.db, Number(puzzleId))
    if (!puzzle || puzzle.archived) throw new GameError(404, '请选择一条可用的汤面')
    const requestedName =
      typeof roomName === 'string' && roomName.trim()
        ? assertText(roomName, '房间名', 32)
        : `${name}的推理桌`

    let code = newRoomCode()
    for (let attempt = 0; attempt < 12 && getRoomByCode(this.db, code); attempt += 1) {
      code = newRoomCode()
    }
    if (getRoomByCode(this.db, code)) throw new GameError(503, '房间创建失败，请重试')

    const room = createRoomRecord(this.db, {
      code,
      name: requestedName,
      hostId: id,
      hostName: name,
      puzzle,
      pinHash,
      pinSalt,
      judgeMode: judgeMode === 'manual' || !this.aiConfigured ? 'manual' : 'ai',
    })
    this.#touchPresence(id, name, room.code)
    if (room.judgeMode === 'manual') markPuzzlePlayed(this.db, id, puzzle.id, room.id)
    return this.getSnapshot(room.code, id)
  }

  getSnapshot(code, viewerId = '') {
    const room = this.#requireRoom(code)
    if (viewerId) this.#assertNotRemoved(room.code, viewerId)
    const puzzleRow = this.#roomPuzzle(room)
    const messages = this.db
      .prepare(
        `SELECT id, player_name AS playerName, question, answer, is_key AS isKey, notice, status,
                created_at AS createdAt, answered_at AS answeredAt
         FROM messages
         WHERE room_id = ? AND round_no = ?
         ORDER BY id ASC`,
      )
      .all(room.id, room.roundNo)
      .map((message) => ({ ...message, isKey: Boolean(message.isKey) }))

    const stats = this.db
      .prepare(
        `SELECT
           COUNT(*) AS questionCount,
           COALESCE(SUM(CASE WHEN (answer = '关键' OR is_key = 1) AND status = 'answered' THEN 1 ELSE 0 END), 0) AS keyCount,
           COALESCE(SUM(CASE WHEN status = 'pending' THEN 1 ELSE 0 END), 0) AS pendingCount
         FROM messages
         WHERE room_id = ? AND round_no = ?`,
      )
      .get(room.id, room.roundNo)

    const clues = this.db
      .prepare(
        `SELECT id, content, author, question_count AS questionCount, created_at AS createdAt
         FROM clues
         WHERE room_id = ? AND round_no = ?
         ORDER BY id ASC`,
      )
      .all(room.id, room.roundNo)

    const reveals = new Set(this.db.prepare(`
      SELECT point_index AS point FROM room_reveals WHERE room_id = ? AND round_no = ?
    `).all(room.id, room.roundNo).map((row) => row.point))
    const canReview = room.judgeMode === 'manual' && room.hostId === viewerId && Boolean(viewerId)
    const submissions = viewerId ? this.db.prepare(`
      SELECT id, player_name AS playerName, story, completion, feedback, status, accepted, created_at AS createdAt
      FROM story_submissions WHERE room_id = ? AND round_no = ? AND (player_id = ? OR ?)
      ORDER BY id DESC LIMIT 25
    `).all(room.id, room.roundNo, viewerId, canReview ? 1 : 0) : []
    const onlineIds = this.#onlineIds(room.code)
    return {
      room: {
        id: room.id,
        code: room.code,
        name: room.name,
        status: room.status,
        roundNo: room.roundNo,
        hostName: room.hostName,
        aiEndRequested: room.aiEndRequested,
        judgeMode: room.judgeMode,
        hostLeft: room.hostLeft,
        locked: room.locked,
        createdAt: room.createdAt,
      },
      phase: !puzzleRow && room.status === 'playing' ? 'waiting' : room.status,
      puzzle: puzzleRow
        ? {
            id: puzzleRow.id,
            title: puzzleRow.title,
            surface: puzzleRow.surface,
            hasCover: puzzleRow.hasCover,
            bottom: room.status === 'ended' || (room.judgeMode === 'manual' && room.hostId === viewerId && viewerId)
              ? puzzleRow.bottom : null,
          }
        : null,
      messages,
      clues,
      submissions,
      keyPoints: (room.keyPoints ?? puzzleRow?.keyPoints ?? []).map((text, index) => reveals.has(index) ? text : null),
      hostKeyPoints: viewerId && room.hostId === viewerId ? room.keyPoints ?? puzzleRow?.keyPoints ?? [] : undefined,
      stats: {
        questionCount: Number(stats.questionCount),
        keyCount: Number(stats.keyCount),
        pendingCount: Number(stats.pendingCount),
      },
      onlineCount: onlineIds.length,
      viewer: {
        isHost: Boolean(viewerId) && room.hostId === viewerId,
        muted: Boolean(viewerId) && this.#isMuted(room.code, viewerId),
      },
      members:
        viewerId && room.hostId === viewerId
          ? this.#memberList(room)
          : undefined,
      aiConfigured: this.aiConfigured,
      serverTime: new Date().toISOString(),
    }
  }

  heartbeat(code, sessionId, nickname) {
    const room = this.#requireRoom(code)
    const id = cleanSessionId(sessionId)
    this.#assertNotRemoved(room.code, id)
    if (room.status === 'ended') return { onlineCount: 0 }
    const name = assertText(nickname, '昵称', 16)
    const changed = this.#touchPresence(id, name, room.code)
    if (changed) this.broadcast(room.code)
    return { onlineCount: this.#onlineIds(room.code).length }
  }

  leave(code, sessionId) {
    const room = this.#requireRoom(code)
    const id = cleanSessionId(sessionId)
    this.presence.delete(this.#presenceKey(room.code, id))
    if (room.hostId === id && room.status === 'playing') {
      this.#finishRoom(room, true)
    } else {
      this.broadcast(room.code)
    }
    return { ok: true }
  }

  muteMember(code, { sessionId, memberId, muted = true }) {
    const room = this.#requireRoom(code)
    const hostId = cleanSessionId(sessionId)
    this.#assertHost(room, hostId)
    const targetId = cleanSessionId(memberId)
    if (targetId === room.hostId) throw new GameError(400, '不能禁言房主')
    const target = this.presence.get(this.#presenceKey(room.code, targetId))
    if (!target || target.roomCode !== room.code) throw new GameError(404, '该成员已不在房间')

    const set = this.mutedMembers.get(room.code) || new Set()
    if (muted) set.add(targetId)
    else set.delete(targetId)
    this.mutedMembers.set(room.code, set)
    this.broadcast(room.code)
    return { ok: true, muted: Boolean(muted) }
  }

  removeMember(code, { sessionId, memberId }) {
    const room = this.#requireRoom(code)
    const hostId = cleanSessionId(sessionId)
    this.#assertHost(room, hostId)
    const targetId = cleanSessionId(memberId)
    if (targetId === room.hostId) throw new GameError(400, '不能移除房主')
    const target = this.presence.get(this.#presenceKey(room.code, targetId))
    if (!target || target.roomCode !== room.code) throw new GameError(404, '该成员已不在房间')

    const removed = this.removedMembers.get(room.code) || new Set()
    removed.add(targetId)
    this.removedMembers.set(room.code, removed)
    this.mutedMembers.get(room.code)?.delete(targetId)
    this.presence.delete(this.#presenceKey(room.code, targetId))
    this.#disconnectMember(room.code, targetId)
    this.broadcast(room.code)
    return { ok: true }
  }

  subscribe(req, res, code, sessionId, nickname, { authorized = () => true, onSnapshot = () => {} } = {}) {
    const room = this.#requireRoom(code)
    const id = cleanSessionId(sessionId)
    this.#assertNotRemoved(room.code, id)
    const name = assertText(nickname, '昵称', 16)
    if (room.status === 'playing') this.#touchPresence(id, name, room.code)

    res.status(200)
    res.set({
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders?.()
    res.setTimeout?.(0)

    if (!this.clients.has(room.code)) this.clients.set(room.code, new Set())
    const roomClients = this.clients.get(room.code)
    const client = { res, sessionId: id, authorized, onSnapshot }
    roomClients.add(client)
    this.broadcast(room.code)

    const ping = setInterval(() => {
      try {
        if (!client.authorized()) res.end()
        else res.write(': heartbeat\n\n')
      } catch {
        clearInterval(ping)
      }
    }, 15000)
    ping.unref?.()

    const cleanup = () => {
      clearInterval(ping)
      if (!roomClients.delete(client)) return
      if (!roomClients.size && this.clients.get(room.code) === roomClients) this.clients.delete(room.code)
      const presence = this.presence.get(this.#presenceKey(room.code, id))
      if (presence && !this.#hasConnection(room.code, id)) presence.lastSeen = Date.now()
    }
    res.once('close', cleanup)
    req.once('aborted', cleanup)
  }

  broadcast(code) {
    const roomClients = this.clients.get(code)
    if (!roomClients?.size) return
    for (const client of [...roomClients]) {
      try {
        if (!client.authorized()) {
          client.res.end()
          continue
        }
        const snapshot = this.getSnapshot(code, client.sessionId)
        client.onSnapshot(snapshot)
        this.#sendEvent(client.res, snapshot)
      } catch (error) {
        if (error instanceof GameError && error.status === 403) {
          client.res.end()
          continue
        }
        console.error('生成房间状态失败', error)
      }
    }
  }

  ask(code, { sessionId, nickname, question }) {
    const id = cleanSessionId(sessionId)
    const name = assertText(nickname, '昵称', 16)
    const cleaned = assertText(question, '问题', 100)
    const room = this.#requirePlayingRoom(code)
    this.#assertNotRemoved(room.code, id)
    if (room.judgeMode === 'ai' && !this.aiConfigured) throw new GameError(503, 'AI 裁判暂不可用')
    if (room.judgeMode === 'manual' && room.hostId === id) throw new GameError(403, '房主裁判请使用给出提示')
    if (this.#isMuted(room.code, id)) throw new GameError(403, '你已被房主禁言，暂时不能提问')
    const puzzle = this.#roomPuzzle(room)
    if (!puzzle) throw new GameError(409, '本局尚未开始')

    this.#touchPresence(id, name, room.code)
    const createdAt = new Date().toISOString()
    const result = this.db
      .prepare(
        `INSERT INTO messages
           (room_id, round_no, player_name, player_id, question, status, created_at)
         VALUES (?, ?, ?, ?, ?, 'pending', ?)`,
      )
      .run(room.id, room.roundNo, name, id, cleaned, createdAt)

    const messageId = Number(result.lastInsertRowid)
    if (room.judgeMode === 'manual') {
      this.broadcast(room.code)
      return { id: messageId, status: 'pending', createdAt, state: this.getSnapshot(room.code, id) }
    }

    const context = this.db
      .prepare(
        `SELECT question, answer, is_key AS isKey FROM messages
         WHERE room_id = ? AND round_no = ? AND status = 'answered'
         ORDER BY id DESC LIMIT 3`,
      )
      .all(room.id, room.roundNo)
      .reverse()
      .map((item) => ({
        question: item.question,
        answer: item.isKey && item.answer !== '关键' ? `${item.answer}（关键）` : item.answer,
      }))

    const progress = this.db
      .prepare(
        `SELECT question, answer, is_key AS isKey FROM messages
         WHERE room_id = ? AND round_no = ? AND status = 'answered'
           AND (answer = '是' OR answer = '关键' OR is_key = 1)
         ORDER BY id DESC LIMIT 30`,
      )
      .all(room.id, room.roundNo)
      .reverse()
      .map((item) => ({
        question: item.question,
        answer: item.isKey && item.answer !== '关键' ? `${item.answer}（关键）` : item.answer,
      }))

    this.broadcast(room.code)
    void this.#resolveQuestion({
      messageId,
      roomId: room.id,
      roomCode: room.code,
      roundNo: room.roundNo,
      puzzle,
      question: cleaned,
      context,
      progress,
    })

    return {
      id: messageId,
      status: 'pending',
      createdAt,
      state: this.getSnapshot(room.code, id),
    }
  }

  answerByHost(code, sessionId, messageId, answer) {
    const room = this.#requirePlayingRoom(code)
    this.#assertHost(room, cleanSessionId(sessionId))
    if (room.judgeMode !== 'manual') throw new GameError(409, '本局由 AI 判定')
    if (!Number.isSafeInteger(messageId) || !ANSWERS.has(answer)) {
      throw new GameError(400, '请选择有效的裁判答案')
    }
    const result = this.db.prepare(`
      UPDATE messages SET answer = ?, is_key = ?, status = 'answered', answered_at = ?
      WHERE id = ? AND room_id = ? AND round_no = ? AND status = 'pending'
    `).run(answer, answer === '关键' ? 1 : 0, new Date().toISOString(), messageId, room.id, room.roundNo)
    if (!result.changes) throw new GameError(409, '这条问题已判定或不存在')
    this.broadcast(room.code)
    return this.getSnapshot(room.code, sessionId)
  }

  publishClue(code, player, text) {
    const room = this.#requirePlayingRoom(code)
    this.#assertHost(room, player.id)
    if (room.judgeMode !== 'manual') throw new GameError(409, '本局使用 AI 提示')
    const content = assertText(text, '提示', 20)
    this.db.prepare(`
      INSERT INTO clues (room_id, round_no, content, question_count, created_at, author)
      VALUES (?, ?, ?, (SELECT COUNT(*) FROM messages WHERE room_id = ? AND round_no = ?), ?, ?)
    `).run(room.id, room.roundNo, content, room.id, room.roundNo, new Date().toISOString(), player.name)
    this.broadcast(room.code)
  }

  publishPoint(code, player, index) {
    const room = this.#requirePlayingRoom(code)
    this.#assertHost(room, player.id)
    const points = this.#roomPuzzle(room)?.keyPoints ?? []
    if (!Number.isInteger(index) || index < 0 || index >= points.length) throw new GameError(404, '关键点不存在')
    this.db.prepare('INSERT OR IGNORE INTO room_reveals VALUES (?, ?, ?)').run(room.id, room.roundNo, index)
    this.broadcast(room.code)
  }

  submitStory(code, player, value) {
    const room = this.#requirePlayingRoom(code)
    this.#assertNotRemoved(room.code, player.id)
    if (this.#isMuted(room.code, player.id)) throw new GameError(403, '你已被房主禁言')
    if (room.judgeMode === 'manual' && room.hostId === player.id) throw new GameError(403, '房主裁判不能提交推理')
    const story = assertText(value, '故事推理', 1200)
    if (room.judgeMode === 'ai' && !this.aiConfigured) throw new GameError(503, 'AI 裁判暂不可用')
    if (this.storyRequests.has(room.code)) throw new GameError(409, '裁判正在评审另一份推理')
    if (this.db.prepare(`
      SELECT 1 FROM story_submissions WHERE room_id = ? AND round_no = ? AND player_id = ? AND status = 'pending'
    `).get(room.id, room.roundNo, player.id)) throw new GameError(409, '还有一份推理等待判定')
    const result = this.db.prepare(`
      INSERT INTO story_submissions (room_id, round_no, player_id, player_name, story, created_at)
      VALUES (?, ?, ?, ?, ?, ?)
    `).run(room.id, room.roundNo, player.id, player.name, story, new Date().toISOString())
    const id = Number(result.lastInsertRowid)
    this.broadcast(room.code)
    if (room.judgeMode === 'ai') {
      const puzzle = this.#roomPuzzle(room)
      this.storyRequests.add(room.code)
      void this.#judgeSubmission(room, id, puzzle, story)
    }
    return { id }
  }

  reviewStory(code, player, id, completion, accepted) {
    const room = this.#requirePlayingRoom(code)
    this.#assertHost(room, player.id)
    if (room.judgeMode !== 'manual') throw new GameError(409, '本局由 AI 判定')
    if (!Number.isInteger(completion) || completion < 0 || completion > 100 || typeof accepted !== 'boolean') {
      throw new GameError(400, '完成度须为 0–100 的整数')
    }
    this.#recordStoryReview(room, id, completion, accepted)
  }

  #recordStoryReview(room, id, completion, accepted) {
    this.db.transaction(() => {
      const updated = this.db.prepare(`
        UPDATE story_submissions SET status = 'reviewed', completion = ?, accepted = ?
        WHERE room_id = ? AND round_no = ? AND id = ? AND status = 'pending'
      `).run(completion, accepted ? 1 : 0, room.id, room.roundNo, id)
      if (!updated.changes) throw new GameError(409, '推理已经处理或不存在')
      if (accepted) this.#finishRoom(room)
    })()
    if (!accepted) this.broadcast(room.code)
  }

  async #judgeSubmission(room, id, puzzle, story) {
    try {
      const result = await this.judge.evaluateStory({ puzzle, story })
      this.#recordStoryReview(room, id, result.completion, result.end && result.completion >= 90)
    } catch {
      const updated = this.db.prepare(`
        UPDATE story_submissions SET status = 'cancelled', feedback = '判定未完成，请重新提交'
        WHERE id = ? AND status = 'pending'
      `).run(id)
      if (updated.changes) this.broadcast(room.code)
    } finally {
      this.storyRequests.delete(room.code)
    }
  }

  revalidateSessions(id) {
    for (const clients of this.clients.values()) {
      for (const client of clients) if (client.sessionId === id && !client.authorized()) client.res.end()
    }
  }

  disconnectIdentity(id, closeRooms = true) {
    for (const [code, clients] of this.clients) {
      for (const client of [...clients]) if (client.sessionId === id) client.res.end()
      if (closeRooms) this.leave(code, id)
    }
  }

  async addClue(code, { sessionId, nickname }) {
    const id = cleanSessionId(sessionId)
    const name = assertText(nickname, '昵称', 16)
    const room = this.#requirePlayingRoom(code)
    this.#assertNotRemoved(room.code, id)
    if (room.judgeMode !== 'ai' || !this.aiConfigured) throw new GameError(409, '本局没有 AI 线索')
    const puzzle = this.#roomPuzzle(room)
    if (!puzzle) throw new GameError(409, '本局尚未开始')
    if (this.clueRequests.has(room.code)) throw new GameError(409, '裁判正在为本局整理线索')
    this.#touchPresence(id, name, room.code)
    this.clueRequests.add(room.code)
    try {
      return await this.#generateClue(room, puzzle)
    } finally {
      this.clueRequests.delete(room.code)
    }
  }

  async #generateClue(room, puzzle) {
    const context = this.db
      .prepare(
        `SELECT question, answer FROM messages
         WHERE room_id = ? AND round_no = ? AND status = 'answered'
         ORDER BY id DESC LIMIT 15`,
      )
      .all(room.id, room.roundNo)
      .reverse()

    const existing = this.db
      .prepare('SELECT content FROM clues WHERE room_id = ? AND round_no = ? ORDER BY id DESC LIMIT 10')
      .all(room.id, room.roundNo)
      .map((item) => item.content)
      .reverse()

    let content
    try {
      content = await this.judge.generateClue({
        roomId: room.code,
        puzzle,
        context,
        clues: existing,
      })
    } catch {
      throw new GameError(502, '线索生成失败，请稍后再试')
    }

    this.#requirePlayingRoom(room.code)
    const count = this.db
      .prepare('SELECT COUNT(*) AS count FROM messages WHERE room_id = ? AND round_no = ?')
      .get(room.id, room.roundNo).count
    const inserted = this.db
      .prepare(
        'INSERT INTO clues (room_id, round_no, content, question_count, created_at) VALUES (?, ?, ?, ?, ?)',
      )
      .run(room.id, room.roundNo, content, count, new Date().toISOString())
    this.broadcast(room.code)
    return {
      id: Number(inserted.lastInsertRowid),
      content,
    }
  }

  endRoundByHost(code, sessionId) {
    const room = this.#requirePlayingRoom(code)
    const id = cleanSessionId(sessionId)
    this.#assertHost(room, id)
    this.#finishRoom(room)
    return this.getSnapshot(room.code)
  }

  endRound(code) {
    const room = this.#requirePlayingRoom(code)
    this.#finishRoom(room)
    return this.getSnapshot(room.code)
  }

  #finishRoom(room, hostLeft = false) {
    const endedAt = new Date().toISOString()
    const changed = this.db.transaction(() => {
      const result = this.db.prepare(`
        UPDATE rooms SET status = 'ended', ai_end_requested = 0, ended_at = ?, host_left = ?
        WHERE id = ? AND status = 'playing'
      `).run(endedAt, hostLeft ? 1 : 0, room.id)
      if (!result.changes) return false
      if (!hostLeft) {
        for (const id of this.#onlineIds(room.code)) {
          markPuzzlePlayed(this.db, id, room.currentPuzzleId, room.id)
        }
      }
      this.db.prepare(`
        UPDATE messages SET status = 'answered', notice = '回合已结束', answered_at = ?
        WHERE room_id = ? AND round_no = ? AND status = 'pending'
      `).run(endedAt, room.id, room.roundNo)
      this.db.prepare(`
        UPDATE story_submissions SET status = 'cancelled', feedback = '本局已结束'
        WHERE room_id = ? AND round_no = ? AND status = 'pending'
      `).run(room.id, room.roundNo)
      this.db.prepare("UPDATE room_invites SET status = 'expired' WHERE room_id = ? AND status = 'pending'").run(room.id)
      return true
    })()
    if (!changed) return
    this.awaitingHosts.delete(room.code)
    for (const [key, presence] of this.presence) {
      if (presence.roomCode === room.code) this.presence.delete(key)
    }
    this.mutedMembers.delete(room.code)
    this.broadcast(room.code)
  }

  getAdminOverview() {
    const rooms = listRooms(this.db, 100).map((room) => {
      const puzzle = this.#roomPuzzle(room)
      return {
        code: room.code,
        name: room.name,
        hostName: room.hostName,
        status: room.status,
        roundNo: room.roundNo,
        createdAt: room.createdAt,
        endedAt: room.endedAt,
        onlineCount: this.#onlineIds(room.code).length,
        puzzleTitle: puzzle?.title || '汤面已删除',
        questionCount: this.db
          .prepare('SELECT COUNT(*) AS count FROM messages WHERE room_id = ? AND round_no = ?')
          .get(room.id, room.roundNo).count,
      }
    })
    const onlineIds = new Set(
      [...this.presence.values()]
        .filter((item) => this.#isPresent(item))
        .map((item) => item.sessionId),
    )
    return {
      puzzles: listPuzzles(this.db),
      rooms,
      stats: {
        puzzleCount: this.db.prepare('SELECT COUNT(*) AS count FROM puzzles WHERE archived = 0').get().count,
        playingRooms: rooms.filter((room) => room.status === 'playing').length,
        onlinePlayers: onlineIds.size,
      },
      aiConfigured: this.aiConfigured,
    }
  }

  async #resolveQuestion({
    messageId,
    roomId,
    roomCode,
    roundNo,
    puzzle,
    question,
    context,
    progress,
  }) {
    let result
    try {
      result = await this.judge.judge({ roomId: roomCode, puzzle, question, context, progress })
    } catch (error) {
      this.logger.writeAi({
        room: roomCode,
        question,
        answer: '无关',
        durationMs: null,
        retried: false,
        attempts: 0,
        error: error?.message || String(error),
        rawOutputs: [],
        fallback: true,
      })
      result = {
        answer: '无关',
        isKey: false,
        requestEnd: false,
        notice: '系统繁忙，请重新提问',
        cached: false,
      }
    }

    const update = this.db
      .prepare(
        `UPDATE messages
         SET answer = ?, is_key = ?, notice = ?, status = 'answered', answered_at = ?
         WHERE id = ? AND room_id = ? AND round_no = ? AND status = 'pending'`,
      )
      .run(
        result.answer,
        result.isKey ? 1 : 0,
        result.notice || null,
        new Date().toISOString(),
        messageId,
        roomId,
        roundNo,
      )

    if (update.changes && result.requestEnd) {
      this.db
        .prepare("UPDATE rooms SET ai_end_requested = 1 WHERE id = ? AND status = 'playing'")
        .run(roomId)
    }
    if (update.changes) this.broadcast(roomCode)
  }

  #roomPuzzle(room) {
    return room.puzzleSnapshot ?? (room.currentPuzzleId ? getPuzzleById(this.db, room.currentPuzzleId) : null)
  }

  #requireRoom(code) {
    const room = getRoomByCode(this.db, cleanCode(code))
    if (!room) throw new GameError(404, '房间不存在')
    return room
  }

  #assertHost(room, sessionId) {
    if (!room.hostId || room.hostId !== sessionId) {
      throw new GameError(403, '只有房主可以管理成员')
    }
  }

  #assertNotRemoved(roomCode, sessionId) {
    if (this.removedMembers.get(roomCode)?.has(sessionId)) {
      throw new GameError(403, '你已被房主移出房间')
    }
  }

  #isMuted(roomCode, sessionId) {
    return Boolean(this.mutedMembers.get(roomCode)?.has(sessionId))
  }

  #memberList(room) {
    return [...this.presence.entries()]
      .filter(([, value]) => value.roomCode === room.code && this.#isPresent(value))
      .map(([, value]) => ({
        sessionId: value.sessionId,
        name: value.name,
        isHost: value.sessionId === room.hostId,
        muted: this.#isMuted(room.code, value.sessionId),
        lastSeenAt: new Date(value.lastSeen).toISOString(),
      }))
      .sort((a, b) => {
        if (a.isHost !== b.isHost) return a.isHost ? -1 : 1
        return a.name.localeCompare(b.name, 'zh-CN')
      })
  }

  #disconnectMember(roomCode, sessionId) {
    const roomClients = this.clients.get(roomCode)
    if (!roomClients) return
    for (const client of [...roomClients]) {
      if (client.sessionId !== sessionId) continue
      try {
        client.res.write(`event: removed\ndata: ${JSON.stringify({ reason: '房主已将你移出房间' })}\n\n`)
      } catch {
        // 连接可能已经断开
      }
      roomClients.delete(client)
      setTimeout(() => client.res.end(), 30).unref?.()
    }
    if (!roomClients.size) this.clients.delete(roomCode)
  }

  #requirePlayingRoom(code) {
    const room = this.#requireRoom(code)
    if (room.status !== 'playing' || !room.currentPuzzleId) {
      throw new GameError(409, '本局已经结束')
    }
    return room
  }

  #presenceKey(roomCode, sessionId) {
    return roomCode + ':' + sessionId
  }

  #touchPresence(sessionId, name, roomCode) {
    if (this.awaitingHosts.has(roomCode) && getRoomByCode(this.db, roomCode)?.hostId === sessionId) {
      this.awaitingHosts.delete(roomCode)
    }
    const key = this.#presenceKey(roomCode, sessionId)
    const previous = this.presence.get(key)
    const changed =
      !previous ||
      previous.name !== name ||
      previous.roomCode !== roomCode ||
      Date.now() - previous.lastSeen > PRESENCE_TIMEOUT_MS
    this.presence.set(key, {
      sessionId,
      name,
      roomCode,
      lastSeen: Date.now(),
    })
    return changed
  }

  #hasConnection(roomCode, sessionId) {
    const clients = this.clients.get(roomCode)
    return Boolean(clients && [...clients].some((client) => client.sessionId === sessionId))
  }

  #isPresent(presence) {
    return Date.now() - presence.lastSeen < PRESENCE_TIMEOUT_MS ||
      this.#hasConnection(presence.roomCode, presence.sessionId)
  }

  #onlineIds(roomCode) {
    return [...this.presence.values()]
      .filter((value) => value.roomCode === roomCode && this.#isPresent(value))
      .map((value) => value.sessionId)
  }

  #cleanupPresence() {
    if (Date.now() >= this.startupDeadline) {
      for (const code of this.awaitingHosts) {
        const room = getRoomByCode(this.db, code)
        if (room?.status === 'playing') this.#finishRoom(room, true)
      }
      this.awaitingHosts.clear()
    }
    const expired = new Map()
    for (const [key, value] of this.presence) {
      if (this.#isPresent(value)) continue
      this.presence.delete(key)
      if (!expired.has(value.roomCode)) expired.set(value.roomCode, new Set())
      expired.get(value.roomCode).add(value.sessionId)
    }
    for (const [code, sessionIds] of expired) {
      const room = getRoomByCode(this.db, code)
      if (room?.status === 'playing' && sessionIds.has(room.hostId)) this.#finishRoom(room, true)
      else if (room) this.broadcast(code)
    }
  }

  #sendEvent(res, payload) {
    try {
      res.write(`id: ${Date.now()}\nevent: state\ndata: ${JSON.stringify(payload)}\n\n`)
    } catch {
      // 断开的连接会由 close 事件清理
    }
  }
}
