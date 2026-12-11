// formatTime 的 token 大小写契约：年/日大小写等价，月与分、秒与毫秒大小写有语义差别。
// 这段实现此前只认小写 y/d，默认串却是大写 YYYY/DD，导致默认调用漏替换年份和日期，
// 调用方被迫各自传小写格式绕坑。用例钉死修复后的口径，避免再次退化成字面量。
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { formatTime } from '../frontend/time/format-time.ts'

// 本地时区构造，断言只依赖 getFullYear/getMonth/... 的本地读数，不与 CI 时区耦合。
const sample = new Date(2026, 10, 19, 8, 5, 3, 456)
const y = String(sample.getFullYear())
const M = String(sample.getMonth() + 1).padStart(2, '0')
const D = String(sample.getDate()).padStart(2, '0')
const H = String(sample.getHours()).padStart(2, '0')
const mi = String(sample.getMinutes()).padStart(2, '0')
const s = String(sample.getSeconds()).padStart(2, '0')
const expected = `${y}-${M}-${D} ${H}:${mi}:${s}`

test('默认格式用大写 YYYY/DD，年份与日期都被替换成数字', () => {
  const out = formatTime(sample)
  assert.equal(out, expected)
  assert.ok(!out.includes('YYYY'), '年份未被替换，仍残留 YYYY 字面量')
  assert.ok(!out.includes('DD'), '日期未被替换，仍残留 DD 字面量')
})

test('小写 yyyy/dd 与大写 YYYY/DD 等价（历史调用不回归）', () => {
  assert.equal(formatTime(sample, 'yyyy-MM-dd HH:mm:ss'), expected)
  assert.equal(formatTime(sample, 'YYYY-MM-DD HH:mm:ss'), expected)
})

test('混用大小写年/日也能解析', () => {
  assert.equal(formatTime(sample, 'yyyy-MM-DD HH:mm:ss'), expected)
  assert.equal(formatTime(sample, 'YYYY-MM-dd HH:mm:ss'), expected)
})

test('月 M 与分 m 大小写语义不同，不可互换', () => {
  assert.equal(formatTime(sample, 'YYYY/MM/dd HH:mm:ss'), `${y}/${M}/${D} ${H}:${mi}:${s}`)
  // mm 是分、MM 是月；同一格式串里两者必须各取其值。
  assert.equal(formatTime(sample, 'mm:MM'), `${mi}:${M}`)
})

test('秒 s 与毫秒 S 大小写语义不同，不可互换', () => {
  assert.equal(formatTime(sample, 'ss'), s)
  assert.equal(formatTime(sample, 'S'), String(sample.getMilliseconds()))
  // 大写 S 不该被当成秒（否则 456 毫秒会显示成 03 秒）。
  assert.notEqual(formatTime(sample, 'S'), s)
})

test('空值给空字符串', () => {
  assert.equal(formatTime(''), '')
  assert.equal(formatTime(null), '')
  assert.equal(formatTime(undefined), '')
})
