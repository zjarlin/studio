import { describe, expect, test } from 'bun:test'
import type { DeviceCollectionBatch } from '../shared/index.ts'
import { BatchQueue } from '../frontend/standalone/worker/queue.ts'
import { toBatches } from '../frontend/standalone/worker/source.ts'
import { createMemoryDeviceCollection } from '../frontend/standalone/memory-collection.ts'
import { retryDelayOf, DEFAULT_RETRY_DELAYS } from '../frontend/standalone/worker/types.ts'

const batch = (key: string): DeviceCollectionBatch => ({
  deviceId: key,
  samples: [{ attributeKey: 'a', attributeValue: key }]
})

describe('BatchQueue', () => {
  test('同一微任务内的多次 push 只投递一次（保序）', async () => {
    const seen: string[] = []
    const queue = new BatchQueue((item) => {
      seen.push(String(item.deviceId))
    })
    queue.push(batch('1'))
    queue.push(batch('2'))
    await Promise.resolve()
    expect(seen).toEqual(['1', '2'])
  })

  test('超过 queueLimit 丢最旧的批次，并报告丢弃数', async () => {
    const seen: string[] = []
    const drops: number[] = []
    const queue = new BatchQueue((item) => {
      seen.push(String(item.deviceId))
    }, {
      queueLimit: 2,
      onDrop: (dropped) => drops.push(dropped)
    })
    for (const id of ['1', '2', '3']) queue.push(batch(id))
    await Promise.resolve()
    expect(seen).toEqual(['2', '3'])
    expect(drops).toContain(1)
  })

  test('单批样本超过上限时截断并报告', async () => {
    const truncations: Array<[number, number]> = []
    const seen: number[] = []
    const queue = new BatchQueue((item) => {
      seen.push(item.samples.length)
    }, {
      maxSamplesPerBatch: 2,
      onTruncate: (original, kept) => truncations.push([original, kept])
    })
    queue.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }, { attributeKey: 'b', attributeValue: 2 }, { attributeKey: 'c', attributeValue: 3 }] })
    await Promise.resolve()
    expect(seen).toEqual([2])
    expect(truncations).toEqual([[3, 2]])
  })

  test('异步消费者的 rejection 被消费，不影响后续批次', async () => {
    const seen: string[] = []
    const original = console.error
    console.error = () => {}
    try {
      const queue = new BatchQueue(async (item) => {
        if (item.deviceId === 'boom') throw new Error('async consumer boom')
        seen.push(String(item.deviceId))
      })
      queue.push(batch('boom'))
      queue.push(batch('ok'))
      await Bun.sleep(0)
      expect(seen).toEqual(['ok'])
    } finally {
      console.error = original
    }
  })

  test('非法 queueLimit 回落到缺省值，不会同步死循环', () => {
    // 0 / 负数 / NaN 会让旧的 `while (length > limit)` 在数组清空后仍成立，
    // shift() 永远返回 undefined —— 同步死循环。回落到缺省值后两批都应保留。
    for (const limit of [0, -1, Number.NaN]) {
      const seen: string[] = []
      const queue = new BatchQueue((item) => {
        seen.push(String(item.deviceId))
      }, { queueLimit: limit })
      queue.push(batch('1'))
      queue.push(batch('2'))
      expect(queue.size).toBe(2)
      queue.drain()
      expect(seen).toEqual(['1', '2'])
    }
    // 小数按向下取整处理：1.5 → 1，只保留最新一批。
    const seen: string[] = []
    const fractional = new BatchQueue((item) => {
      seen.push(String(item.deviceId))
    }, { queueLimit: 1.5 })
    fractional.push(batch('1'))
    fractional.push(batch('2'))
    expect(fractional.size).toBe(1)
    fractional.drain()
    expect(seen).toEqual(['2'])
  })

  test('消费者抛错不影响后续批次', async () => {
    const seen: string[] = []
    const original = console.error
    console.error = () => {}
    try {
      const queue = new BatchQueue((item) => {
        if (item.deviceId === 'boom') throw new Error('consumer boom')
        seen.push(String(item.deviceId))
      })
      queue.push(batch('boom'))
      queue.push(batch('ok'))
      await Promise.resolve()
      expect(seen).toEqual(['ok'])
    } finally {
      console.error = original
    }
  })
})

describe('retryDelayOf', () => {
  test('数字 = 固定间隔；数组 = 逐次取用，用尽后停在最后一个', () => {
    expect(retryDelayOf(1500, 1)).toBe(1500)
    expect(retryDelayOf([100, 200], 1)).toBe(100)
    expect(retryDelayOf([100, 200], 2)).toBe(200)
    expect(retryDelayOf([100, 200], 9)).toBe(200)
  })

  test('0 / 空数组 = 不重试；缺省用内置退避表', () => {
    expect(retryDelayOf(0, 1)).toBe(0)
    expect(retryDelayOf([], 1)).toBe(0)
    expect(retryDelayOf(undefined, 1)).toBe(DEFAULT_RETRY_DELAYS[0])
    expect(retryDelayOf(undefined, 99)).toBe(DEFAULT_RETRY_DELAYS[DEFAULT_RETRY_DELAYS.length - 1])
  })
})

describe('recordsToBatches：直接吃后端的扁平记录数组', () => {
  test('同一设备 + 同一采集时间的记录合成一批', async () => {
    const batches = toBatches({
      code: 0,
      data: {
        list: [
          { id: 1, deviceId: 'd1', attributeKey: 'a', attributeValue: 1, uploadTime: 't1' },
          { id: 2, deviceId: 'd1', attributeKey: 'b', attributeValue: 2, uploadTime: 't1' },
          { id: 3, deviceId: 'd1', attributeKey: 'c', attributeValue: 3, uploadTime: 't2' }
        ]
      }
    })
    expect(batches).toHaveLength(2)
    expect(batches[0]?.deviceId).toBe('d1')
    expect(batches[0]?.samples.map((sample) => sample.attributeKey)).toEqual(['a', 'b'])
    expect(batches[1]?.samples.map((sample) => sample.attributeKey)).toEqual(['c'])
  })

  test('裸记录数组 / 空分页 / 心跳都不会抛错', () => {
    expect(toBatches([{ attributeKey: 'a', attributeValue: 1 }])).toHaveLength(1)
    expect(toBatches({ data: { list: [], total: 0 } })).toEqual([])
    expect(toBatches({ type: 'heartbeat' })).toEqual([])
    expect(toBatches({ samples: [] })).toHaveLength(1)
  })
})

describe('MemoryDeviceCollection 内存上限与显式 id 去重', () => {
  test('显式 id 重复时不重复入库，也不唤醒监听器', async () => {
    const collection = createMemoryDeviceCollection()
    let notified = 0
    collection.subscribe(() => {
      notified += 1
    })
    const batch = { samples: [{ id: 'r1', attributeKey: 'a', attributeValue: 1 }] }
    expect(collection.push(batch)).toBe(1)
    expect(collection.push(batch)).toBe(0)
    expect(collection.snapshot()).toHaveLength(1)
    expect(notified).toBe(1)
  })

  test('自己生成的 id 不去重；maxRecords 丢弃最旧', () => {
    const collection = createMemoryDeviceCollection({ maxRecords: 2 })
    expect(collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })).toBe(1)
    expect(collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })).toBe(1)
    collection.push({ samples: [{ attributeKey: 'b', attributeValue: 2 }] })
    expect(collection.snapshot()).toHaveLength(2)
    expect(collection.snapshot()[1]?.attributeKey).toBe('b')
  })
})
