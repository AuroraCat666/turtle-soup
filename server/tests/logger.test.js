import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AppLogger } from '../src/logger.js'

test('新旧日志都过滤密钥、上游正文和损坏的记录', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'turtle-log-'))
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }))
  const sentinel = 'test-private-value'
  const logger = new AppLogger(dir, sentinel)
  const entry = { question: sentinel, rawOutputs: ['upstream body'], error: 'Bearer example_token' }
  logger.writeAi(entry)
  assert.doesNotMatch(fs.readFileSync(logger.aiFile(), 'utf8'), /test-private-value|upstream body|example_token/)
  fs.appendFileSync(logger.aiFile(), JSON.stringify(entry) + '\n' + sentinel + '\n')
  const rows = logger.readAi()
  assert.equal(rows.length, 3)
  assert.equal(rows[0].parseError, true)
  assert.doesNotMatch(JSON.stringify(rows), /test-private-value|upstream body|example_token/)
})
