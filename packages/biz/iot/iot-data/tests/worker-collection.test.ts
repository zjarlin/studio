import { describe, expect, test } from 'bun:test'
import type { DeviceCollectionBatch, DeviceCollectionSpi } from '../shared/index.ts'
import { createNpmCollection } from '../frontend/standalone/worker/collection.ts'
import type { CollectionSource } from '../frontend/standalone/worker/source.ts'

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms))

function emittingSource(): CollectionSource & { fire(batch: DeviceCollectionBatch): void } {
  let emit: ((batch: DeviceCollectionBatch) => void) | undefined
  return {
    name: 'test',
    start(next) {
      emit = next
    },
    stop() {
      emit = undefined
    },
    fire(batch) {
      emit?.(batch)
    }
  }
}

describe('createNpmCollection', () => {
  test('实时批次进入内存，页面的 page() 能读到', async () => {
    const source = emittingSource()
    const collection = createNpmCollection({ source, autoStart: true })
    source.fire({ deviceId: 'd1', samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    await sleep(10)
    const page = await collection.page({ pageNo: 1, pageSize: 10 })
    expect(page.total).toBe(1)
    expect(page.list[0]?.attributeKey).toBe('a')
    collection.close()
  })

  test('页面订阅者只收到一次，且与内存写入同源', async () => {
    const source = emittingSource()
    const collection = createNpmCollection({ source, autoStart: true })
    const received: DeviceCollectionBatch[] = []
    collection.subscribe?.((batch) => {
      received.push(batch)
    })
    source.fire({ deviceId: 'd1', samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    source.fire({ deviceId: 'd2', samples: [{ attributeKey: 'b', attributeValue: 2 }] })
    await sleep(10)
    expect(received).toHaveLength(2)
    expect(collection.memory.snapshot()).toHaveLength(2)
    collection.close()
  })

  test('传了 store 时历史读 store，实时仍进内存', async () => {
    const history: DeviceCollectionSpi = {
      async page() {
        return { list: [{ id: 'h1', attributeKey: 'history', attributeValue: '0', uploadTime: '' }], total: 1 }
      },
      async get() {
        return undefined
      }
    }
    const source = emittingSource()
    const collection = createNpmCollection({ source, store: history, autoStart: true })
    expect((await collection.page({})).list[0]?.attributeKey).toBe('history')
    source.fire({ samples: [{ attributeKey: 'live', attributeValue: 1 }] })
    await sleep(10)
    expect(collection.memory.snapshot()[0]?.attributeKey).toBe('live')
    expect((await collection.page({})).list[0]?.attributeKey).toBe('history')
    collection.close()
  })

  test('close() 停止 worker 并清空监听器（幂等）', async () => {
    const source = emittingSource()
    const collection = createNpmCollection({ source, autoStart: true })
    const received: DeviceCollectionBatch[] = []
    collection.subscribe?.((batch) => {
      received.push(batch)
    })
    collection.close()
    collection.close()
    source.fire({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    await sleep(10)
    expect(received).toHaveLength(0)
  })

  test('状态变化会推给 onStatusChange', async () => {
    const source = emittingSource()
    const states: string[] = []
    const collection = createNpmCollection({ source, autoStart: true })
    const stop = collection.onStatusChange((status) => states.push(status.state))
    source.fire({ samples: [{ attributeKey: 'a', attributeValue: 1 }] })
    await sleep(10)
    expect(states).toContain('live')
    stop()
    collection.close()
  })
})
