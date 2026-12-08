import { shallowRef, type App, type Component, type ShallowRef } from 'vue'
import type {
  DeviceCollectionHooks,
  DeviceCollectionMode,
  DeviceCollectionSpi,
  IotDeviceDataRecord,
  IotDeviceDataService
} from '../../shared/index.ts'
import { CollectionBridge } from './bridge.ts'
import {
  createMemoryDeviceCollection,
  type MemoryDeviceCollection
} from './memory-collection.ts'
import { createIotDataPageComponent, mountIotDataPage } from './render.ts'
import { registerIotDataRoute, type IotDataRouter } from './router.ts'
import type { IotDataTexts } from './texts.ts'
import { createSpiIotDeviceDataService } from './service.ts'
import {
  createNpmCollection,
  type CollectionStatusSource
} from './worker/collection.ts'
import { createPollingSource, type PollingSourceOptions } from './worker/polling.ts'
import { createSseSource, type SseSourceOptions } from './worker/sse.ts'
import { createWebSocketSource, type WebSocketSourceOptions } from './worker/websocket.ts'
import type {
  CollectionSource,
  CollectionWorkerState,
  CollectionWorkerStatus
} from './worker/index.ts'

/** 采集工作器对外暴露的那几个方法；`NpmCollection` 天然满足。 */
export interface IotDataWorkerLike {
  /** 当前状态快照；不会因此触发请求。 */
  status(): CollectionWorkerStatus
  /** 启动（幂等）。`autoStart: false` 之后可以用它手动拉起。 */
  start(): unknown
  /** 停止，但保留已收到的数据。 */
  stop(): void
  /** 立刻重连一次（页面对应「重连」按钮、页面从后台恢复）。 */
  reconnect(): void
}

export interface IotDataOptions<C extends DeviceCollectionSpi = DeviceCollectionSpi>
  extends DeviceCollectionHooks {
  /**
   * 设备采集 SPI。不传时使用内置内存实现 —— 页面立刻能跑，随后可用
   * `runtime.collection.push(batch)` 灌数据（泛型保留具体实现类型）。
   *
   * 想「自带采集」时传 `createNpmCollection({ source })`，或直接用本文件的
   * `polling` / `sse` / `websocket` 快捷选项。
   */
  readonly collection?: C
  /** 仅在默认内存实现下生效：首屏种子数据。 */
  readonly initial?: readonly IotDeviceDataRecord[]
  readonly title?: string
  /**
   * 文案覆盖：只传想改的键（英文项目、租户定制）。
   *
   * 不要求消费方安装 `vue-i18n`；默认就是中文，与本库历史行为一致。
   */
  readonly texts?: Partial<IotDataTexts>
  /** 路由地址，缺省 `/iot/device-data`。 */
  readonly path?: string
  /** 路由名，缺省 `IotDeviceData`。 */
  readonly routeName?: string
  readonly routeMeta?: Record<string, unknown>
  readonly pageSize?: number
  /**
   * 是否自动注入本页 CSS；缺省 `true`。严格 CSP 项目传 `false` 后自己带上
   * `@zjarlin/iot-data-ui/style.css`（或 `IOT_DATA_PAGE_CSS`）。
   */
  readonly styles?: boolean
  /** 给了就立即注册路由；也可以稍后调用 `runtime.register(router)`。 */
  readonly router?: IotDataRouter

  // ── 自带采集（与 `collection` 二选一；都给了以 `collection` 为准）────────────
  /**
   * 已有 SSE 推送端点时，直接给地址。
   *
   * 对象形态可以带 `events`（自定义事件名）、`withCredentials`、`parse`（自定义解析），
   * 与 `createSseSource` 的选项一致 —— 不需要为了多一个参数就自己包一层源。
   */
  readonly sse?: string | ({ readonly url: string | (() => string) } & Omit<SseSourceOptions, 'url'>)
  /** 已有 WebSocket 端点时，直接给地址；对象形态同 {@link WebSocketSourceOptions}。 */
  readonly websocket?:
    | string
    | ({ readonly url: string | (() => string) } & Omit<WebSocketSourceOptions, 'url'>)
  /**
   * 已有可轮询的 JSON 端点时，直接给地址（缺省 5s 一次）。
   *
   * 对象形态同 {@link PollingSourceOptions}：`method` / `body` / `headers` / `credentials` /
   * `parse` / `fetcher` 都能透传 —— 带鉴权头、POST 查询、axios 封装都能直接用。
   */
  readonly polling?:
    | string
    | ({ readonly url: string | (() => string) } & Omit<PollingSourceOptions, 'url'>)
  /** 自定义采集源（比上面三个更灵活）。 */
  readonly source?: CollectionSource
  /** 历史数据来源；不传则用采集 worker 收到的实时数据。 */
  readonly store?: DeviceCollectionSpi
  /** 采集器状态变化（连接中 / 运行中 / 重试中 / 已停止）。 */
  readonly onWorkerStatus?: (status: CollectionWorkerStatus) => void
  /**
   * 自带采集是否在创建后立即启动。
   *
   * 缺省「在浏览器里是，在 SSR 里不是」：Nuxt / SSR 会先在服务端执行一次 `createIotData()`，
   * 那时自动连 WebSocket / 发轮询既连不上，也会把请求算到服务端头上。手动控制时可用本项。
   */
  readonly autoStart?: boolean
}

export interface IotDataRuntime<C extends DeviceCollectionSpi = DeviceCollectionSpi> {
  /** 页面使用的数据服务；路由组件与直接渲染共用同一份实例。 */
  readonly service: IotDeviceDataService
  /** 实际使用的 SPI；默认是内存实现，可继续 `push()`。 */
  readonly collection: C
  readonly component: Component
  /** SPI 是否提供了实时订阅能力。 */
  readonly live: boolean
  /** 采集工作器（仅当本运行时自带采集时存在）。 */
  readonly worker?: IotDataWorkerLike
  /** 采集器状态的响应式引用；worker 变化时页面与消费方同步。 */
  readonly workerStatus?: ShallowRef<CollectionWorkerState | undefined>
  /** 启动采集（幂等）；没有自带采集时是空操作。 */
  start(): void
  /** 停止采集但保留数据；没有自带采集时是空操作。 */
  stop(): void
  /** 立刻重连一次；没有自带采集时是空操作。 */
  reconnect(): void
  /** 页面「实时 / 历史」徽标的判定依据。 */
  readonly mode: DeviceCollectionMode
  /** 挂载页面；返回 Vue 应用句柄（调用方负责 `app.unmount()`）。 */
  render(target: string | Element): App
  /** 注册路由；返回注销函数。同名路由会先被替换。 */
  register(router: IotDataRouter): () => void
  /** 退订采集回调、注销路由、停止采集并释放连接；幂等。 */
  dispose(): void
}

const isStatusSource = (value: unknown): value is CollectionStatusSource =>
  typeof (value as CollectionStatusSource | undefined)?.onStatusChange === 'function'

/**
 * 创建一个可渲染 / 可注册路由的遥测数据运行时。
 *
 * ```ts
 * // 只有页面（数据来自内存，随后自己 push）
 * createIotData().render('#app')
 *
 * // 自带采集：给个端点就行
 * createIotData({ sse: '/api/telemetry/stream' }).render('#app')
 * createIotData({ polling: '/api/telemetry/latest' }).render('#app')
 * createIotData({ websocket: 'wss://host/telemetry' }).render('#app')
 * ```
 */
export function createIotData<C extends DeviceCollectionSpi = MemoryDeviceCollection>(
  options: IotDataOptions<C> = {}
): IotDataRuntime<C> {
  const explicit = options.collection
  const built = explicit ? undefined : buildCollection(options)
  const collection = (explicit ?? built ?? createMemoryDeviceCollection(options.initial)) as C
  const bridge = new CollectionBridge(collection, options)
  bridge.start()
  const service = createSpiIotDeviceDataService(
    collection,
    bridge.live ? (listener) => bridge.subscribe(listener) : undefined
  )

  const statusSource = isStatusSource(collection) ? collection : undefined
  const workerCandidate = (collection as unknown as { worker?: IotDataWorkerLike }).worker
  const worker =
    workerCandidate && typeof workerCandidate.status === 'function' ? workerCandidate : undefined
  // 采集器状态要真正跟着 worker 走：静态快照会让页面永远停在「连接中」。
  const workerState: ShallowRef<CollectionWorkerState | undefined> = shallowRef(
    statusSource?.status().state
  )
  const stopWatchingStatus = statusSource
    ? statusSource.onStatusChange((status) => {
        workerState.value = status.state
      })
    : undefined

  const component = createIotDataPageComponent(service, {
    title: options.title,
    pageSize: options.pageSize,
    texts: options.texts,
    styles: options.styles,
    workerStatus: workerState
  })
  const unregisters = new Set<() => void>()
  let disposed = false

  const runtime: IotDataRuntime<C> = {
    service,
    collection,
    component,
    live: bridge.live,
    worker,
    workerStatus: workerState,
    mode: bridge.live ? 'live' : 'history',
    start() {
      worker?.start()
    },
    stop() {
      worker?.stop()
    },
    reconnect() {
      worker?.reconnect()
    },
    render(target) {
      return mountIotDataPage(target, component)
    },
    register(router) {
      const unregister = registerIotDataRoute(router, {
        path: options.path,
        name: options.routeName,
        title: options.title,
        meta: options.routeMeta,
        component
      })
      unregisters.add(unregister)
      return () => {
        unregister()
        unregisters.delete(unregister)
      }
    },
    dispose() {
      if (disposed) return
      disposed = true
      for (const unregister of [...unregisters]) unregister()
      unregisters.clear()
      bridge.dispose()
      try {
        collection.close?.()
      } catch (error) {
        console.error('[iot-data] 设备采集源关闭失败', error)
      } finally {
        // 必须在 `close()` 之后摘监听：worker 在 close 里把状态置为 `stopped`，
        // 先摘掉就会让 `workerStatus` 永远停在 `live`（页面和消费方都会误以为还在采）。
        stopWatchingStatus?.()
      }
    }
  }

  if (options.router) runtime.register(options.router)
  return runtime
}

function buildCollection(options: IotDataOptions): DeviceCollectionSpi | undefined {
  const source = options.source ?? sourceOf(options)
  if (!source) return undefined
  // 不把 `onCollected` 接到 worker 的 `onBatch` 上：桥（`CollectionBridge`）已经订阅
  // `collection.subscribe` 并统一分发一次，两条链都接就会让同一批回调两次。
  return createNpmCollection({
    source,
    store: options.store,
    autoStart: options.autoStart,
    onError: options.onCollectionError,
    onStateChange: options.onWorkerStatus
  })
}

function sourceOf(options: IotDataOptions): CollectionSource | undefined {
  // 对象形态整体透传：`url` 是唯一必填项，其余都交给源自己的选项（不要在这里
  // 逐个字段抄一遍 —— 抄漏一个就变成「文档里有、类型里有、运行时没有」）。
  if (options.sse !== undefined) {
    return typeof options.sse === 'string'
      ? createSseSource({ url: options.sse })
      : createSseSource(options.sse)
  }
  if (options.websocket !== undefined) {
    return typeof options.websocket === 'string'
      ? createWebSocketSource({ url: options.websocket })
      : createWebSocketSource(options.websocket)
  }
  if (options.polling !== undefined) {
    return typeof options.polling === 'string'
      ? createPollingSource({ url: options.polling })
      : createPollingSource(options.polling)
  }
  return undefined
}

export interface IotDataMountHandle<C extends DeviceCollectionSpi = DeviceCollectionSpi> {
  readonly app: App
  readonly runtime: IotDataRuntime<C>
  unmount(): void
}

/**
 * 最短形态：创建运行时、挂载页面、卸载时自动停止采集。
 *
 * 传了 `router` 时也会一并注册路由（与 `createIotData({ router })` 同义）。
 * 不要与 `registerIotDataRoutes()` 叠加使用 —— 两者会各建一份运行时，数据不共享。
 */
export function renderIotDataPage<C extends DeviceCollectionSpi = MemoryDeviceCollection>(
  target: string | Element,
  options: IotDataOptions<C> = {}
): IotDataMountHandle<C> {
  const runtime = createIotData<C>(options)
  const app = runtime.render(target)
  app.onUnmount(() => runtime.dispose())
  return { app, runtime, unmount: () => app.unmount() }
}

/**
 * 只注册路由的便捷入口；返回的运行时可用于继续渲染或推送数据。
 *
 * 已经通过 `createIotData({ router })` 注册过时不要再调用，否则会多建一份运行时
 * （也就多一条采集连接）。
 */
export function registerIotDataRoutes<C extends DeviceCollectionSpi = MemoryDeviceCollection>(
  router: IotDataRouter,
  options: IotDataOptions<C> = {}
): { runtime: IotDataRuntime<C>; unregister: () => void; dispose: () => void } {
  const runtime = createIotData<C>(options)
  const unregister = runtime.register(router)
  return {
    runtime,
    unregister,
    dispose: () => runtime.dispose()
  }
}
