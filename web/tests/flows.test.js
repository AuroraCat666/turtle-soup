import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import path from 'node:path'
import { chromium } from 'playwright-core'
import { initDatabase } from '../../server/src/db.js'
import { createApp } from '../../server/src/app.js'
import { GameService } from '../../server/src/game.js'
import { initializeAdministrator } from '../../server/src/playerAuth.js'
import { AdminAuth } from '../../server/src/auth.js'

const passphrase = 'browser-fixture-pass'
const windowsEdge = 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'
const executablePath = process.env.BROWSER_EXECUTABLE || (process.platform === 'win32' && existsSync(windowsEdge) ? windowsEdge : undefined)
const captureDir = process.env.BROWSER_CAPTURE_DIR

async function register(page, origin, username, name) {
  await page.goto(origin + '/account?mode=register')
  await page.getByLabel('用户名').fill(username)
  await page.getByLabel('房间昵称').fill(name)
  await page.getByLabel('密码').fill(passphrase)
  await page.getByRole('button', { name: '注册并登录' }).click()
  await page.getByRole('link', { name: '个人主页与账号设置 ↗' }).waitFor()
}

test('投稿审核、系统通知、账号游玩、复盘和手机好友私聊', { timeout: 110_000 }, async () => {
  const db = initDatabase(':memory:')
  const logger = { writeAi() {}, readAi: () => [] }
  const game = new GameService({ db, judge: {}, logger })
  await initializeAdministrator(db, 'browser_admin', passphrase)
  const app = createApp({ db, game, logger, adminAuth: new AdminAuth(''), webDist: path.resolve('web/dist') })
  const server = app.listen(0, '127.0.0.1')
  await new Promise((resolve) => server.once('listening', resolve))
  const origin = 'http://127.0.0.1:' + server.address().port
  let browser
  try {
    browser = await chromium.launch({ executablePath, args: ['--disable-gpu', '--disable-breakpad'] })
    const author = await browser.newPage({ viewport: { width: 1440, height: 950 } })
    const player = await browser.newPage({ viewport: { width: 390, height: 844 } })
    const moderator = await browser.newPage()
    const anonymous = await browser.newPage()
    const errors = []
    for (const page of [author, player, moderator, anonymous]) {
      page.setDefaultTimeout(10_000)
      page.on('pageerror', (error) => errors.push(error.message))
    }
    for (const [page, minimum] of [[author, 20], [player, 14]]) {
      await page.goto(origin)
      const firstCard = page.getByRole('article').first()
      await firstCard.waitFor()
      const toolbarBottom = await page.getByRole('searchbox').evaluate((input) => input.parentElement.getBoundingClientRect().bottom)
      const firstCardTop = await firstCard.evaluate((card) => card.getBoundingClientRect().top)
      assert.ok(firstCardTop - toolbarBottom >= minimum, 'catalog toolbar needs clear space above cards')
    }
    await player.emulateMedia({ reducedMotion: 'reduce', colorScheme: 'light' })
    await player.getByRole('button', { name: '深色模式' }).click()
    assert.equal(await player.locator('html').getAttribute('data-theme'), 'dark')
    await player.getByRole('button', { name: '清汤', exact: true }).click()
    assert.match(await player.locator('article .ef-record').first().getAttribute('aria-label'), /^【清汤】/)
    await player.getByRole('button', { name: '深色模式' }).click()
    await register(author, origin, 'browser_author', '午夜投稿人')
    await register(player, origin, 'browser_player', '推理搭档')
    for (const page of [author, player]) {
      await page.goto(origin)
      const submit = page.getByRole('link', { name: '投稿汤面' })
      const random = page.getByRole('button', { name: '随机选题' })
      await submit.waitFor()
      const [left, right] = await Promise.all([submit.boundingBox(), random.boundingBox()])
      assert.ok(left && right && Math.abs(left.y - right.y) < 1)
      assert.ok(right.x - (left.x + left.width) <= 12)
    }
    await author.goto(origin + '/account')
    await author.getByRole('link', { name: '我的投稿 ↗' }).click()
    await author.getByLabel('标题', { exact: true }).fill('时刻表的最后一页')
    await author.getByLabel('汤面', { exact: true }).fill('旅客听完广播后，把时刻表翻到了最后一页。')
    await author.getByLabel('汤底', { exact: true }).fill('广播是过去的录音。他在末页发现了录音当天的旧车次。')
    await author.getByLabel('关键点', { exact: false }).fill('广播是录音')
    await author.getByRole('button', { name: '提交审核' }).click()
    await author.getByText('待审核', { exact: true }).waitFor()
    const before = await (await anonymous.request.get(origin + '/api/lobby')).json()
    assert.ok(!before.puzzles.some((puzzle) => puzzle.title === '时刻表的最后一页'))

    await moderator.goto(origin + '/admin')
    await moderator.getByLabel('管理员用户名').fill('browser_admin')
    await moderator.getByLabel('密码', { exact: true }).fill(passphrase)
    await moderator.getByRole('button', { name: /登录/ }).click()
    await moderator.getByRole('link', { name: '投稿审核' }).click()
    await moderator.getByRole('button', { name: '通过并发布' }).click()
    await moderator.getByText('已发送审核结果。').waitFor()

    await author.goto(origin + '/inbox')
    await author.getByText('投稿已通过', { exact: true }).waitFor()
    await author.getByRole('button', { name: '全部标为已读' }).click()
    await author.getByRole('button', { name: '全部标为已读' }).waitFor({ state: 'hidden' })
    await author.goto(origin)
    await author.getByRole('searchbox').fill('时刻表的最后一页')
    const card = author.getByRole('article').filter({ hasText: '时刻表的最后一页' })
    await card.getByText('用户汤面', { exact: true }).waitFor()
    await card.getByText('上传 · 午夜投稿人').waitFor()
    await card.getByRole('link', { name: '时刻表的最后一页', exact: true }).click()
    const puzzleUrl = author.url()
    await author.getByRole('link', { name: '主持自己的汤' }).click()
    await author.getByLabel('密码房').check()
    await author.getByLabel('4 位数字密码').fill('0475')
    await author.getByRole('button', { name: '创建房间并进入' }).click()
    await author.getByRole('button', { name: '给出提示' }).waitFor()
    const roomUrl = author.url()
    await anonymous.goto(roomUrl)
    await anonymous.getByRole('heading', { name: '登录后继续' }).waitFor()
    await player.goto(roomUrl)
    await player.getByLabel('4 位数字密码').fill('0475')
    await player.getByRole('button', { name: '进入房间' }).click()
    const roomTheme = player.getByRole('button', { name: '深色模式' })
    await roomTheme.click()
    assert.equal(await player.locator('html').getAttribute('data-theme'), 'dark')
    await player.reload()
    await player.getByLabel('问题', { exact: true }).waitFor()
    assert.equal(await roomTheme.getAttribute('aria-pressed'), 'true')
    await player.getByLabel('问题', { exact: true }).fill('广播是录音吗？')
    await player.getByRole('button', { name: '发送' }).click()
    await author.getByText('广播是录音吗？', { exact: true }).waitFor()
    await player.reload()
    await player.getByText('广播是录音吗？', { exact: true }).waitFor()
    author.once('dialog', (message) => message.accept())
    await author.getByRole('button', { name: '结束本局', exact: true }).click()
    await player.getByRole('heading', { name: '汤底' }).waitFor()
    await player.goto(puzzleUrl)
    await player.getByText('你已经玩过这道汤。', { exact: true }).waitFor()
    const blocked = await player.request.post(origin + '/api/rooms', { data: { puzzleId: Number(puzzleUrl.split('/').at(-1)), judgeMode: 'ai' } })
    assert.equal(blocked.status(), 409)
    await player.getByRole('link', { name: '当房主裁判' }).click()
    const mode = player.getByLabel('裁判方式')
    assert.equal(await mode.inputValue(), 'manual')
    assert.equal(await mode.locator('option').count(), 1)
    await player.getByRole('button', { name: '创建房间并进入' }).click()
    await player.getByRole('button', { name: '给出提示' }).waitFor()
    await player.getByText('查看汤底 · 仅房主可见').waitFor()
    await player.goto(roomUrl)
    await player.getByRole('heading', { name: '汤底' }).waitFor()

    await author.goto(origin + '/friends')
    await author.getByRole('button', { name: /添加好友/ }).click()
    await author.getByLabel('添加好友').fill('browser_player')
    await author.getByRole('button', { name: '发送申请' }).click()
    await player.goto(origin + '/friends')
    await player.getByRole('button', { name: /申请/ }).click()
    await player.getByRole('button', { name: '接受', exact: true }).click()
    await player.getByRole('button', { name: '好友', exact: true }).click()
    await player.getByRole('button', { name: /午夜投稿人/ }).click()
    await player.getByLabel('聊天消息').fill('下一局见。')
    await player.getByRole('button', { name: '发送', exact: true }).click()
    await author.getByRole('button', { name: '好友', exact: true }).click()
    await author.getByRole('button', { name: /推理搭档/ }).click()
    await author.getByText('下一局见。', { exact: true }).waitFor()
    await author.getByLabel('聊天消息').fill('好，我先挑个没玩过的。')
    await author.getByRole('button', { name: '发送', exact: true }).click()
    await player.getByText('好，我先挑个没玩过的。', { exact: true }).waitFor()
    if (captureDir) {
      await author.screenshot({ path: path.join(captureDir, 'friends-desktop.png') })
      await player.screenshot({ path: path.join(captureDir, 'friends-mobile.png') })
    }
    await player.getByRole('button', { name: '返回好友列表' }).click()
    await player.getByRole('button', { name: /午夜投稿人/ }).waitFor()
    assert.equal(await player.evaluate(() => document.documentElement.scrollWidth), 390)
    assert.deepEqual(errors, [])
  } finally {
    await browser?.close()
    game.close()
    await new Promise((resolve) => server.close(resolve))
    db.close()
  }
})
