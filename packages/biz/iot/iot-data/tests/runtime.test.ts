import { describe, expect, test } from 'bun:test'
import { createMemoryHistory, createRouter } from 'vue-router'
import type { DeviceCollectionSpi } from '../shared/index.ts'
import { createIotData, renderIotDataPage } from '../frontend/standalone/runtime.ts'
import { createMemoryDeviceCollection } from '../frontend/standalone/memory-collection.ts'

describe('createIotData', () => {
  test('默认内存集合可继续 push，服务能读到数据', async () => {
    const runtime = createIotData({ initial: [{ id: 'seed', attributeKey: 'a', attributeValue: '1', uploadTime: '' }] })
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

  test('内存集合的 push 类型被保留', () => {
    const collection = createMemoryDeviceCollection()
    const runtime = createIotData({ collection })
    runtime.collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    expect(collection.snapshot().length).toBe(1)
    runtime.dispose()
  })
})
