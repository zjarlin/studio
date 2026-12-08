import type {
  DeviceCollectionBatch,
  DeviceCollectionListener,
  DeviceCollectionSpi,
  DeviceDataPage,
  DeviceDataQuery,
  EntityId,
  IotDeviceDataRecord
} from '../../../shared/index.ts'
import { createMemoryDeviceCollection, type MemoryDeviceCollection } from '../memory-collection.ts'
import { CollectionWorker } from './worker.ts'
import type { CollectionSource } from './source.ts'
import type { CollectionWorkerOptions, CollectionWorkerStatus } from './types.ts'

/**
 * 当前是不是「有 DOM 的浏览器」。
 *
 * 用来决定缺省是否自动开采集：Nuxt / SSR 里 `createIotData()` 会在服务端被执行一次，
 * 那时自动开一条 WebSocket / 轮询既连不上、也会把请求打到服务端渲染进程里。
 * 消费方仍然可以用 `autoStart: true` 强制立刻开始（例如自己在 Node 里跑采集）。
 */
export const canStartCollecting = (): boolean =>
  typeof window !== 'undefined' && typeof document !== 'undefined'

export interface NpmCollectionOptions<C extends DeviceCollectionSpi = DeviceCollectionSpi>
  extends CollectionWorkerOptions {
  /**
   * 历史数据来源（`page` / `get` / `list`）。
   *
   * 不传就用内存里收到的实时数据 —— 适合「后端还没有历史接口，只想先看实时」的项目。
   * 传了就以它为唯一历史真源（实时批次只广播给页面，不写进它；那不是本库的职责）。
   */
  readonly store?: C
  /**
   * 是否在创建后立即启动采集。
   *
   * 缺省「浏览器里是，SSR 里不是」（见 {@link canStartCollecting}）。浏览器里传 `false`
   * 可以先建好、等用户点「开始」或由 `runtime.render()` 再拉起。
   */
  readonly autoStart?: boolean
}

export interface NpmCollection<C extends DeviceCollectionSpi = DeviceCollectionSpi>
  extends DeviceCollectionSpi,
    CollectionStatusSource {
  /** 内存里保存的实时数据；`store` 缺省时它就是历史来源。 */
  readonly memory: MemoryDeviceCollection
  readonly worker: CollectionWorker
  status(): CollectionWorkerStatus
  /** 从原始源重连一次（例如页面从后台恢复、或用户点「重连」）。 */
  reconnect(): void
  /** 停止采集，但保留已经收到的数据。 */
  stop(): void
  /** 关闭采集与历史源（幂等）。重新声明为必选，消费方不必写 `?.()`。 */
  close(): void
}

/** 运行时要订阅采集器状态时用的最小形状。 */
export interface CollectionStatusSource {
  status(): CollectionWorkerStatus
  onStatusChange(listener: (status: CollectionWorkerStatus) => void): () => void
}

/**
 * 把采集源包装成一个完整的 `DeviceCollectionSpi`，可直接当 `collection` 传给
 * `createIotData()`。
 *
 * 两件事各归各：
 * - **历史**：`page` / `get` / `list` 委托给 `options.store`；缺省用内存里收到的实时数据。
 * - **实时**：采集 worker 收到的每一批都会写入内存（`memory`），并且**只广播一次**给
 *   页面订阅者。若 `store` 自己也实现 `subscribe`，不叠加 —— 页面只认本对象这一条链。
 *
 * ```ts
 * const collection = createNpmCollection({
 *   source: createPollingSource({ url: '/api/telemetry/latest' })
 * })
 * createIotData({ collection }).render('#app')
 * ```
 */
export function createNpmCollection<C extends DeviceCollectionSpi = DeviceCollectionSpi>(
  options: NpmCollectionOptions<C> & { readonly source: CollectionSource }
): NpmCollection<C> {
  const memory = createMemoryDeviceCollection()
  const store = (options.store ?? memory) as C
  const listeners = new Set<DeviceCollectionListener>()
  const statusListeners = new Set<(status: CollectionWorkerStatus) => void>()

  const broadcast = (batch: DeviceCollectionBatch): void => {
    for (const listener of [...listeners]) {
      try {
        // 监听器可能返回 Promise；失败只报告，不打断其他监听器与采集循环。
        const result = listener(batch)
        if (result && typeof (result as Promise<void>).catch === 'function') {
          void (result as Promise<void>).catch((error) =>
            console.error('[iot-data] 采集监听器失败', error)
          )
        }
      } catch (error) {
        console.error('[iot-data] 采集监听器失败', error)
      }
    }
  }

  const worker = new CollectionWorker(options.source, {
    ...options,
    onStateChange: (status) => {
      for (const listener of [...statusListeners]) {
        try {
          listener(status)
        } catch (error) {
          console.error('[iot-data] 采集状态监听器失败', error)
        }
      }
      try {
        options.onStateChange?.(status)
      } catch (error) {
        console.error('[iot-data] onStateChange 钩子失败', error)
      }
    },
    onBatch: (batch) => {
      // 实时批次一律进内存：即便配置了外部 store，页面首屏也能马上看到。
      // `push` 返回真正新增的条数：轮询同一个端点时，重复记录（显式 id 已见过）
      // 不会触发广播，页面就不会每 5 秒白刷一次。
      const added = memory.push(batch)
      if (added === 0) return
      broadcast(batch)
      try {
        options.onBatch?.(batch)
      } catch (error) {
        console.error('[iot-data] onBatch 钩子失败', error)
      }
    }
  })

  const collection: NpmCollection<C> = {
    memory,
    worker,
    status: () => worker.status(),
    onStatusChange(listener) {
      statusListeners.add(listener)
      return () => {
        statusListeners.delete(listener)
      }
    },
    reconnect: () => worker.reconnect(),
    stop: () => worker.stop(),
    page: (query: DeviceDataQuery): Promise<DeviceDataPage> => store.page(query),
    get: (id: EntityId): Promise<IotDeviceDataRecord | undefined> => store.get(id),
    list: async (query?: DeviceDataQuery) => {
      if (store.list) return store.list(query)
      const result = await store.page({ ...query })
      return result.list
    },
    subscribe(listener: DeviceCollectionListener): () => void {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
    close(): void {
      worker.dispose()
      listeners.clear()
      statusListeners.clear()
      if ((store as DeviceCollectionSpi) !== memory) store.close?.()
      memory.clear()
    }
  }

  if (options.autoStart ?? canStartCollecting()) worker.start()
  return collection
}
