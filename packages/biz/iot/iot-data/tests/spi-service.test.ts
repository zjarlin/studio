import { describe, expect, test } from 'bun:test'
import type { DeviceCollectionSpi } from '../shared/index.ts'
import { createMemoryDeviceCollection } from '../frontend/standalone/memory-collection.ts'
import { createSpiIotDeviceDataService, emptyDeviceDataRecord } from '../frontend/standalone/service.ts'

describe('createSpiIotDeviceDataService', () => {
  test('没有实时订阅时 service.subscribe 缺省', () => {
    const service = createSpiIotDeviceDataService(createMemoryDeviceCollection())
    expect(service.subscribe).toBeUndefined()
  })

  test('有实时订阅时把 batch 转成 listener 通知', () => {
    const collection = createMemoryDeviceCollection()
    const service = createSpiIotDeviceDataService(collection, (listener) => collection.subscribe(listener))
    let calls = 0
    const off = service.subscribe?.(() => {
      calls += 1
    })
    collection.push({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    off?.()
    collection.push({ samples: [{ attributeKey: 'b', attributeValue: 2 }] })
    expect(calls).toBe(1)
  })

  test('查询参数里的空串不下发，详情缺失时返回空白记录', async () => {
    const seen: Record<string, unknown>[] = []
    const spi: DeviceCollectionSpi = {
      async page(query) {
        seen.push(query)
        return { list: [], total: 0 }
      },
      async get() {
        return undefined
      }
    }
    const service = createSpiIotDeviceDataService(spi)
    await service.getIotDeviceDataPage({ pageNo: 2, pageSize: 20, deviceId: '', attributeKey: '  ' })
    expect(seen[0]).toEqual({ pageNo: 2, pageSize: 20 })
    expect(await service.getIotDeviceData('dev-1')).toEqual(emptyDeviceDataRecord('dev-1'))
  })

  test('SPI 没实现 list 时退化为 page + 大页', async () => {
    const spi: DeviceCollectionSpi = {
      async page(query) {
        expect(query.pageSize).toBeGreaterThan(1000)
        return { list: [{ id: '1', attributeKey: 'a', attributeValue: '1', uploadTime: '' }], total: 1 }
      },
      async get() {
        return undefined
      }
    }
    const service = createSpiIotDeviceDataService(spi)
    expect((await service.listIotDeviceDataByCondition()).length).toBe(1)
  })
})
