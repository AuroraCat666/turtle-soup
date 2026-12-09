import path from 'node:path'
import { fileURLToPath } from 'node:url'
import dotenv from 'dotenv'

const serverDir = path.dirname(fileURLToPath(import.meta.url))
export const projectRoot = path.resolve(serverDir, '..', '..')

dotenv.config({ path: path.join(projectRoot, '.env') })

const dataDir = path.resolve(projectRoot, process.env.DATA_DIR || './data')

export const config = {
  port: Number(process.env.PORT || 3000),
  host: process.env.HOST || '0.0.0.0',
  dataDir,
  dbPath: path.join(dataDir, 'game.db'),
  logDir: path.join(dataDir, 'logs'),
  trustProxy: Math.max(0, Number.parseInt(process.env.TRUST_PROXY_HOPS, 10) || 0),
  adminPassword: process.env.ADMIN_PASSWORD || '',
  ai: {
    baseUrl: (process.env.AI_BASE_URL || '').trim(),
    apiKey: (process.env.AI_API_KEY || '').trim(),
    model: (process.env.AI_MODEL || '').trim(),
    timeoutMs: Math.max(1000, Number(process.env.AI_TIMEOUT_MS || 20000)),
    reasoningEffort: (process.env.AI_REASONING_EFFORT || '').trim(),
  },
}

export function isAiConfigured() {
  return Boolean(config.ai.baseUrl && config.ai.apiKey && config.ai.model)
}
