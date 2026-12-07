import { describe, expect, test } from 'bun:test'
import { queryOf } from '../backend/route.ts'

const parse = (search: string) => queryOf(new URLSearchParams(search))

describe('隧道列表的查询串', () => {
  test('空串 → 空对象（全部回落引擎默认）', () => {
    expect(parse('')).toEqual({})
  })

  test('合法值逐项透传', () => {
    expect(parse('search=web&visibility=public&sort=port&order=desc&page=2&pageSize=20')).toEqual({
      search: 'web',
      visibility: 'public',
      sort: 'port',
      order: 'desc',
      page: 2,
      pageSize: 20,
    })
  })

  test('非法值省略而不是报错：页面不该因为手改 URL 就白屏', () => {
    expect(parse('visibility=secret&sort=foo&order=up&page=0&pageSize=-3')).toEqual({})
  })

  test('空白检索词当成没写', () => {
    expect(parse('search=%20%20')).toEqual({})
  })

  test('只取第一个值：重复键不能变成数组', () => {
    expect(parse('sort=alias&sort=port')).toEqual({ sort: 'alias' })
  })
})
