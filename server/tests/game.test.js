import test from 'node:test'
import assert from 'node:assert/strict'
import { getPuzzleById, initDatabase, listPuzzles, updatePuzzle } from '../src/db.js'
import { GameService } from '../src/game.js'

const A = '11111111-1111-4111-8111-111111111111'
const B = '22222222-2222-4222-8222-222222222222'

function quietLogger() {
  return {
    entries: [],
    writeAi(entry) {
      this.entries.push(entry)
    },
  }
}

function makeGame(
  judgeResult = { answer: '关键', isKey: true, requestEnd: false, notice: null, cached: false },
  clueResult = '注意角色够不到的位置。',
) {
  const db = initDatabase(':memory:')
  let release
  let resolveStarted
  const started = new Promise((resolve) => {
    resolveStarted = resolve
  })
  const judge = {
    clearCache() {},
    generateClue: async () => clueResult,
    judge: () => {
      resolveStarted()
      return new Promise((resolve) => {
        release = () => resolve(judgeResult)
      })
    },
  }
  const game = new GameService({
    db,
    judge,
    logger: quietLogger(),
    aiConfigured: true,
  })
  return {
    db,
    game,
    waitForJudge: () => started,
    finishJudge: () => release(),
  }
}

function flush() {
  return new Promise((resolve) => setImmediate(resolve))
}

function createRoom(game, puzzleId = 1, nickname = '李明', sessionId = A, roomName = '') {
  return game.createRoom({ puzzleId, nickname, sessionId, roomName })
}

test('创建房间后会生成房间码并进入第一轮', () => {
  const { db, game } = makeGame()
  try {
    const state = createRoom(game, 1)
    assert.match(state.room.code, /^[A-Z0-9]{6}$/)
    assert.equal(state.phase, 'playing')
    assert.equal(state.room.roundNo, 1)
    assert.equal(state.onlineCount, 1)
    assert.equal(state.puzzle.title, '【红汤】第七码牌')
    assert.equal(game.getLobby().rooms.length, 1)
  } finally {
    game.close()
    db.close()
  }
})

test('提问先落 pending，判定完成后更新为唯一答案', async () => {
  const { db, game, waitForJudge, finishJudge } = makeGame()
  try {
    const room = createRoom(game)
    const asked = game.ask(room.room.code, {
      sessionId: A,
      nickname: '李明',
      question: '她是因为够不到按钮才走楼梯吗？',
    })
    assert.equal(asked.status, 'pending')
    assert.equal(game.getSnapshot(room.room.code).messages[0].status, 'pending')
    await waitForJudge()
    finishJudge()
    await flush()
    const state = game.getSnapshot(room.room.code)
    assert.equal(state.messages[0].status, 'answered')
    assert.equal(state.messages[0].answer, '关键')
    assert.equal(state.stats.keyCount, 1)
  } finally {
    game.close()
    db.close()
  }
})

test('只有房主可以结束本局并揭晓汤底', () => {
  const { db, game } = makeGame()
  try {
    const room = createRoom(game, 1)
    game.heartbeat(room.room.code, B, '王芳')
    assert.throws(
      () => game.endRoundByHost(room.room.code, B),
      (error) => error.status === 403 && error.message.includes('房主'),
    )
    game.endRoundByHost(room.room.code, A)
    const state = game.getSnapshot(room.room.code)
    assert.equal(state.phase, 'ended')
    assert.ok(state.puzzle.bottom)
    assert.match(state.puzzle.bottom, /码牌/)
  } finally {
    game.close()
    db.close()
  }
})

test('房主可以查看、禁言和移除成员', () => {
  const { db, game } = makeGame()
  try {
    const room = createRoom(game)
    game.heartbeat(room.room.code, B, '王芳')
    const hostView = game.getSnapshot(room.room.code, A)
    assert.equal(hostView.viewer.isHost, true)
    assert.equal(hostView.members.length, 2)
    const memberView = game.getSnapshot(room.room.code, B)
    assert.equal(memberView.viewer.isHost, false)
    assert.equal(memberView.members, undefined)

    game.muteMember(room.room.code, { sessionId: A, memberId: B })
    assert.equal(game.getSnapshot(room.room.code, B).viewer.muted, true)
    assert.throws(
      () => game.ask(room.room.code, { sessionId: B, nickname: '王芳', question: '他开心吗？' }),
      (error) => error.status === 403 && error.message.includes('禁言'),
    )

    game.muteMember(room.room.code, { sessionId: A, memberId: B, muted: false })
    assert.equal(game.getSnapshot(room.room.code, B).viewer.muted, false)
    game.removeMember(room.room.code, { sessionId: A, memberId: B })
    assert.equal(game.getSnapshot(room.room.code, A).members.length, 1)
    assert.throws(
      () => game.getSnapshot(room.room.code, B),
      (error) => error.status === 403 && error.message.includes('移出'),
    )
  } finally {
    game.close()
    db.close()
  }
})

test('AI 给出线索后写入房间状态', async () => {
  const { db, game } = makeGame()
  try {
    const room = createRoom(game)
    await game.addClue(room.room.code, { sessionId: A, nickname: '李明' })
    const state = game.getSnapshot(room.room.code)
    assert.equal(state.clues.length, 1)
    assert.equal(state.clues[0].content, '注意角色够不到的位置。')
  } finally {
    game.close()
    db.close()
  }
})

test('AI 认为主干完成时会给房主结束建议', async () => {
  const { db, game, waitForJudge, finishJudge } = makeGame({
    answer: '是',
    isKey: true,
    requestEnd: true,
    notice: null,
    cached: false,
  })
  try {
    const room = createRoom(game)
    game.ask(room.room.code, { sessionId: A, nickname: '李明', question: '她够不到十二楼按钮吗？' })
    await waitForJudge()
    finishJudge()
    await flush()
    assert.equal(game.getSnapshot(room.room.code).room.aiEndRequested, true)
  } finally {
    game.close()
    db.close()
  }
})

test('多个房间的消息与在线人数互相隔离', () => {
  const { db, game } = makeGame()
  try {
    const one = createRoom(game, 1, '李明', A)
    const two = createRoom(game, 2, '王芳', B)
    assert.notEqual(one.room.code, two.room.code)
    assert.equal(game.getSnapshot(one.room.code).onlineCount, 1)
    assert.equal(game.getSnapshot(two.room.code).onlineCount, 1)
    assert.equal(game.getSnapshot(one.room.code).messages.length, 0)
    assert.equal(game.getSnapshot(two.room.code).messages.length, 0)
    assert.equal(game.getLobby().rooms.length, 2)
  } finally {
    game.close()
    db.close()
  }
})

test('内置题库包含二十四条原创汤，五条新汤置顶并带独立封面', () => {
  const db = initDatabase(':memory:')
  try {
    const puzzles = listPuzzles(db)
    assert.equal(puzzles.length, 24)
    assert.equal(puzzles.filter((puzzle) => puzzle.title.startsWith('【红汤】')).length, 11)
    assert.equal(puzzles.filter((puzzle) => puzzle.title.startsWith('【清汤】')).length, 13)
    assert.equal(new Set(puzzles.map((puzzle) => puzzle.title)).size, 24)
    const top = puzzles.slice(0, 5)
    assert.deepEqual(top.map((puzzle) => puzzle.title), [
      '【红汤】没有到场的第三个人', '【红汤】最后一站摔碎的杯子', '【清汤】从未借出的原件',
      '【清汤】多出来的那班船', '【清汤】开了二十年的同一朵花',
    ])
    assert.ok(top.every((puzzle) => puzzle.hasCover))
    for (const puzzle of puzzles) {
      assert.ok(puzzle.surface && puzzle.bottom)
      assert.ok(puzzle.keyPoints.length >= 4)
    }
  } finally {
    db.close()
  }
})

test('游客退出只移除自己，房主退出会关房并结清未答问题', () => {
  const { db, game } = makeGame()
  try {
    const { room } = game.createRoom({ puzzleId: 1, nickname: '房主', sessionId: A, judgeMode: 'manual' })
    game.heartbeat(room.code, B, '游客')
    game.leave(room.code, B)
    assert.equal(game.getSnapshot(room.code).phase, 'playing')
    assert.equal(game.getSnapshot(room.code).onlineCount, 1)
    game.ask(room.code, { sessionId: B, nickname: '游客', question: '雨伞真的存在吗？' })
    game.leave(room.code, A)
    game.leave(room.code, A)
    const recap = game.getSnapshot(room.code, B)
    assert.equal(recap.phase, 'ended')
    assert.equal(recap.room.hostLeft, true)
    assert.equal(recap.stats.pendingCount, 0)
    assert.equal(recap.onlineCount, 0)
    assert.equal(recap.messages[0].notice, '回合已结束')
    assert.ok(recap.puzzle.bottom)
    assert.equal(game.getLobby().rooms.length, 0)
    assert.equal(game.heartbeat(room.code, B, '游客').onlineCount, 0)
    assert.throws(() => game.ask(room.code, { sessionId: B, nickname: '游客', question: '还能问吗？' }), { status: 409 })
  } finally {
    game.close()
    db.close()
  }
})

test('房主断线超过宽限期才关房，重连心跳会延长宽限期', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'] })
  const { db, game } = makeGame()
  try {
    const { room } = createRoom(game)
    t.mock.timers.tick(25_000)
    assert.equal(game.getSnapshot(room.code).phase, 'playing')
    game.heartbeat(room.code, A, '房主回来了')
    t.mock.timers.tick(25_000)
    assert.equal(game.getSnapshot(room.code).phase, 'playing')
    t.mock.timers.tick(5000)
    assert.equal(game.getSnapshot(room.code).phase, 'ended')
    assert.equal(game.getSnapshot(room.code).room.hostLeft, true)
  } finally {
    game.close()
    db.close()
  }
})

test('题库编辑不会改变正在进行的房间或复盘里的题目', () => {
  const { db, game } = makeGame()
  try {
    const initial = getPuzzleById(db, 1)
    const { room } = createRoom(game)
    updatePuzzle(db, 1, { ...initial, title: '改过的题目', bottom: '改过的答案' })
    assert.equal(game.getSnapshot(room.code).puzzle.title, initial.title)
    assert.equal(game.endRound(room.code).puzzle.bottom, initial.bottom)
    assert.equal(createRoom(game).puzzle.title, '改过的题目')
  } finally { game.close(); db.close() }
})

test('重启后没有房主回来的房间会在宽限期后关闭', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setInterval'] })
  const { db, game } = makeGame()
  const stale = createRoom(game)
  const resumed = createRoom(game, 2)
  game.close()
  const restarted = new GameService({ db, logger: {}, judge: {} })
  try {
    t.mock.timers.tick(25_000)
    restarted.heartbeat(resumed.room.code, A, '房主回来了')
    t.mock.timers.tick(5000)
    assert.equal(restarted.getSnapshot(stale.room.code).phase, 'ended')
    assert.equal(restarted.getSnapshot(resumed.room.code).phase, 'playing')
  } finally { restarted.close(); db.close() }
})
