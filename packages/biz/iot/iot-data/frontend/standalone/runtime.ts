import type { App, Component } from 'vue'
import type { Language } from 'element-plus/es/locale'
import type {
  DeviceCollectionHooks,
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
import { createSpiIotDeviceDataService } from './service.ts'

export interface IotDataOptions<C extends DeviceCollectionSpi = DeviceCollectionSpi>
  extends DeviceCollectionHooks {
  /**
   * 设备采集 SPI。不传时使用内置内存实现 —— 页面立刻能跑，随后可用
   * `runtime.collection.push(batch)` 灌数据（泛型保留具体实现类型，内存实现可直接 `push`）。
   */
  readonly collection?: C
  /** 仅在默认内存实现下生效：首屏种子数据。 */
  readonly initial?: readonly IotDeviceDataRecord[]
  readonly title?: string
  /** 路由地址，缺省 `/iot/device-data`。 */
  readonly path?: string
  /** 路由名，缺省 `IotDeviceData`。 */
  readonly routeName?: string
  readonly routeMeta?: Record<string, unknown>
  readonly pageSize?: number
  /** Element Plus 语言包，缺省 `zh-cn`；路由形态下页面自带，不依赖消费方 `app.use`。 */
  readonly locale?: Language
  /** 传 `false` 表示消费方已经安装 Element Plus，不重复注入它的 CSS。 */
  readonly elementPlus?: boolean
  /** 给了就立即注册路由；也可以稍后调用 `runtime.register(router)`。 */
  readonly router?: IotDataRouter
}

export interface IotDataRuntime<C extends DeviceCollectionSpi = DeviceCollectionSpi> {
  /** 页面使用的数据服务；路由组件与直接渲染共用同一份实例。 */
  readonly service: IotDeviceDataService
  /** 实际使用的 SPI；默认是内存实现，可继续 `push()`。 */
  readonly collection: C
  readonly component: Component
  /** SPI 是否提供了实时订阅能力。 */
  readonly live: boolean
  /** 挂载页面；返回 Vue 应用句柄（调用方负责 `app.unmount()`）。 */
  render(target: string | Element): App
  /** 注册路由；返回注销函数。同名路由会先被替换。 */
  register(router: IotDataRouter): () => void
  /** 退订采集回调、注销所有已注册路由，并在 SPI 提供 `close()` 时释放连接；幂等。 */
  dispose(): void
}

/**
 * 创建一个可渲染/可注册路由的遥测数据运行时。
 *
 * ```ts
 * const iotData = createIotData({ collection: mySpi })
 * iotData.render('#app')      // 一行渲染页面
 * iotData.register(router)    // 一行注册 `/iot/device-data`
 * ```
 *
 * 同一个运行时只有一份 SPI 订阅和一份数据服务，页面、路由与消费方钩子看到的是同一批数据。
 *
 * 泛型 `C` 会保留传入的 SPI 具体类型：传 `createMemoryDeviceCollection()` 时
 * `runtime.collection.push(batch)` 有类型；传自定义 SPI 时只暴露 SPI 契约。
 */
export function createIotData<C extends DeviceCollectionSpi = MemoryDeviceCollection>(
  options: IotDataOptions<C> = {}
): IotDataRuntime<C> {
  const collection = (options.collection ?? createMemoryDeviceCollection(options.initial)) as C
  const bridge = new CollectionBridge(collection, options)
  bridge.start()
  const service = createSpiIotDeviceDataService(
    collection,
    bridge.live ? (listener) => bridge.subscribe(listener) : undefined
  )
  const component = createIotDataPageComponent(service, {
    title: options.title,
    pageSize: options.pageSize,
    locale: options.locale,
    elementPlus: options.elementPlus
  })
  const unregisters = new Set<() => void>()
  let disposed = false

  const runtime: IotDataRuntime<C> = {
    service,
    collection,
    component,
    live: bridge.live,
    render(target) {
      return mountIotDataPage(target, component, {
        elementPlus: options.elementPlus,
        locale: options.locale
      })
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
        // 连接释放失败不能阻止 UI 卸载；调用方仍可重试自己的 close。
        console.error('[iot-data] 设备采集 SPI 关闭失败', error)
      }
    }
  }

  if (options.router) runtime.register(options.router)
  return runtime
}

export interface IotDataMountHandle<C extends DeviceCollectionSpi = DeviceCollectionSpi> {
  readonly app: App
  readonly runtime: IotDataRuntime<C>
  unmount(): void
}

/**
 * 最短形态：创建运行时、挂载页面、卸载时自动退订。
 *
 * 传了 `router` 时也会一并注册路由（与 `createIotData({ router })` 同义），
 * 不要与 `registerIotDataRoutes()` 叠加使用 —— 两者会各建一份运行时，数据不共享。
 */
export function renderIotDataPage<C extends DeviceCollectionSpi = MemoryDeviceCollection>(
  target: string | Element,
  options: IotDataOptions<C> = {}
): IotDataMountHandle<C> {
  const runtime = createIotData<C>(options)
  const app = runtime.render(target)
  app.onUnmount(() => runtime.dispose())
  return {
    app,
    runtime,
    unmount: () => app.unmount()
  }
}

/**
 * 只注册路由的便捷入口；返回的运行时可用于继续渲染或推送数据。
 * 已经通过 `createIotData({ router })` 注册过时不要再调用，否则会多建一份运行时。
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
