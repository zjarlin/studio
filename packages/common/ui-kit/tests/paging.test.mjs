// 后端 `PageResult.total` 是字符串（Kotlin Long），Element Plus 只认 number：
// 传字符串不会报错，只是判成「没传 total」，静默吞掉整条分页栏。
// 这里钉住「字符串也要变成合法 number」以及「垃圾值退化成 0 而不是 NaN」。
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { pageTotal } from '../frontend/utils/paging.ts'

test('后端的字符串 total 被收敛成 number', () => {
  assert.equal(pageTotal('20'), 20)
  assert.equal(pageTotal(' 20 '), 20)
  assert.equal(pageTotal(20), 20)
  assert.equal(pageTotal(0), 0)
})

test('超出安全整数的计数退化成有限数，不返回 NaN 或负值', () => {
  assert.equal(pageTotal('9223372036854775807'), 9223372036854775807)
  assert.ok(Number.isFinite(pageTotal('9223372036854775807')))
  assert.equal(pageTotal(-1), 0)
  assert.equal(pageTotal('-1'), 0)
  assert.equal(pageTotal('abc'), 0)
  assert.equal(pageTotal(''), 0)
  assert.equal(pageTotal(undefined), 0)
  assert.equal(pageTotal(null), 0)
  assert.equal(pageTotal(Number.NaN), 0)
  assert.equal(pageTotal(Number.POSITIVE_INFINITY), 0)
})

test('小数计数截断成整数页数语义', () => {
  assert.equal(pageTotal('3.9'), 3)
  assert.equal(pageTotal(3.9), 3)
})
