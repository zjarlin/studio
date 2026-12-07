import { describe, expect, test } from 'bun:test'
import type { DeviceCollectionSpi } from '../shared/index.ts'
import { CollectionBridge } from '../frontend/standalone/bridge.ts'
import { createMemoryDeviceCollection } from '../frontend/standalone/memory-collection.ts'

describe('CollectionBridge', () => {
  test('只订阅一次，页面监听与 onCollected 共用同一条回调链', async () => {
    const collection = createMemoryDeviceCollection()
    let subscribeCalls = 0
    const original = collection.subscribe.bind(collection)
    collection.subscribe = (listener) => {
      subscribeCalls += 1
      return original(listener)
    }

    const collected: number[] = []
    const refreshed: number[] = []
    const bridge = new CollectionBridge(collection, {
      onCollected: (batch) => {
        collected.push(batch.samples.length)
      }
    })
    bridge.start()
    bridge.subscribe(() => refreshed.push(1))

    collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    await Promise.resolve()
    await Promise.resolve()

    expect(subscribeCalls).toBe(1)
    expect(collected).toEqual([1])
    expect(refreshed).toEqual([1])
    bridge.dispose()
  })

  test('没有 subscribe 的 SPI 不会伪装成实时', () => {
    const spi: DeviceCollectionSpi = {
      async page() {
        return { list: [], total: 0 }
      },
      async get() {
        return undefined
      }
    }
    const bridge = new CollectionBridge(spi)
    bridge.start()
    expect(bridge.live).toBe(false)
    bridge.dispose()
  })

  test('监听器抛错只报告，不向采集侧抛出；dispose 幂等', async () => {
    const collection = createMemoryDeviceCollection()
    const errors: unknown[] = []
    const bridge = new CollectionBridge(collection, {
      onCollectionError: (error) => errors.push(error)
    })
    bridge.start()
    bridge.subscribe(() => {
      throw new Error('listener boom')
    })

    expect(() => collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })).not.toThrow()
    await Promise.resolve()
    await Promise.resolve()
    expect((errors[0] as Error).message).toBe('listener boom')

    bridge.dispose()
    bridge.dispose()
    collection.push({ samples: [{ attributeKey: 'b', attributeValue: 2 }] })
    await Promise.resolve()
    expect(errors.length).toBe(1)
  })

  test('内存采集的监听器抛错不会打断 push', () => {
    const collection = createMemoryDeviceCollection()
    const original = console.error
    const reported: unknown[] = []
    console.error = (...args: unknown[]) => reported.push(args[0])
    try {
      collection.subscribe(() => {
        throw new Error('direct listener boom')
      })
      // 直接订阅的异常只报告，采集侧仍能继续写入。
      expect(() => collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })).not.toThrow()
    } finally {
      console.error = original
    }
    expect(collection.snapshot().length).toBe(1)
    expect(reported[0]).toBe('[iot-data] 设备采集回调失败')
  })
})
