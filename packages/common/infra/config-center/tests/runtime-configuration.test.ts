import { describe, expect, test } from 'bun:test'
import {
  decodeRuntimeConfigurationValue,
  RuntimeConfigurationService,
} from '../backend/infra-config/runtime-configuration.ts'
import type { ConfigCenterDb } from '../backend/infra-config/service.ts'

interface QueryCall {
  readonly model: string
  readonly projection: readonly string[]
  readonly input: unknown
}

function centerWith(rows: readonly Record<string, unknown>[], calls: QueryCall[] = []): ConfigCenterDb {
  return {
    queries: ((model: string, projection: readonly string[]) => ({
      list: async (input: unknown) => {
        calls.push({ model, projection, input })
        return rows
      },
    })) as unknown as ConfigCenterDb['queries'],
  }
}

describe('RuntimeConfigurationService', () => {
  test('只读 ui 分类，按 id 升序，键名逐字保留', async () => {
    const calls: QueryCall[] = []
    const service = new RuntimeConfigurationService(centerWith([
      { key: 'title', value: '水处理' },
      { key: 'login', value: '{"layout":"centered"}' },
    ], calls))

    await expect(service.read()).resolves.toEqual({
      title: '水处理',
      login: { layout: 'centered' },
    })

    expect(calls).toEqual([{
      model: 'SystemConfig',
      projection: ['key', 'value'],
      input: {
        filters: [{ kind: 'equals', property: 'category', value: 'ui' }],
        orders: [{ property: 'id', direction: 'asc' }],
      },
    }])
  })

  test('空键与纯空白键不进响应，值仍按约定解码', async () => {
    const service = new RuntimeConfigurationService(centerWith([
      { key: '', value: 'ignored' },
      { key: '   ', value: 'ignored' },
      { key: 'showTagsView', value: 'false' },
      { key: 'devtools', value: 'null' },
      { key: 'locale', value: ' zh-CN ' },
    ]))

    expect(await service.read()).toEqual({
      showTagsView: false,
      devtools: null,
      locale: ' zh-CN ',
    })
  })

  test('同键多行时后者覆盖前者，与 Object.fromEntries 的顺序一致', async () => {
    const service = new RuntimeConfigurationService(centerWith([
      { key: 'title', value: 'first' },
      { key: 'title', value: 'second' },
    ]))

    expect(await service.read()).toEqual({ title: 'second' })
  })

  test('配置读取命中 TTL 缓存，重复读取不再查询数据库', async () => {
    const calls: QueryCall[] = []
    const service = new RuntimeConfigurationService(centerWith([
      { key: 'title', value: '水处理' },
    ], calls))

    expect(await service.read()).toEqual({ title: '水处理' })
    expect(await service.read()).toEqual({ title: '水处理' })
    expect(calls).toHaveLength(1)
  })

  test('查询失败原样上抛，不回落成空对象', async () => {
    const db: ConfigCenterDb = {
      queries: (() => ({ list: async () => { throw new Error('no such table') } })) as unknown as ConfigCenterDb['queries'],
    }

    await expect(new RuntimeConfigurationService(db).read()).rejects.toThrow('no such table')
  })
})

describe('decodeRuntimeConfigurationValue', () => {
  test('布尔与 null 是字面量，不是字符串', () => {
    expect(decodeRuntimeConfigurationValue('true')).toBe(true)
    expect(decodeRuntimeConfigurationValue(' false ')).toBe(false)
    expect(decodeRuntimeConfigurationValue('null')).toBeNull()
  })

  test('对象与数组按 JSON 解析', () => {
    expect(decodeRuntimeConfigurationValue('{"layout":"centered"}')).toEqual({ layout: 'centered' })
    expect(decodeRuntimeConfigurationValue('["a","b"]')).toEqual(['a', 'b'])
  })

  test('损坏的 JSON 回落原文，纯字符串与数字文本保持字符串', () => {
    expect(decodeRuntimeConfigurationValue('{oops')).toBe('{oops')
    expect(decodeRuntimeConfigurationValue('水处理')).toBe('水处理')
    // 标题不会被误解析成数字：只有 `{` / `[` 开头才进 JSON.parse。
    expect(decodeRuntimeConfigurationValue('2002')).toBe('2002')
  })

  test('19 位编号文本不经过 number', () => {
    const id = '9223372036854775807'
    expect(decodeRuntimeConfigurationValue(id)).toBe(id)
  })
})
