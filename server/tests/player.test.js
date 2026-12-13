import test from 'node:test'
import assert from 'node:assert/strict'
import { AdminAuth } from '../src/auth.js'
import { createApp } from '../src/app.js'
import { initDatabase } from '../src/db.js'
import { GameService } from '../src/game.js'
import { initializeAdministrator } from '../src/playerAuth.js'

const logger = { writeAi() {}, readAi: () => [] }

async function fixture(options = {}) {
  const db = initDatabase(':memory:')
  const game = new GameService({ db, judge: {}, logger, ...options })
  const app = createApp({ db, game, logger, adminAuth: new AdminAuth('local-test-admin'), webDist: '.' })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const url = 'http://127.0.0.1:' + server.address().port

  function client() {
    const cookies = new Map()
    const cookiesHeader = () => [...cookies].map(([name, value]) => name + '=' + value).join('; ')
    const request = async (pathname, method = 'GET', data, extra = {}) => {
      const cookie = cookiesHeader()
      const response = await fetch(url + '/api' + pathname, {
        method, headers: { cookie, 'content-type': 'application/json', ...extra },
        body: data === undefined ? undefined : JSON.stringify(data),
      })
      for (const value of response.headers.getSetCookie()) {
        const [name, token] = value.split(';')[0].split('=')
        cookies.set(name, token)
      }
      return { status: response.status, data: await response.json(), headers: response.headers }
    }
    request.join = async (roomPath) => {
      const response = await fetch(url + '/api' + roomPath + '/events', { headers: { cookie: cookiesHeader() } })
      const reader = response.body.getReader()
      try {
        assert.equal(response.status, 200)
        await reader.read()
      } finally { await reader.cancel() }
    }
    return request
  }

  return {
    db, game, client, url,
    async close() {
      game.close()
      await new Promise((resolve) => server.close(resolve))
      db.close()
    },
  }
}

async function register(client, username, name) {
  const result = await client('/player/register', 'POST', { username, name, password: 'fixture-user-passphrase' })
  assert.equal(result.status, 201)
  return result.data.account
}

test('玩家账号、跨会话记录与房主身份由服务端会话维护', async (t) => {
  const env = await fixture()
  t.after(() => env.close())
  const host = env.client()
  const other = env.client()
  const visitor = env.client()
  const password = 'test-passphrase'
  const registration = await host('/player/register', 'POST', { username: 'Case_Reader', name: '房主', password })
  assert.equal(registration.status, 201)
  assert.match(registration.headers.get('set-cookie'), /HttpOnly/)
  assert.equal(registration.data.account.username, 'case_reader')
  assert.notEqual(env.db.prepare('SELECT password_hash FROM player_accounts').get().password_hash, password)
  assert.equal((await other('/player/register', 'POST', { username: 'case_reader', name: '测试', password })).status, 409)
  assert.equal((await other('/player/login', 'POST', { username: 'case_reader', password: 'wrong-passphrase' })).status, 401)
  await register(visitor, 'case_visitor', '玩家')

  const created = await host('/rooms', 'POST', { puzzleId: 1 })
  assert.equal(created.status, 201)
  assert.equal(created.data.room.judgeMode, 'manual')
  const account = registration.data.account
  const route = '/rooms/' + created.data.room.code
  assert.equal((await visitor(route + '?sessionId=' + account.id)).data.puzzle.bottom, null)
  assert.equal((await visitor(route + '/end', 'POST', { sessionId: account.id })).status, 403)
  assert.equal((await host(route + '/end', 'POST', undefined, { Origin: 'https://unrelated.invalid' })).status, 403)
  assert.equal((await host('/admin/overview')).status, 401)
  assert.ok((await host(route)).data.puzzle.bottom)
  const asked = await visitor(route + '/questions', 'POST', { question: '电梯按钮够不到吗？', nickname: '伪造姓名' })
  assert.equal(asked.status, 202)
  assert.equal(asked.data.state.messages[0].playerName, '玩家')
  const answerRoute = route + '/questions/' + asked.data.id + '/answer'
  assert.equal((await visitor(answerRoute, 'POST', { answer: '是', sessionId: account.id })).status, 403)
  assert.equal((await host(answerRoute, 'POST', { answer: '关键' })).data.stats.keyCount, 1)
  assert.equal((await host(answerRoute, 'POST', { answer: '是' })).status, 409)
  assert.equal((await host('/player/favorites/1', 'PUT', { saved: true })).status, 200)
  assert.equal((await other('/player/login', 'POST', { username: 'case_reader', password })).status, 200)
  const library = await other('/player/library')
  assert.deepEqual(library.data.favoriteIds, [1])
  assert.equal(library.data.history[0].code, created.data.room.code)
  assert.equal((await other(route)).data.viewer.isHost, true)
  assert.equal((await host('/player/profile', 'PUT', { name: '新昵称' })).data.account.name, '新昵称')
  assert.equal((await other('/player/session')).data.account.name, '新昵称')
  assert.equal((await host('/player/logout', 'POST')).status, 200)
  assert.equal((await host('/player/library')).status, 401)
  assert.equal((await other(route + '/end', 'POST')).status, 200)
  assert.ok((await visitor(route)).data.puzzle.bottom)
})

test('旧游客身份无法开房、入房或查看汤底', async (t) => {
  const env = await fixture()
  t.after(() => env.close())
  const anonymous = env.client()
  const legacy = env.game.createRoom({ puzzleId: 1, nickname: '旧房主', sessionId: '11111111-1111-4111-8111-111111111111' })
  const route = '/rooms/' + legacy.room.code
  assert.equal((await anonymous('/player/guest', 'POST', { name: '游客' })).status, 410)
  assert.equal((await anonymous('/rooms', 'POST', { puzzleId: 1 })).status, 401)
  assert.equal((await anonymous(route)).status, 401)
  env.game.endRound(legacy.room.code)
  assert.equal((await anonymous(route)).status, 401)
  await register(anonymous, 'replay_stranger', '旁观者')
  assert.equal((await anonymous(route)).status, 403)
})

test('密码房、手动提示、关键点权限和故事评审', async (t) => {
  const env = await fixture()
  t.after(() => env.close())
  const host = env.client()
  const guest = env.client()
  const stranger = env.client()
  await register(host, 'pin_host', '房主')
  await register(guest, 'pin_guest', '玩家')
  await register(stranger, 'pin_stranger', '旁观者')
  const opened = await host('/rooms', 'POST', { puzzleId: 1, pin: '0528', judgeMode: 'manual' })
  const route = '/rooms/' + opened.data.room.code
  assert.ok(opened.data.room.locked)
  assert.ok(opened.data.keyPoints.every((item) => item === null))
  assert.ok(opened.data.hostKeyPoints.length)
  assert.equal((await guest(route)).status, 423)
  assert.equal((await guest(route + '/events')).status, 423)
  assert.equal((await guest(route + '/questions', 'POST', { question: '我能看到吗？' })).status, 423)
  assert.equal((await guest(route + '/access', 'POST', { pin: '5280' })).status, 403)
  assert.equal((await guest(route + '/access', 'POST', { pin: '0528' })).status, 200)
  assert.equal((await stranger(route + '/access', 'POST', { pin: '0528' })).status, 200)
  const initial = (await guest(route)).data
  assert.equal(initial.hostKeyPoints, undefined)
  assert.equal(initial.puzzle.bottom, null)
  assert.equal((await guest(route + '/key-points/0', 'POST')).status, 403)
  assert.equal((await host(route + '/key-points/0', 'POST')).status, 200)
  assert.equal((await guest(route)).data.keyPoints[0], opened.data.hostKeyPoints[0])
  assert.equal((await host(route + '/questions', 'POST', { question: '尝试越权说话' })).status, 403)
  assert.equal((await host(route + '/hints', 'POST', { text: '长'.repeat(21) })).status, 400)
  assert.equal((await host(route + '/hints', 'POST', { text: '注意码牌' })).status, 201)
  assert.equal((await guest(route)).data.clues[0].author, '房主')
  await guest.join(route)
  const story = await guest(route + '/stories', 'POST', { story: '第七人从河边的小门进去。' })
  assert.equal(story.status, 202)
  assert.equal((await stranger(route)).data.submissions.length, 0)
  assert.equal((await host(route)).data.submissions.length, 1)
  assert.equal((await guest(route + '/stories/' + story.data.id, 'PUT', { completion: 100, accepted: true })).status, 403)
  assert.equal((await host(route + '/stories/' + story.data.id, 'PUT', { completion: 95, accepted: true })).status, 200)
  const ended = (await guest(route)).data
  assert.equal(ended.phase, 'ended')
  assert.equal(ended.submissions[0].completion, 95)
})

test('好友私聊、邀请应答与账号封禁', async (t) => {
  const env = await fixture()
  t.after(() => env.close())
  const one = env.client(), two = env.client(), admin = env.client()
  const passphrase = 'test-social-passphrase'
  await initializeAdministrator(env.db, 'fixture_admin', passphrase)
  const a = (await one('/player/register', 'POST', { username: 'friend_one', name: '甲', password: passphrase })).data.account
  const b = (await two('/player/register', 'POST', { username: 'friend_two', name: '乙', password: passphrase })).data.account
  assert.equal((await one('/social/chat/' + b.id, 'POST', { body: '您好' })).status, 403)
  assert.equal((await one('/social/friends', 'POST', { username: b.username })).status, 201)
  assert.equal((await two('/social/friends/' + a.id, 'PUT', { action: 'accept' })).status, 200)
  assert.equal((await one('/social/chat/' + b.id, 'POST', { body: '好了没？' })).status, 201)
  assert.equal((await two('/social/friends')).data.friends[0].unread, 1)
  assert.equal((await two('/social/chat/' + a.id)).data.messages[0].body, '好了没？')
  assert.equal((await two('/social/friends')).data.friends[0].unread, 0)
  const opened = await one('/rooms', 'POST', { puzzleId: 1, pin: '0006' })
  const code = opened.data.room.code
  for (const action of ['declined', 'accepted']) {
    assert.equal((await one('/social/invites', 'POST', { code, recipientId: b.id })).status, 201)
    const notice = (await two('/social/notices')).data.notices[0]
    assert.equal((await two('/social/invites/' + notice.id, 'PUT', { action })).status, 200)
    assert.equal((await one('/social/notices')).data.notices[0].status, action)
    await one('/social/invites/' + notice.id, 'PUT', { action: 'seen' })
    assert.equal((await two('/rooms/' + code)).status, action === 'accepted' ? 200 : 423)
  }
  assert.equal((await admin('/player/login', 'POST', { username: 'fixture_admin', password: passphrase })).data.account.role, 'admin')
  assert.equal((await admin('/admin/users')).status, 200)
  assert.equal((await admin('/admin/users/' + b.id, 'PUT', { banned: true })).status, 200)
  assert.equal((await two('/social/friends')).status, 401)
  assert.equal((await two('/player/login', 'POST', { username: b.username, password: passphrase })).status, 403)
  assert.equal((await admin('/admin/users/' + b.id, 'PUT', { banned: false })).status, 200)
  assert.equal((await two('/player/login', 'POST', { username: b.username, password: passphrase })).status, 200)
})

test('AI 判定故事完成度并自动结束，AI 房主仍可公布关键点', async (t) => {
  const env = await fixture({ aiConfigured: true, judge: {
    evaluateStory: async () => ({ completion: 96, end: true }),
  } })
  t.after(() => env.close())
  const host = env.client()
  await register(host, 'ai_host', '主持人')
  const opened = await host('/rooms', 'POST', { puzzleId: 1, judgeMode: 'ai' })
  const route = '/rooms/' + opened.data.room.code
  assert.equal((await host(route + '/key-points/0', 'POST')).status, 200)
  assert.equal((await host(route + '/stories', 'POST', { story: '这是待评审的完整叙述。' })).status, 202)
  const snapshot = (await host(route)).data
  assert.equal(snapshot.phase, 'ended')
  assert.equal(snapshot.submissions[0].completion, 96)
})

test('投稿必须审核，通过后公开来源且结果只发给作者', async (t) => {
  const env = await fixture({ aiConfigured: true })
  t.after(() => env.close())
  const author = env.client(), moderator = env.client(), outsider = env.client()
  const owner = await register(author, 'post_author', '撰稿人')
  await register(outsider, 'post_viewer', '旁观者')
  const fields = { title: '审核试验', surface: '路灯逐一熄灭。', bottom: '列车经过了山谷。', keyPoints: ['列车经过'] }
  assert.equal((await env.client()('/player/submissions', 'POST', fields)).status, 401)
  const first = await author('/player/submissions', 'POST', fields)
  assert.equal(first.status, 201)
  assert.equal((await outsider('/lobby')).data.puzzles.some((puzzle) => puzzle.title === fields.title), false)
  assert.equal((await outsider('/admin/submissions?status=pending')).status, 401)
  assert.equal((await outsider('/player/submissions')).data.submissions.length, 0)
  await moderator('/admin/login', 'POST', { password: 'local-test-admin' })
  assert.equal((await moderator('/admin/submissions?status=pending')).data.submissions[0].bottom, fields.bottom)
  assert.equal((await moderator('/admin/submissions/' + first.data.id, 'PUT', { status: 'rejected' })).status, 400)
  assert.equal((await moderator('/admin/submissions/' + first.data.id, 'PUT', { status: 'rejected', note: '请加一个能核实的线索' })).status, 200)
  assert.match((await author('/player/notices')).data.notices[0].body, /请加一个能核实的线索/)
  const second = await author('/player/submissions', 'POST', fields)
  const approved = await moderator('/admin/submissions/' + second.data.id, 'PUT', { status: 'approved' })
  assert.ok(approved.data.puzzleId)
  assert.equal((await moderator('/admin/submissions/' + second.data.id, 'PUT', { status: 'approved' })).status, 409)
  const listing = (await outsider('/puzzles/' + approved.data.puzzleId)).data
  assert.equal(listing.source, 'user')
  assert.equal(listing.uploader.id, owner.id)
  assert.equal(listing.bottom, undefined)
  const inbox = (await author('/player/notices')).data
  assert.equal(inbox.unread, 2)
  assert.equal((await outsider('/player/notices')).data.unread, 0)
  await author('/player/notices/read', 'PUT', { through: inbox.notices[0].id })
  assert.equal((await author('/player/notices')).data.unread, 0)
  const otherRoom = await outsider('/rooms', 'POST', { puzzleId: listing.id, pin: '4321' })
  assert.equal((await author('/rooms/' + otherRoom.data.room.code + '/access', 'POST', { pin: '4321' })).status, 409)
  const authorRoom = await author('/rooms', 'POST', { puzzleId: listing.id, judgeMode: 'ai' })
  assert.equal(authorRoom.data.room.judgeMode, 'manual')
  assert.equal(authorRoom.data.puzzle.bottom, fields.bottom)
})

test('同局可重连、玩过后仅可主持、提前退出后看过复盘才计入', async (t) => {
  const env = await fixture()
  t.after(() => env.close())
  const host = env.client(), player = env.client(), departed = env.client(), stranger = env.client()
  for (const [i, client] of [host, player, departed, stranger].entries()) await register(client, 'repeat_' + i, '玩家' + i)
  const started = await host('/rooms', 'POST', { puzzleId: 1 })
  const roomPath = '/rooms/' + started.data.room.code
  await player.join(roomPath)
  await departed.join(roomPath)
  assert.equal((await player(roomPath)).status, 200)
  assert.equal((await departed(roomPath + '/leave', 'POST')).status, 200)
  assert.equal((await host(roomPath + '/end', 'POST')).status, 200)
  assert.equal((await stranger(roomPath)).status, 403)
  assert.ok((await player('/lobby')).data.playedIds.includes(1))
  assert.ok(!(await departed('/lobby')).data.playedIds.includes(1))
  assert.equal((await player('/rooms', 'POST', { puzzleId: 1, judgeMode: 'ai' })).status, 409)
  const hosted = await player('/rooms', 'POST', { puzzleId: 1, judgeMode: 'manual' })
  assert.equal(hosted.status, 201)
  assert.equal(hosted.data.room.judgeMode, 'manual')
  const hostedPath = '/rooms/' + hosted.data.room.code
  const reopened = await player(hostedPath)
  assert.equal(reopened.status, 200)
  assert.equal(reopened.data.viewer.isHost, true)
  assert.ok(reopened.data.puzzle.bottom)
  assert.equal((await player(hostedPath + '/hints', 'POST', { text: '留意时间' })).status, 201)
  assert.equal((await player(hostedPath + '/end', 'POST')).status, 200)
  const other = await stranger('/rooms', 'POST', { puzzleId: 1, pin: '8989' })
  const otherPath = '/rooms/' + other.data.room.code
  assert.equal((await player(otherPath + '/access', 'POST', { pin: '8989' })).status, 409)
  assert.equal((await player(otherPath + '/events')).status, 409)
  assert.ok((await departed(roomPath)).data.puzzle.bottom)
  assert.equal((await departed(otherPath + '/access', 'POST', { pin: '8989' })).status, 409)
})

test('列表缩略图可缓存，更新封面后重新生成，原图和账号接口仍禁用缓存', async () => {
  const f = await fixture()
  try {
    const url = f.url + '/api/puzzles/25/cover'
    const original = await fetch(url)
    const thumb = await fetch(url + '?size=small')
    assert.equal(original.headers.get('cache-control'), 'no-store')
    assert.equal(thumb.headers.get('content-type'), 'image/webp')
    assert.match(thumb.headers.get('cache-control'), /max-age=300/)
    assert.ok((await thumb.arrayBuffer()).byteLength < (await original.arrayBuffer()).byteLength / 3)
    const large = await fetch(url + '?size=large')
    assert.notEqual(large.headers.get('etag'), thumb.headers.get('etag'))
    f.db.exec('UPDATE puzzles SET cover=(SELECT cover FROM puzzles WHERE id=26) WHERE id=25')
    const changed = await fetch(url + '?size=small')
    assert.notEqual(changed.headers.get('etag'), thumb.headers.get('etag'))
    assert.equal((await fetch(f.url + '/api/player/session')).headers.get('cache-control'), 'no-store')
  } finally { await f.close() }
})
