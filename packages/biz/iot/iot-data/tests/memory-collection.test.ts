import { describe, expect, test } from 'bun:test'
import { createMemoryDeviceCollection, stringifySampleValue } from '../frontend/standalone/memory-collection.ts'

describe('MemoryDeviceCollection', () => {
  test('push 继承批次 deviceId、补齐采集时间并按时间倒序分页', async () => {
    const collection = createMemoryDeviceCollection({
      now: () => '2026-12-07T10:00:00.000Z'
    })
    collection.push({
      deviceId: 'dev-1',
      collectedAt: '2026-12-07T09:00:00.000Z',
      samples: [
        { attributeKey: 'temperature', attributeValue: 23.5 },
        { attributeKey: 'pressure', attributeValue: 0.6, uploadTime: '2026-12-07T09:30:00.000Z' }
      ]
    })
    collection.push({
      deviceId: 'dev-2',
      samples: [{ attributeKey: 'level', attributeValue: true }]
    })

    const page = await collection.page({ pageNo: 1, pageSize: 2 })
    expect(page.total).toBe(3)
    expect(page.list.map((row) => row.attributeKey)).toEqual(['level', 'pressure'])
    expect(page.list[0]?.deviceId).toBe('dev-2')
    expect(page.list[0]?.uploadTime).toBe('2026-12-07T10:00:00.000Z')
    expect(page.list[1]?.deviceId).toBe('dev-1')
    expect(page.list[1]?.attributeValue).toBe('0.6')
  })

  test('过滤语义：设备编号等值、属性标识子串、时间闭区间', async () => {
    const collection = createMemoryDeviceCollection({
      initial: [
        { id: '1', deviceId: 'dev-1', attributeKey: 'temperature', attributeValue: '20', uploadTime: '2026-12-07T08:00:00.000Z' },
        { id: '2', deviceId: 'dev-1', attributeKey: 'pressure', attributeValue: '0.5', uploadTime: '2026-12-07T09:00:00.000Z' },
        { id: '3', deviceId: 'dev-2', attributeKey: 'temperature', attributeValue: '30', uploadTime: '2026-12-07T10:00:00.000Z' }
      ]
    })

    expect((await collection.page({ deviceId: 'dev-1' })).total).toBe(2)
    expect((await collection.page({ attributeKey: 'TEMP' })).total).toBe(2)
    expect((await collection.page({ from: '2026-12-07T08:30:00.000Z', to: '2026-12-07T09:30:00.000Z' })).total).toBe(1)
    expect((await collection.page({ deviceId: 'dev-1', attributeKey: 'temp' })).list.map((row) => row.id)).toEqual(['1'])
  })

  test('subscribe 收到原始批次；退订后不再收到', async () => {
    const collection = createMemoryDeviceCollection()
    const batches: string[] = []
    const off = collection.subscribe((batch) => {
      batches.push(batch.samples.map((sample) => sample.attributeKey).join(','))
    })
    collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    collection.push({ samples: [{ attributeKey: 'b', attributeValue: 2 }] })
    off()
    collection.push({ samples: [{ attributeKey: 'c', attributeValue: 3 }] })
    expect(batches).toEqual(['a', 'b'])
    expect((await collection.page()).total).toBe(3)
  })

  test('get 找不到返回 undefined；list 不翻页', async () => {
    const collection = createMemoryDeviceCollection({
      initial: [
        { id: 'a', attributeKey: 'x', attributeValue: '1', uploadTime: '2026-12-07T08:00:00.000Z' },
        { id: 'b', attributeKey: 'x', attributeValue: '2', uploadTime: '2026-12-07T09:00:00.000Z' }
      ]
    })
    expect((await collection.get('a'))?.id).toBe('a')
    expect(await collection.get('missing')).toBeUndefined()
    expect((await collection.list()).map((row) => row.id)).toEqual(['b', 'a'])
  })

  test('显式 id 去重索引随 maxRecords 回收，不无限增长', () => {
    const collection = createMemoryDeviceCollection({ maxRecords: 2 })
    for (let i = 0; i < 50; i += 1) {
      collection.push({ samples: [{ id: `row-${i}`, attributeKey: 'a', attributeValue: i }] })
    }
    // 页面只保留最近两行；内部索引不应还记着 50 个 id。
    const rows = collection.snapshot()
    expect(rows.map((row) => row.id)).toEqual(['row-48', 'row-49'])
    // 已在窗口内的 id 仍然去重。
    expect(collection.push({ samples: [{ id: 'row-49', attributeKey: 'a', attributeValue: 1 }] })).toBe(0)
    // 已被窗口淘汰的 id 可以重新进入（它已不在展示窗口里）。
    expect(collection.push({ samples: [{ id: 'row-0', attributeKey: 'a', attributeValue: 0 }] })).toBe(1)
    expect(collection.snapshot().map((row) => row.id)).toEqual(['row-49', 'row-0'])
  })

  test('构造期 initial 也执行 maxRecords 截断', async () => {
    // 页面启动时把后端历史一次性读进来：只靠 push() 截断会让这份超量历史一直驻留。
    const collection = createMemoryDeviceCollection({
      maxRecords: 2,
      initial: [
        { id: '1', attributeKey: 'old', attributeValue: '1', uploadTime: '2026-12-07T09:00:00.000Z' },
        { id: '2', attributeKey: 'mid', attributeValue: '2', uploadTime: '2026-12-07T10:00:00.000Z' },
        { id: '3', attributeKey: 'new', attributeValue: '3', uploadTime: '2026-12-07T11:00:00.000Z' }
      ]
    })
    expect(collection.snapshot().map((row) => row.id)).toEqual(['2', '3'])
    const page = await collection.page({ pageNo: 1, pageSize: 10 })
    expect(page.total).toBe(2)
    expect(page.list.map((row) => row.id)).toEqual(['3', '2'])
  })

  test('采集值统一落成文本', () => {
    expect(stringifySampleValue(12.5)).toBe('12.5')
    expect(stringifySampleValue(false)).toBe('false')
    expect(stringifySampleValue(null)).toBe('')
    expect(stringifySampleValue({ a: 1 })).toBe('{"a":1}')
  })
})
