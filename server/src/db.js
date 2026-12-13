import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'
import { ADVANCED_PUZZLES } from './advancedPuzzles.js'
import { ARCHIVE_PUZZLES } from './archivePuzzles.js'
import { CURATED_PUZZLES } from './curatedPuzzles.js'
import { ECHO_PUZZLES } from './echoPuzzles.js'
import { migrateFeatures } from './featureSchema.js'
import { RESEARCH_PUZZLES } from './researchPuzzles.js'
import { SAMPLE_PUZZLES } from './samplePuzzles.js'

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS player_accounts (
    id TEXT PRIMARY KEY,
    username TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    salt TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_sessions (
    token_hash TEXT PRIMARY KEY,
    account_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS player_visits (
    account_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    visited_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, room_id)
  );
  CREATE TABLE IF NOT EXISTS player_favorites (
    account_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
    puzzle_id INTEGER NOT NULL REFERENCES puzzles(id) ON DELETE CASCADE,
    saved_at INTEGER NOT NULL,
    PRIMARY KEY (account_id, puzzle_id)
  );

  CREATE TABLE IF NOT EXISTS puzzles (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    title TEXT NOT NULL,
    surface TEXT NOT NULL,
    bottom TEXT NOT NULL,
    key_points TEXT NOT NULL DEFAULT '[]',
    used INTEGER NOT NULL DEFAULT 0,
    sort_priority INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE TABLE IF NOT EXISTS puzzle_seed_batches (
    id TEXT PRIMARY KEY
  );

  CREATE TABLE IF NOT EXISTS rooms (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    code TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    host_id TEXT NOT NULL DEFAULT '',
    host_name TEXT NOT NULL DEFAULT '',
    current_puzzle_id INTEGER REFERENCES puzzles(id) ON DELETE SET NULL,
    status TEXT NOT NULL CHECK (status IN ('playing', 'ended')),
    round_no INTEGER NOT NULL DEFAULT 1,
    ai_end_requested INTEGER NOT NULL DEFAULT 0,
    host_left INTEGER NOT NULL DEFAULT 0,
    judge_mode TEXT NOT NULL DEFAULT 'ai' CHECK (judge_mode IN ('ai', 'manual')),
    created_at TEXT NOT NULL,
    ended_at TEXT
  );

  CREATE TABLE IF NOT EXISTS messages (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    round_no INTEGER NOT NULL,
    player_name TEXT NOT NULL,
    player_id TEXT NOT NULL,
    question TEXT NOT NULL,
    answer TEXT,
    is_key INTEGER NOT NULL DEFAULT 0,
    notice TEXT,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'answered')),
    created_at TEXT NOT NULL,
    answered_at TEXT
  );

  CREATE TABLE IF NOT EXISTS clues (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
    round_no INTEGER NOT NULL,
    content TEXT NOT NULL,
    question_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL
  );

  CREATE INDEX IF NOT EXISTS idx_messages_round ON messages (room_id, round_no, id);
  CREATE INDEX IF NOT EXISTS idx_clues_round ON clues (room_id, round_no, id);
`

function nowIso() {
  return new Date().toISOString()
}

function rowToPuzzle(row) {
  if (!row) return null
  let keyPoints = []
  try {
    const parsed = JSON.parse(row.key_points)
    if (Array.isArray(parsed)) keyPoints = parsed.filter((item) => typeof item === 'string')
  } catch {
    keyPoints = []
  }
  return {
    id: row.id,
    title: row.title,
    surface: row.surface,
    bottom: row.bottom,
    keyPoints,
    archived: Boolean(row.archived),
    authorId: row.author_id,
    uploader: row.author_id ? { id: row.author_id, username: row.author_username, name: row.author_name } : null,
    hasCover: Boolean(row.cover),
    used: Boolean(row.used),
    createdAt: row.created_at,
  }
}

function rowToRoom(row) {
  if (!row) return null
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    hostId: row.host_id || '',
    hostName: row.host_name || '',
    currentPuzzleId: row.current_puzzle_id,
    puzzleSnapshot: row.puzzle_snapshot ? JSON.parse(row.puzzle_snapshot) : null,
    status: row.status,
    roundNo: row.round_no,
    aiEndRequested: Boolean(row.ai_end_requested),
    hostLeft: Boolean(row.host_left),
    locked: Boolean(row.pin_hash),
    keyPoints: row.key_points_snapshot === null ? null : JSON.parse(row.key_points_snapshot),
    judgeMode: row.judge_mode,
    createdAt: row.created_at,
    endedAt: row.ended_at,
  }
}

function migrateMessagesTable(db) {
  const columns = new Set(db.pragma('table_info(messages)').map((column) => column.name))
  if (!columns.has('is_key')) {
    db.exec('ALTER TABLE messages ADD COLUMN is_key INTEGER NOT NULL DEFAULT 0')
  }
}

function migrateRoomsTable(db) {
  const columns = new Set(db.pragma('table_info(rooms)').map((column) => column.name))
  const additions = [
    ['code', "TEXT"],
    ['host_id', "TEXT NOT NULL DEFAULT ''"],
    ['host_name', "TEXT NOT NULL DEFAULT ''"],
    ['ai_end_requested', 'INTEGER NOT NULL DEFAULT 0'],
    ['host_left', 'INTEGER NOT NULL DEFAULT 0'],
    ['judge_mode', "TEXT NOT NULL DEFAULT 'ai'"],
  ]
  for (const [name, definition] of additions) {
    if (!columns.has(name)) db.exec(`ALTER TABLE rooms ADD COLUMN ${name} ${definition}`)
  }
  const missingCodes = db.prepare('SELECT id FROM rooms WHERE code IS NULL OR code = ?').all('')
  const update = db.prepare('UPDATE rooms SET code = ? WHERE id = ?')
  for (const room of missingCodes) update.run(`R${String(room.id).padStart(4, '0')}`, room.id)
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS idx_rooms_code ON rooms (code)')
}

export function seedIllustratedPuzzleCatalog(db) {
  const seedIllustratedPuzzles = db.transaction((batchId, puzzles, priority) => {
    const batch = db.prepare('INSERT OR IGNORE INTO puzzle_seed_batches (id) VALUES (?)').run(batchId)
    if (!batch.changes) return
    const insert = db.prepare(`
      INSERT INTO puzzles (title, surface, bottom, key_points, used, sort_priority, created_at, cover)
      VALUES (?, ?, ?, ?, 0, ?, ?, ?)
    `)
    for (const puzzle of puzzles) {
      const cover = fs.readFileSync(new URL('../assets/puzzles/' + puzzle.coverFile, import.meta.url))
      insert.run(puzzle.title, puzzle.surface, puzzle.bottom, JSON.stringify(puzzle.keyPoints), priority, nowIso(),
        'data:image/jpeg;base64,' + cover.toString('base64'))
    }
  })
  seedIllustratedPuzzles('research-mysteries-v1', RESEARCH_PUZZLES, 2)
  seedIllustratedPuzzles('archive-mysteries-v1', ARCHIVE_PUZZLES, 3)
  seedIllustratedPuzzles('curated-mysteries-v1', CURATED_PUZZLES, 4)
  seedIllustratedPuzzles('echo-mysteries-v1', ECHO_PUZZLES, 5)
}

export function initDatabase(dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true })
  }
  const db = new Database(dbPath)
  db.pragma('journal_mode = WAL')
  db.pragma('foreign_keys = ON')
  db.pragma('busy_timeout = 5000')
  db.exec(SCHEMA)
  migrateRoomsTable(db)
  migrateMessagesTable(db)
  migrateFeatures(db)
  db.prepare(`
    UPDATE messages SET status = 'answered', notice = '裁判服务已重启，请重新提问', answered_at = ?
    WHERE status = 'pending' AND room_id IN (SELECT id FROM rooms WHERE judge_mode = 'ai')
  `).run(nowIso())

  db.prepare(`
    UPDATE story_submissions SET status = 'cancelled', feedback = '裁判服务已重启，请重新提交'
    WHERE status = 'pending' AND room_id IN (SELECT id FROM rooms WHERE judge_mode = 'ai')
  `).run()

  const puzzleColumns = new Set(db.pragma('table_info(puzzles)').map((column) => column.name))
  if (!puzzleColumns.has('sort_priority')) {
    db.exec('ALTER TABLE puzzles ADD COLUMN sort_priority INTEGER NOT NULL DEFAULT 0')
  }

  db.transaction(() => {
    const batch = db.prepare('INSERT OR IGNORE INTO puzzle_seed_batches (id) VALUES (?)').run('advanced-original-v1')
    if (!batch.changes) return
    const insert = db.prepare(`
      INSERT INTO puzzles (title, surface, bottom, key_points, used, sort_priority, created_at)
      VALUES (?, ?, ?, ?, 0, 1, ?)
    `)
    for (const puzzle of ADVANCED_PUZZLES) {
      insert.run(puzzle.title, puzzle.surface, puzzle.bottom, JSON.stringify(puzzle.keyPoints), nowIso())
    }
  })()

  seedIllustratedPuzzleCatalog(db)

  db.transaction(() => {
    const batch = db.prepare('INSERT OR IGNORE INTO puzzle_seed_batches (id) VALUES (?)').run('retire-original-public-catalog')
    if (!batch.changes) return
    const find = db.prepare('SELECT id FROM puzzles WHERE title = ? AND surface = ? AND bottom = ?')
    const used = db.prepare('SELECT 1 FROM rooms WHERE current_puzzle_id = ? LIMIT 1')
    const archive = db.prepare('UPDATE puzzles SET archived = 1 WHERE id = ?')
    const remove = db.prepare('DELETE FROM puzzles WHERE id = ?')
    for (const puzzle of SAMPLE_PUZZLES) {
      for (const { id } of find.all(puzzle.title, puzzle.surface, puzzle.bottom)) {
        if (used.get(id)) archive.run(id)
        else remove.run(id)
      }
    }
  })()

  db.transaction(() => {
    const missing = db.prepare('SELECT id, current_puzzle_id, key_points_snapshot FROM rooms WHERE puzzle_snapshot IS NULL AND current_puzzle_id IS NOT NULL').all()
    const freeze = db.prepare('UPDATE rooms SET puzzle_snapshot = ? WHERE id = ?')
    for (const room of missing) {
      const puzzle = getPuzzleById(db, room.current_puzzle_id)
      if (puzzle) freeze.run(roomPuzzleSnapshot({
        ...puzzle, keyPoints: room.key_points_snapshot ? JSON.parse(room.key_points_snapshot) : puzzle.keyPoints,
      }), room.id)
    }
    db.exec(`
      INSERT OR IGNORE INTO puzzle_experiences (account_id, puzzle_id, room_id, experienced_at)
      SELECT a.id, r.current_puzzle_id, r.id, CAST(strftime('%s', r.created_at) AS INTEGER) * 1000
      FROM rooms r JOIN player_accounts a ON a.id = r.host_id
      WHERE r.judge_mode = 'manual' AND r.current_puzzle_id IS NOT NULL ORDER BY r.id;
      INSERT OR IGNORE INTO puzzle_experiences (account_id, puzzle_id, room_id, experienced_at)
      SELECT a.id, r.current_puzzle_id, r.id, CAST(strftime('%s', r.ended_at) AS INTEGER) * 1000
      FROM story_submissions s JOIN rooms r ON r.id = s.room_id JOIN player_accounts a ON a.id = s.player_id
      WHERE s.accepted = 1 AND r.ended_at IS NOT NULL AND r.current_puzzle_id IS NOT NULL ORDER BY r.id;
    `)
  })()

  return db
}

const PUZZLE_FIELDS = `SELECT p.id, p.title, p.surface, p.bottom, p.key_points, p.used, p.created_at,
  p.archived, p.cover IS NOT NULL AS cover, p.author_id, a.username AS author_username, a.name AS author_name
  FROM puzzles p LEFT JOIN player_accounts a ON a.id = p.author_id`

function roomPuzzleSnapshot(puzzle) {
  const { id, title, surface, bottom, keyPoints, hasCover, authorId } = puzzle
  return JSON.stringify({ id, title, surface, bottom, keyPoints, hasCover, authorId })
}

export function markPuzzlePlayed(db, accountId, puzzleId, roomId) {
  if (!puzzleId) return
  db.prepare(`
    INSERT OR IGNORE INTO puzzle_experiences (account_id, puzzle_id, room_id, experienced_at)
    SELECT id, ?, ?, ? FROM player_accounts WHERE id = ?
  `).run(puzzleId, roomId, Date.now(), accountId)
}

export function getPuzzleById(db, id) {
  return rowToPuzzle(db.prepare(PUZZLE_FIELDS + ' WHERE p.id = ?').get(id))
}

export function listPuzzles(db) {
  return db
    .prepare(PUZZLE_FIELDS + ' WHERE p.archived = 0 ORDER BY p.sort_priority DESC, p.id ASC')
    .all()
    .map(rowToPuzzle)
}

export function getRoomByCode(db, code) {
  return rowToRoom(
    db.prepare('SELECT * FROM rooms WHERE code = ? COLLATE NOCASE').get(String(code || '').trim()),
  )
}

export function listRooms(db, limit = 40, status = null) {
  return db
    .prepare(status
      ? 'SELECT * FROM rooms WHERE status = ? ORDER BY id DESC LIMIT ?'
      : 'SELECT * FROM rooms ORDER BY id DESC LIMIT ?')
    .all(...(status ? [status, limit] : [limit]))
    .map(rowToRoom)
}

export function createRoomRecord(db, { code, name, hostId, hostName, puzzle, judgeMode, pinHash = null, pinSalt = null }) {
  const result = db
    .prepare(
      `INSERT INTO rooms
         (code, name, host_id, host_name, current_puzzle_id, status, round_no, judge_mode, pin_hash, pin_salt, key_points_snapshot, puzzle_snapshot, created_at)
       VALUES (?, ?, ?, ?, ?, 'playing', 1, ?, ?, ?, ?, ?, ?)`,
    )
    .run(code, name, hostId, hostName, puzzle.id, judgeMode, pinHash, pinSalt, JSON.stringify(puzzle.keyPoints), roomPuzzleSnapshot(puzzle), nowIso())
  db.prepare('UPDATE puzzles SET used = 1 WHERE id = ?').run(puzzle.id)
  return rowToRoom(db.prepare('SELECT * FROM rooms WHERE id = ?').get(result.lastInsertRowid))
}

export function createPuzzle(db, { title, surface, bottom, keyPoints, cover = null, authorId = null }) {
  const result = db
    .prepare(
      'INSERT INTO puzzles (title, surface, bottom, key_points, used, created_at, cover, author_id) VALUES (?, ?, ?, ?, 0, ?, ?, ?)',
    )
    .run(title, surface, bottom, JSON.stringify(keyPoints), nowIso(), cover, authorId)
  return getPuzzleById(db, result.lastInsertRowid)
}

export function updatePuzzle(db, id, { title, surface, bottom, keyPoints, cover }) {
  const result = db
    .prepare('UPDATE puzzles SET title = ?, surface = ?, bottom = ?, key_points = ? WHERE id = ?')
    .run(title, surface, bottom, JSON.stringify(keyPoints), id)
  if (result.changes && cover !== undefined) db.prepare('UPDATE puzzles SET cover = ? WHERE id = ?').run(cover, id)
  return result.changes ? getPuzzleById(db, id) : null
}

export function deletePuzzle(db, id) {
  return db.prepare('DELETE FROM puzzles WHERE id = ?').run(id).changes > 0
}
