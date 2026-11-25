import test from 'node:test'
import assert from 'node:assert/strict'
import { API_MATRIX_PAGE_SIZE, matrixPage } from '../frontend/api-matrix.mjs'

const range = (count) => Array.from({ length: count }, (_, index) => index + 1)

test('首页按每页条数切片，并给出 1 起的序号区间', () => {
  const result = matrixPage(range(10), 1, 4)
  assert.deepEqual(result.items, [1, 2, 3, 4])
  assert.equal(result.page, 1)
  assert.equal(result.pageCount, 3)
  assert.equal(result.total, 10)
  assert.equal(result.start, 1)
  assert.equal(result.end, 4)
})

test('末页只返回剩余条目', () => {
  const result = matrixPage(range(10), 3, 4)
  assert.deepEqual(result.items, [9, 10])
  assert.equal(result.start, 9)
  assert.equal(result.end, 10)
})

test('页码越界收敛到最后一页，而不是给空网格', () => {
  const result = matrixPage(range(5), 99, 2)
  assert.equal(result.page, 3)
  assert.deepEqual(result.items, [5])
})

test('页码小于 1 或非数字收敛到第一页', () => {
  for (const page of [0, -3, Number.NaN, undefined, 'x']) {
    assert.equal(matrixPage(range(5), page, 2).page, 1)
  }
})

test('空列表仍然是一页，序号区间为 0', () => {
  const result = matrixPage([], 4, 12)
  assert.deepEqual(result.items, [])
  assert.equal(result.pageCount, 1)
  assert.equal(result.page, 1)
  assert.equal(result.total, 0)
  assert.equal(result.start, 0)
  assert.equal(result.end, 0)
})

test('每页条数非法时回落到默认值', () => {
  for (const size of [0, -1, 1.5, Number.NaN, undefined]) {
    assert.equal(matrixPage(range(3), 1, size).items.length, 3, String(size))
  }
  assert.equal(matrixPage(range(API_MATRIX_PAGE_SIZE * 2), 1).items.length, API_MATRIX_PAGE_SIZE)
})
