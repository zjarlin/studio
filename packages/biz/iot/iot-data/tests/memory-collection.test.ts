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

  test('采集值统一落成文本', () => {
    expect(stringifySampleValue(12.5)).toBe('12.5')
    expect(stringifySampleValue(false)).toBe('false')
    expect(stringifySampleValue(null)).toBe('')
    expect(stringifySampleValue({ a: 1 })).toBe('{"a":1}')
  })
})
