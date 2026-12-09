export function migrateFeatures(db) {
  const additions = {
    player_accounts: [
      ['role', "TEXT NOT NULL DEFAULT 'player'"],
      ['banned_at', 'INTEGER'],
      ['avatar', 'TEXT'],
      ['background', 'TEXT'],
    ],
    puzzles: [['archived', 'INTEGER NOT NULL DEFAULT 0'], ['cover', 'TEXT'], ['author_id', 'TEXT REFERENCES player_accounts(id)']],
    rooms: [['pin_hash', 'TEXT'], ['pin_salt', 'TEXT'], ['key_points_snapshot', 'TEXT'], ['puzzle_snapshot', 'TEXT']],
    clues: [['author', 'TEXT']],
  }
  for (const [table, fields] of Object.entries(additions)) {
    const columns = new Set(db.pragma('table_info(' + table + ')').map((column) => column.name))
    for (const [name, definition] of fields) {
      if (!columns.has(name)) db.exec('ALTER TABLE ' + table + ' ADD COLUMN ' + name + ' ' + definition)
    }
  }
  db.exec(`
    CREATE TABLE IF NOT EXISTS puzzle_experiences (
      account_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      puzzle_id INTEGER NOT NULL REFERENCES puzzles(id) ON DELETE CASCADE,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      experienced_at INTEGER NOT NULL,
      PRIMARY KEY(account_id, puzzle_id)
    );
    CREATE TABLE IF NOT EXISTS puzzle_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      author_id TEXT NOT NULL REFERENCES player_accounts(id),
      title TEXT NOT NULL,
      surface TEXT NOT NULL,
      bottom TEXT NOT NULL,
      key_points TEXT NOT NULL,
      cover TEXT,
      status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending', 'approved', 'rejected')),
      reviewer_id TEXT REFERENCES player_accounts(id),
      review_note TEXT,
      puzzle_id INTEGER REFERENCES puzzles(id) ON DELETE SET NULL,
      reviewed_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS submission_queue ON puzzle_submissions(status, id);
    CREATE INDEX IF NOT EXISTS submission_owner ON puzzle_submissions(author_id, id);
    CREATE TABLE IF NOT EXISTS system_notices (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      account_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      submission_id INTEGER NOT NULL REFERENCES puzzle_submissions(id),
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS system_notice_account ON system_notices(account_id, id);
    CREATE TABLE IF NOT EXISTS room_access (
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      player_id TEXT NOT NULL,
      PRIMARY KEY(room_id, player_id)
    );
    CREATE TABLE IF NOT EXISTS room_reveals (
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      round_no INTEGER NOT NULL,
      point_index INTEGER NOT NULL,
      PRIMARY KEY(room_id, round_no, point_index)
    );
    CREATE TABLE IF NOT EXISTS story_submissions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      round_no INTEGER NOT NULL,
      player_id TEXT NOT NULL,
      player_name TEXT NOT NULL,
      story TEXT NOT NULL,
      completion INTEGER,
      feedback TEXT,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending', 'reviewed', 'cancelled')),
      accepted INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS story_round ON story_submissions(room_id, round_no, id);
    CREATE TABLE IF NOT EXISTS friendships (
      first_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      second_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      requested_by TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      accepted INTEGER NOT NULL DEFAULT 0,
      PRIMARY KEY(first_id, second_id)
    );
    CREATE TABLE IF NOT EXISTS direct_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      first_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      second_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      read_at INTEGER
    );
    CREATE INDEX IF NOT EXISTS direct_pair ON direct_messages(first_id, second_id, id);
    CREATE TABLE IF NOT EXISTS room_invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      room_id INTEGER NOT NULL REFERENCES rooms(id) ON DELETE CASCADE,
      sender_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      recipient_id TEXT NOT NULL REFERENCES player_accounts(id) ON DELETE CASCADE,
      status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending', 'accepted', 'declined', 'expired')),
      created_at INTEGER NOT NULL,
      seen_at INTEGER
    );
    CREATE UNIQUE INDEX IF NOT EXISTS active_room_invite
      ON room_invites(room_id, sender_id, recipient_id) WHERE status = 'pending';
  `)
}
