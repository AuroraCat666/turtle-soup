import test from 'node:test'
import assert from 'node:assert/strict'
import { Judge, hashQuestion, normalizeQuestion, parseJudgeOutput } from '../src/judge.js'

const puzzle = {
  id: 1,
  title: '测试汤',
  surface: '汤面',
  bottom: '汤底事实。',
  keyPoints: ['关键事实'],
}

const AI_CONFIG = {
  baseUrl: 'http://example.test/v1',
  apiKey: 'test-key',
  model: 'test-model',
}

function quietLogger() {
  return {
    entries: [],
    writeAi(entry) {
      this.entries.push(entry)
    },
  }
}

test('问题归一化会忽略空白与标点，并生成稳定哈希', () => {
  assert.equal(normalizeQuestion(' 他 是  不是 ？'), '他是不是')
  assert.equal(hashQuestion('他 是 不是？'), hashQuestion('他是不是'))
  assert.notEqual(hashQuestion('他是不是'), hashQuestion('他不是'))
})

test('裁判输出只接受协议字段和枚举答案', () => {
  assert.deepEqual(parseJudgeOutput('{"answer":"关键"}'), {
    answer: '关键',
    isKey: true,
    requestEnd: false,
  })
  assert.deepEqual(parseJudgeOutput('{"answer":"不是","key":true}'), {
    answer: '不是',
    isKey: true,
    requestEnd: false,
  })
  assert.deepEqual(parseJudgeOutput('{"answer":"是","request_end":true}'), {
    answer: '是',
    isKey: false,
    requestEnd: true,
  })
  assert.equal(parseJudgeOutput('{"answer":"结束"}'), null)
  assert.equal(parseJudgeOutput('{"answer":"是","reason":"x"}'), null)
  assert.equal(parseJudgeOutput('{"answer":"是","key":"yes"}'), null)
  assert.equal(parseJudgeOutput('答案是“是”'), null)
  assert.equal(parseJudgeOutput('```json\n{"answer":"是"}\n```'), null)
})

test('脏输出重试一次仍失败时返回无关兜底并记录原始输出', async () => {
  let calls = 0
  const logger = quietLogger()
  const judge = new Judge({
    aiConfig: AI_CONFIG,
    logger,
    timeoutMs: 1000,
    callModel: async () => {
      calls += 1
      return calls === 1 ? '不是 JSON' : '{"answer":"随便"}'
    },
  })
  const result = await judge.judge({ roomId: 1, puzzle, question: '他开心吗', context: [] })
  assert.equal(result.answer, '无关')
  assert.equal(result.notice, '系统繁忙，请重新提问')
  assert.equal(calls, 2)
  assert.equal(logger.entries.length, 1)
  assert.equal(logger.entries[0].fallback, true)
  assert.equal(logger.entries[0].rawOutputs.length, 2)
})

test('第一次脏输出、第二次合法时成功返回并标记重试', async () => {
  let calls = 0
  const logger = quietLogger()
  const judge = new Judge({
    aiConfig: AI_CONFIG,
    logger,
    timeoutMs: 1000,
    callModel: async () => {
      calls += 1
      return calls === 1 ? '{"answer":"未定义"}' : '{"answer":"是"}'
    },
  })
  const result = await judge.judge({ roomId: 2, puzzle, question: '他用了伞吗', context: [] })
  assert.equal(result.answer, '是')
  assert.equal(calls, 2)
  assert.equal(logger.entries[0].retried, true)
})

test('同一问题的答案会缓存，不再重复调用模型', async () => {
  let calls = 0
  const judge = new Judge({
    aiConfig: AI_CONFIG,
    logger: quietLogger(),
    timeoutMs: 1000,
    callModel: async () => {
      calls += 1
      return '{"answer":"关键"}'
    },
  })
  const first = await judge.judge({ roomId: 3, puzzle, question: '她够不到按钮吗', context: [] })
  const second = await judge.judge({ roomId: 3, puzzle, question: '她 够不到按钮 吗？', context: [] })
  assert.equal(first.answer, '关键')
  assert.equal(second.answer, '关键')
  assert.equal(second.cached, true)
  assert.equal(calls, 1)
})

test('同一问题并发请求共用同一次模型调用', async () => {
  let calls = 0
  let release
  const waiting = new Promise((resolve) => {
    release = resolve
  })
  const judge = new Judge({
    aiConfig: AI_CONFIG,
    logger: quietLogger(),
    timeoutMs: 1000,
    callModel: async () => {
      calls += 1
      await waiting
      return '{"answer":"不是"}'
    },
  })
  const first = judge.judge({ roomId: 4, puzzle, question: '这是白天吗', context: [] })
  const second = judge.judge({ roomId: 4, puzzle, question: '这是白天吗？', context: [] })
  await new Promise((resolve) => setImmediate(resolve))
  assert.equal(calls, 1)
  release()
  const [one, two] = await Promise.all([first, second])
  assert.equal(one.answer, '不是')
  assert.equal(two.answer, '不是')
  assert.equal(two.shared, true)
})

test('有不同上下文的同一句问题不会跨房间复用', async () => {
  const judge = new Judge({
    aiConfig: { baseUrl: 'fixture', apiKey: 'test-key', model: 'fixture' },
    logger: { writeAi() {} },
    callModel: async ({ messages }) => JSON.stringify({ answer: messages.at(-1).content.includes('角色甲') ? '是' : '不是' }),
  })
  const puzzle = { id: 1, title: '测试', surface: '街角有两个人。', bottom: '两人去处不同。', keyPoints: [] }
  const input = { puzzle, question: '他去了车站吗？' }
  const a = await judge.judge({ ...input, roomId: 'FIRST', context: [{ question: '角色甲', answer: '是' }] })
  const b = await judge.judge({ ...input, roomId: 'SECOND', context: [{ question: '角色乙', answer: '是' }] })
  assert.equal(a.answer, '是')
  assert.equal(b.answer, '不是')
  assert.equal(b.cached, false)
})

test('上游回显密钥时禁止发布线索和记录原始响应', async () => {
  const logger = quietLogger()
  const judge = new Judge({ aiConfig: AI_CONFIG, logger,
    callModel: async () => JSON.stringify({ clue: AI_CONFIG.apiKey }) })
  await assert.rejects(judge.generateClue({ roomId: 1, puzzle, context: [] }))
  assert.equal(logger.entries.length, 1)
  assert.ok(!JSON.stringify(logger.entries).includes(AI_CONFIG.apiKey))
})
