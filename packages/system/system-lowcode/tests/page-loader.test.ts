import { expect, test } from 'bun:test'
import { loadAllResourcePages, RESOURCE_LIST_PAGE_SIZE } from '../frontend/page-loader.ts'

test('全量加载按宿主允许的页大小读取全部部门', async () => {
  const source = Array.from({ length: 205 }, (_, index) => ({ id: index + 1 }))
  const calls: { pageNo: number; pageSize: number }[] = []
  const rows = await loadAllResourcePages(async (pageNo, pageSize) => {
    calls.push({ pageNo, pageSize })
    const from = (pageNo - 1) * pageSize
    return { list: source.slice(from, from + pageSize), total: source.length }
  })
  expect(rows).toEqual(source)
  expect(calls).toEqual([
    { pageNo: 1, pageSize: RESOURCE_LIST_PAGE_SIZE },
    { pageNo: 2, pageSize: RESOURCE_LIST_PAGE_SIZE },
    { pageNo: 3, pageSize: RESOURCE_LIST_PAGE_SIZE },
  ])
  expect(calls.every(call => call.pageSize <= 200)).toBe(true)
})

test('空树只请求一次且不越界', async () => {
  const calls: number[] = []
  const rows = await loadAllResourcePages(async (pageNo) => {
    calls.push(pageNo)
    return { list: [], total: 0 }
  })
  expect(rows).toEqual([])
  expect(calls).toEqual([1])
})
