// 两个落点的行为判据：一个写 NDJSON，一个写 console。
//
// 落点分开测，因为它们的**共同点**（档位、字段形状）已经由 contract.test.mjs 钉住；
// 这里只回答各自独有的问题：
//   * backend：一行一条、可 `JSON.parse`、error 走 stderr、消息里的换行不会切坏记录；
//   * frontend：调用了对应档位的 console 方法、禁用档位一条都不打、对象原样交给 DevTools。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createStdoutLogger } from '../backend/index.ts'
import { createConsoleLogger } from '../frontend/index.ts'

function captureStdout(level) {
  const out = []
  const err = []
  const logger = createStdoutLogger({
    level,
    now: () => new Date('2026-12-07T01:00:00.000Z'),
    writeOut: (line) => out.push(line),
    writeErr: (line) => err.push(line)
  })
  return { logger, out, err }
}

test('后端：一行一条 JSON，且每一行都能解析', () => {
  const { logger, out } = captureStdout('debug')
  logger.info('启动完成', { pid: 42 })
  logger.debug('预热', { step: 1 })
  assert.equal(out.length, 2)
  for (const line of out) {
    assert.equal(line.endsWith('\n'), true)
    assert.equal(line.trimEnd().includes('\n'), false, '一条记录里不许有裸换行')
  }
  const [first] = out.map((line) => JSON.parse(line))
  assert.equal(first.at, '2026-12-07T01:00:00.000Z')
  assert.equal(first.level, 'info')
  assert.equal(first.message, '启动完成')
  assert.equal(first.pid, 42)
})

test('后端：消息里的换行被转义，不会被采集端切成两条', () => {
  const { logger, out } = captureStdout('info')
  logger.info('第一行\n第二行')
  const lines = out.join('').split('\n').filter((line) => line.length > 0)
  assert.equal(lines.length, 1)
  assert.equal(JSON.parse(lines[0]).message, '第一行\n第二行')
})

test('后端：error 走 stderr，其余走 stdout', () => {
  const { logger, out, err } = captureStdout('debug')
  logger.warn('注意')
  logger.error('失败', { code: 500 })
  assert.equal(out.length, 1)
  assert.equal(JSON.parse(out[0]).level, 'warn')
  assert.equal(err.length, 1)
  assert.equal(JSON.parse(err[0]).level, 'error')
})

test('后端：低于档位的一条都不产出', () => {
  const { logger, out, err } = captureStdout('warn')
  logger.debug('d')
  logger.info('i')
  assert.equal(out.length, 0)
  assert.equal(err.length, 0)
  logger.warn('w')
  assert.equal(out.length, 1)
})

test('前端：按档位调用对应 console 方法，且不串档', () => {
  const calls = []
  const sink = {
    debug: (...args) => calls.push(['debug', ...args]),
    info: (...args) => calls.push(['info', ...args]),
    warn: (...args) => calls.push(['warn', ...args]),
    error: (...args) => calls.push(['error', ...args])
  }
  const logger = createConsoleLogger({ level: 'debug', prefix: 'host', sink })
  logger.debug('d')
  logger.info('i')
  logger.warn('w')
  logger.error('e')
  assert.deepEqual(calls.map((call) => call[0]), ['debug', 'info', 'warn', 'error'])
  assert.equal(calls[0][1], '[host] d')
})

test('前端：低于档位的一条都不打', () => {
  const calls = []
  const sink = {
    debug: (...args) => calls.push(args),
    info: (...args) => calls.push(args),
    warn: (...args) => calls.push(args),
    error: (...args) => calls.push(args)
  }
  const logger = createConsoleLogger({ level: 'warn', sink })
  logger.debug('d')
  logger.info('i')
  assert.equal(calls.length, 0)
})

test('前端：字段以对象交给 DevTools，不是 JSON 字符串', () => {
  const calls = []
  const sink = {
    debug: () => {},
    info: (...args) => calls.push(args),
    warn: () => {},
    error: () => {}
  }
  const logger = createConsoleLogger({ level: 'info', sink })
  logger.info('请求失败', { status: 500n, error: new TypeError('boom') })
  assert.equal(calls.length, 1)
  const [, payload] = calls[0]
  assert.equal(typeof payload, 'object')
  // BigInt 在这里也被归一成字符串：DevTools 展开时不会看到 `500n`
  assert.equal(payload.status, '500')
  assert.equal(payload.error.name, 'TypeError')
})

test('前端：没有字段时只传一个参数', () => {
  const calls = []
  const sink = { debug: () => {}, info: (...args) => calls.push(args), warn: () => {}, error: () => {} }
  createConsoleLogger({ sink }).info('只有消息')
  assert.deepEqual(calls, [['只有消息']])
})

test('前端：保留字字段不落到 DevTools（否则会多出一个冒名的 level）', () => {
  const calls = []
  const sink = { debug: () => {}, info: (...args) => calls.push(args), warn: () => {}, error: () => {} }
  const logger = createConsoleLogger({ level: 'info', sink })
  logger.info('x', { level: 'error', at: '2020-01-01', message: '冒名', ok: 1 })
  assert.deepEqual(calls, [['x', { ok: 1 }]])
})

test('同一个调用序列在两个落点上产生同一组 (level, message, fields)', () => {
  // 「前后端统一抽象」的可执行判据：档位过滤与字段归一只有一份实现
  // （`shared/core.ts` 的 `createLogger`），两个落点只是 sink。如果哪天有人在
  // 某一边重新实现了 `emit`，这条用例会最先红 —— 只要那份实现在任何一个
  // 保留字 / `undefined` / `BigInt` 上少归一一步。
  const fields = { level: 'error', at: '2020-01-01', message: '冒名', routeKey: '/system', big: 7n, gone: undefined }

  const { logger: backend, out, err } = captureStdout('debug')
  const calls = []
  const consoleSink = {
    debug: (...args) => calls.push(['debug', ...args]),
    info: (...args) => calls.push(['info', ...args]),
    warn: (...args) => calls.push(['warn', ...args]),
    error: (...args) => calls.push(['error', ...args])
  }
  const frontend = createConsoleLogger({ level: 'debug', sink: consoleSink })

  for (const logger of [backend, frontend]) {
    logger.debug('d', fields)
    logger.info('i', fields)
    logger.warn('w', fields)
    logger.error('e', fields)
  }

  const backendRecords = [...out, ...err].map((line) => JSON.parse(line))
  // console 侧的形状是 `[level, text, payload]`：`text` 就是消息（这里没配前缀）。
  const frontendRecords = calls.map(([level, text, payload]) => ({ level, message: text, ...payload }))
  const shapeOf = ({ at, level, message, ...rest }) => ({ level, message, rest })

  assert.equal(backendRecords.length, 4)
  assert.equal(frontendRecords.length, 4)
  assert.deepEqual(backendRecords.map(shapeOf), frontendRecords.map(shapeOf))
  // 保留字在两个落点都没落下来，`BigInt` / `undefined` 的结论也一致。
  assert.deepEqual(Object.keys(backendRecords[0]).sort(), ['at', 'big', 'level', 'message', 'routeKey'])
})

test('前端：字段全被剔除时不传第二个参数', () => {
  const calls = []
  const sink = { debug: () => {}, info: (...args) => calls.push(args), warn: () => {}, error: () => {} }
  createConsoleLogger({ sink }).info('x', { level: 'error' })
  assert.deepEqual(calls, [['x']])
})
