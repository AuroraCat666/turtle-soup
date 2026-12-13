import os from 'node:os'
import path from 'node:path'
import { config, projectRoot, isAiConfigured } from './config.js'
import { initDatabase } from './db.js'
import { AppLogger } from './logger.js'
import { Judge } from './judge.js'
import { GameService } from './game.js'
import { AdminAuth } from './auth.js'
import { initializeAdministrator } from './playerAuth.js'
import { createApp } from './app.js'

const logger = new AppLogger(config.logDir, config.ai.apiKey)
const db = initDatabase(config.dbPath)
await initializeAdministrator(db, process.env.INITIAL_ADMIN_USERNAME, process.env.INITIAL_ADMIN_PASSWORD)
const aiConfigured = isAiConfigured()
const judge = new Judge({
  aiConfig: config.ai,
  logger,
  timeoutMs: config.ai.timeoutMs,
})
const game = new GameService({ db, judge, logger, aiConfigured })
const adminAuth = new AdminAuth(config.adminPassword)
const app = createApp({
  db,
  game,
  logger,
  adminAuth,
  trustProxy: config.trustProxy,
  webDist: path.join(projectRoot, 'web', 'dist'),
})

if (!aiConfigured) {
  console.warn('[警告] AI 未配置，新房间将使用房主裁判。请检查 .env 中的 AI_BASE_URL / AI_API_KEY / AI_MODEL。')
}
if (!config.adminPassword) {
  console.warn('[提示] 未启用旧版管理口令，管理后台使用管理员账号登录。')
}

const server = app.listen(config.port, config.host, () => {
  const addresses = []
  for (const values of Object.values(os.networkInterfaces())) {
    for (const item of values || []) {
      if (item.family === 'IPv4' && !item.internal) addresses.push(item.address)
    }
  }
  console.log(`海龟汤房间已启动：http://localhost:${config.port}`)
  for (const address of addresses) console.log(`局域网访问：http://${address}:${config.port}`)
  console.log(`管理端：http://localhost:${config.port}/admin`)
})

server.keepAliveTimeout = 65_000

function shutdown(signal) {
  console.log(`\n收到 ${signal}，正在关闭服务…`)
  game.close()
  server.close(() => {
    db.close()
    process.exit(0)
  })
  setTimeout(() => process.exit(1), 5000).unref()
}

process.on('SIGINT', () => shutdown('SIGINT'))
process.on('SIGTERM', () => shutdown('SIGTERM'))
