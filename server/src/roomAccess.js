import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto'
import { GameError } from './game.js'

export function roomPin(value) {
  if (value === undefined || value === null || value === '') return {}
  if (typeof value !== 'string' || !/^\d{4}$/.test(value)) throw new GameError(400, '房间密码必须是 4 位数字')
  const pinSalt = randomBytes(16).toString('hex')
  return { pinSalt, pinHash: scryptSync(value, pinSalt, 32).toString('hex') }
}

export function createRoomAccess(db) {
  const get = db.prepare(`
    SELECT r.id, r.code, r.host_id, r.status, r.name, r.pin_hash, r.pin_salt, r.judge_mode, r.current_puzzle_id,
           p.author_id FROM rooms r LEFT JOIN puzzles p ON p.id = r.current_puzzle_id WHERE r.code = ?
  `)
  const visited = db.prepare('SELECT 1 FROM player_visits WHERE account_id = ? AND room_id = ?')
  const experience = db.prepare('SELECT room_id AS roomId FROM puzzle_experiences WHERE account_id = ? AND puzzle_id = ?')
  const has = db.prepare('SELECT 1 FROM room_access WHERE room_id = ? AND player_id = ?')
  const grant = db.prepare('INSERT OR IGNORE INTO room_access VALUES (?, ?)')
  const attempts = new Map()
  function room(code) {
    const result = get.get(String(code).toUpperCase())
    if (!result) throw new GameError(404, '房间不存在')
    return result
  }
  function allowed(target, player) {
    return !target.pin_hash || Boolean(player && (target.host_id === player.id || has.get(target.id, player.id)))
  }
  function assertEligible(target, player) {
    if (target.status === 'ended') {
      const known = experience.get(player.id, target.current_puzzle_id)
      if (target.host_id !== player.id && !visited.get(player.id, target.id) && known?.roomId !== target.id) {
        throw new GameError(403, '只有本局参与者可以查看复盘')
      }
      return
    }
    if (target.host_id === player.id && target.judge_mode === 'manual') return
    if (target.author_id === player.id) throw new GameError(409, '投稿人只能作为房主裁判主持自己的汤')
    const played = experience.get(player.id, target.current_puzzle_id)
    if (played && played.roomId !== target.id) throw new GameError(409, '你已经玩过这道汤')
  }
  return {
    room,
    assertEligible,
    playedIds(player) {
      return db.prepare('SELECT puzzle_id AS id FROM puzzle_experiences WHERE account_id = ?').all(player.id).map((row) => row.id)
    },
    beforeCreate(player, puzzle, mode) {
      if (puzzle.authorId === player.id) return 'manual'
      if (mode !== 'manual' && experience.get(player.id, puzzle.id)) {
        throw new GameError(409, '你已玩过这道汤，只能选择房主裁判开房')
      }
      return mode
    },
    check(code, player) {
      const target = room(code)
      assertEligible(target, player)
      if (!allowed(target, player)) throw new GameError(423, '此房间需要 4 位密码')
      return target
    },
    unlock(code, player, pin, ip) {
      const target = room(code)
      assertEligible(target, player)
      if (allowed(target, player)) return
      if (typeof pin !== 'string' || !/^\d{4}$/.test(pin)) throw new GameError(400, '请输入 4 位数字密码')
      const now = Date.now()
      const key = ip + ':' + target.id
      for (const [id, entry] of attempts) if (entry.until <= now) attempts.delete(id)
      const entry = attempts.get(key) || { count: 0, until: now + 300_000 }
      if (entry.count >= 6 || attempts.size >= 5000) throw new GameError(429, '尝试次数过多，请稍后再试')
      const trial = scryptSync(pin, target.pin_salt, 32)
      if (!timingSafeEqual(trial, Buffer.from(target.pin_hash, 'hex'))) {
        entry.count++
        attempts.set(key, entry)
        throw new GameError(403, '房间密码不正确')
      }
      attempts.delete(key)
      grant.run(target.id, player.id)
    },
    grant(roomId, identityId) {
      grant.run(roomId, identityId)
    },
  }
}