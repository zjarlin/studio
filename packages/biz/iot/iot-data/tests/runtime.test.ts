import { describe, expect, test } from 'bun:test'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { DeviceCollectionSpi } from '../shared/index.ts'
import { createIotData, renderIotDataPage } from '../frontend/standalone/runtime.ts'
import type { DeviceCollectionBatch } from '../shared/index.ts'
import {
  createMemoryDeviceCollection,
  type MemoryDeviceCollection
} from '../frontend/standalone/memory-collection.ts'

describe('createIotData', () => {
  test('默认内存集合可继续 push，服务能读到数据', async () => {
    const runtime = createIotData({
      initial: [{ id: 'seed', attributeKey: 'a', attributeValue: '1', uploadTime: '' }]
    })
    expect(runtime.live).toBe(true)
    const first = await runtime.service.getIotDeviceDataPage({ pageNo: 1, pageSize: 10 })
    expect(first.total).toBe(1)

    runtime.collection.push({ deviceId: 'dev-1', samples: [{ attributeKey: 'b', attributeValue: 2 }] })
    const page = await runtime.service.getIotDeviceDataPage({ pageNo: 1, pageSize: 10 })
    expect(page.total).toBe(2)
    runtime.dispose()
  })

  test('传 router 时创建即注册，dispose 注销并关闭 SPI', async () => {
    let closed = 0
    const spi: DeviceCollectionSpi = {
      async page() {
        return { list: [], total: 0 }
      },
      async get() {
        return undefined
      },
      close() {
        closed += 1
      }
    }
    const router = createRouter({ history: createMemoryHistory(), routes: [] })
    const runtime = createIotData({ collection: spi, router, path: '/telemetry' })
    expect(runtime.live).toBe(false)
    expect(router.hasRoute('IotDeviceData')).toBe(true)
    expect(router.resolve('/telemetry').matched.length).toBe(1)

    runtime.dispose()
    runtime.dispose()
    expect(router.hasRoute('IotDeviceData')).toBe(false)
    expect(closed).toBe(1)
  })

  test('renderIotDataPage 的 router 选项不会被静默忽略', () => {
    const router = createRouter({ history: createMemoryHistory(), routes: [] })
    // bun test 没有 DOM，挂载必然失败；这里只验证「路由在挂载之前就已经注册」，
    // 也就是 `router` 选项没有再被便捷入口吞掉（回归点）。真实渲染由浏览器验收负责。
    expect(() =>
      renderIotDataPage('#nope' as unknown as Element, { router })
    ).toThrow()
    expect(router.hasRoute('IotDeviceData')).toBe(true)
  })

  test('polling 选项 = 自带采集：worker 启动，运行时暴露状态引用', async () => {
    const originalFetch = globalThis.fetch
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({ data: { deviceId: 'd1', samples: [{ attributeKey: 'a', attributeValue: 1 }] } }),
        { headers: { 'content-type': 'application/json' } }
      )) as unknown as typeof fetch
    try {
      const runtime = createIotData({
        polling: { url: '/api/telemetry/latest', intervalMs: 60_000 },
        autoStart: true
      })
      expect(runtime.worker).toBeDefined()
      expect(runtime.workerStatus?.value).toBe('connecting')
      await new Promise((resolve) => setTimeout(resolve, 60))
      // 首轮拿到数据后进入 live，且数据已经写进页面读的那条链
      expect(runtime.workerStatus?.value).toBe('live')
      expect((await runtime.service.getIotDeviceDataPage({ pageNo: 1, pageSize: 10 })).total).toBe(1)
      runtime.dispose()
      expect(runtime.workerStatus?.value).toBe('stopped')
    } finally {
      globalThis.fetch = originalFetch
    }
  })

  test('自定义 source：状态从 connecting 跟随实际连接', async () => {
    let emit: ((batch: DeviceCollectionBatch) => void) | undefined
    const runtime = createIotData({
      autoStart: true,
      source: {
        name: 'manual',
        start(next) {
          emit = next
        },
        stop() {}
      }
    })
    expect(runtime.worker?.status().state).toBe('connecting')
    expect(runtime.workerStatus?.value).toBe('connecting')
    expect(emit).toBeDefined()
    emit?.({ deviceId: 'd1', samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(runtime.workerStatus?.value).toBe('live')
    runtime.dispose()
  })

  test('内存集合的 push 类型被保留', () => {
    const collection = createMemoryDeviceCollection()
    const runtime = createIotData({ collection })
    runtime.collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    expect(collection.snapshot().length).toBe(1)
    runtime.dispose()
  })
})

describe('createIotData + 自带采集的钩子', () => {
  test('onCollected 每批只调一次（不因 worker 与桥双订阅而重复）', async () => {
    const seen: number[] = []
    let emit: ((batch: DeviceCollectionBatch) => void) | undefined
    const runtime = createIotData({
      autoStart: true,
      source: {
        name: 'manual',
        start(next) {
          emit = next
        },
        stop() {}
      },
      onCollected: (batch) => {
        seen.push(batch.samples.length)
      }
    })
    emit?.({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    await new Promise((resolve) => setTimeout(resolve, 10))
    expect(seen).toEqual([1])
    runtime.dispose()
  })

  test('autoStart: false 时创建阶段不发请求，start() 之后才连', async () => {
    let starts = 0
    const runtime = createIotData({
      autoStart: false,
      source: {
        name: 'manual',
        start() {
          starts += 1
        },
        stop() {}
      }
    })
    expect(starts).toBe(0)
    runtime.start()
    expect(starts).toBe(1)
    runtime.dispose()
  })

  test('dispose 后 workerStatus 落到 stopped，且重复 dispose 安全', () => {
    const runtime = createIotData({
      autoStart: true,
      source: { name: 'manual', start() {}, stop() {} }
    })
    runtime.dispose()
    expect(runtime.workerStatus?.value).toBe('stopped')
    runtime.dispose()
    expect(runtime.workerStatus?.value).toBe('stopped')
  })
})
