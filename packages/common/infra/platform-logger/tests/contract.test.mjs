// 契约的行为判据：档位比较、保留字、可序列化归一。
//
// 这些断言都存在的原因只有一个：三类缺陷都**不报错**。写反比较方向只是「级别越调越吵」；
// 保留字被覆盖只是日志落进错档；字段不可序列化则是整条日志消失（旧实现里
// `JSON.stringify` 抛 `TypeError`，把调用方一起带走）。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  errorFieldsOf,
  isLevelEnabled,
  LOG_LEVEL_VALUE,
  normalizeLogFields,
  safeLogValue,
  toLogRecord,
} from '../shared/index.ts'

test('档位按 debug < info < warn < error 比较', () => {
  assert.equal(LOG_LEVEL_VALUE.debug < LOG_LEVEL_VALUE.info, true)
  assert.equal(LOG_LEVEL_VALUE.warn < LOG_LEVEL_VALUE.error, true)
  assert.equal(isLevelEnabled('debug', 'debug'), true)
  assert.equal(isLevelEnabled('debug', 'info'), false)
  assert.equal(isLevelEnabled('info', 'warn'), false)
  assert.equal(isLevelEnabled('warn', 'warn'), true)
  assert.equal(isLevelEnabled('error', 'warn'), true)
})

test('保留字由出口决定：调用方的 at / level / message 被丢弃', () => {
  const record = toLogRecord(
    'info',
    '真实消息',
    { at: '2020-01-01T00:00:00.000Z', level: 'error', message: '冒名顶替', routeKey: '/system' },
    '2026-12-07T01:00:00.000Z',
  )
  assert.equal(record.at, '2026-12-07T01:00:00.000Z')
  assert.equal(record.level, 'info')
  assert.equal(record.message, '真实消息')
  assert.equal(record.routeKey, '/system')
})

test('字段是平铺的，不进 fields 这一层', () => {
  const record = toLogRecord('warn', '慢查询', { durationMs: 1200 }, '2026-12-07T01:00:00.000Z')
  assert.equal(record.durationMs, 1200)
  assert.equal('fields' in record, false)
})

test('没有字段时不产生多余键', () => {
  const record = toLogRecord('debug', '只有消息', undefined, '2026-12-07T01:00:00.000Z')
  assert.deepEqual(Object.keys(record).sort(), ['at', 'level', 'message'])
})

test('undefined 字段被丢掉，与 JSON 序列化后的形状保持一致', () => {
  const record = toLogRecord('info', 'x', { present: 1, gone: undefined }, '2026-12-07T01:00:00.000Z')
  assert.equal('gone' in record, false)
  assert.equal(record.present, 1)
})

test('BigInt 转成十进制字符串，不抛错也不舍入', () => {
  const value = safeLogValue(2080523674778288136n)
  assert.equal(value, '2080523674778288136')
  const record = toLogRecord('info', 'x', { id: 2080523674778288136n }, '2026-12-07T01:00:00.000Z')
  assert.equal(JSON.stringify(record).includes('"2080523674778288136"'), true)
})

test('循环引用换成占位符，序列化不抛错', () => {
  const cyclic = { name: 'a' }
  cyclic.self = cyclic
  const value = safeLogValue(cyclic)
  assert.equal(value.name, 'a')
  assert.equal(value.self, '[Circular]')
  assert.doesNotThrow(() => JSON.stringify(value))
})

test('Error 展开成 name / message / stack，而不是空对象', () => {
  const error = new TypeError('boom')
  const shape = safeLogValue(error)
  assert.equal(shape.name, 'TypeError')
  assert.equal(shape.message, 'boom')
  assert.equal(typeof shape.stack, 'string')

  const fields = errorFieldsOf(error)
  assert.equal(fields.errorName, 'TypeError')
  assert.equal(fields.errorMessage, 'boom')
  assert.equal(typeof fields.errorStack, 'string')
})

test('非 Error 的抛出值也有可读的 errorName / errorMessage', () => {
  assert.deepEqual(errorFieldsOf('plain'), { errorName: 'string', errorMessage: 'plain' })
  assert.deepEqual(errorFieldsOf(null), { errorName: 'object', errorMessage: 'null' })
})

test('非 Error 的普通对象挂 code 时也保留（驱动与 Bun 内部错误常是普通对象）', () => {
  assert.deepEqual(errorFieldsOf({ code: 'ENOENT', path: '/x' }), {
    errorName: 'object',
    errorMessage: '[object Object]',
    errorCode: 'ENOENT'
  })
})

test('带 code 的错误保留 code，字符串与数字都归一成字符串', () => {
  const error = Object.assign(new Error('conn refused'), { code: 'ECONNREFUSED' })
  assert.equal(errorFieldsOf(error).errorCode, 'ECONNREFUSED')
  const numeric = Object.assign(new Error('db'), { code: 1045 })
  assert.equal(errorFieldsOf(numeric).errorCode, '1045')
  // 没有 code 时**不写这个键**：写 `errorCode: undefined` 会让「连接被拒」与
  // 「未知错误」在结构化日志里同形。
  assert.equal('errorCode' in errorFieldsOf(new Error('x')), false)
})

test('Date / Map / Set 有确定形状，不是 {}', () => {
  const at = new Date('2026-12-07T01:00:00.000Z')
  assert.equal(safeLogValue(at), '2026-12-07T01:00:00.000Z')
  assert.deepEqual(safeLogValue(new Map([['a', 1]])), [['a', 1]])
  assert.deepEqual(safeLogValue(new Set([1, 2])), [1, 2])
})

test('超过最大深度写成占位符，不无限展开', () => {
  let deep = {}
  let cursor = deep
  for (let i = 0; i < 20; i += 1) {
    cursor.next = {}
    cursor = cursor.next
  }
  const value = safeLogValue(deep)
  assert.equal(JSON.stringify(value).includes('[MaxDepth]'), true)
})

test('两个落点给同一份字段：保留字被剔除，且是独立副本', () => {
  const input = { level: 'error', at: 'x', message: 'y', routeKey: '/system', gone: undefined }
  const normalized = normalizeLogFields(input)
  assert.deepEqual(normalized, { routeKey: '/system' })
  // 归一必须是新对象：调用方复用自己的字段对象时，落点不能把它改脏。
  assert.equal('level' in input, true)
  assert.notEqual(normalizeLogFields(input), normalizeLogFields(input))
})

test('toLogRecord 与 normalizeLogFields 对字段的结论逐字一致', () => {
  const fields = { level: 'debug', id: 7n, nested: { a: new Date('2026-12-07T01:00:00.000Z') } }
  const record = toLogRecord('warn', 'm', fields, '2026-12-07T01:00:00.000Z')
  const normalized = normalizeLogFields(fields)
  // 固定键来自出口，其余键必须来自同一份归一 —— 任何一边多归一一次或少剔除一个字，
  // 都会让「同一次调用在运维面板与 DevTools 里字段不同」重现。
  for (const [key, value] of Object.entries(normalized)) {
    assert.deepEqual(record[key], value, `字段 ${key} 两份结论不一致`)
  }
  assert.equal(record.level, 'warn')
  assert.equal(record.id, '7')
})
