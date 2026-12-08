import {
  createApp,
  defineComponent,
  h,
  markRaw,
  unref,
  type App,
  type Component,
  type MaybeRef
} from 'vue'
import type {
  DeviceCollectionMode,
  IotDeviceDataRecord,
  IotDeviceDataService
} from '../../shared/index.ts'
import DeviceDataPage from './DeviceDataPage.vue'
import { injectIotDataStyles } from './styles.ts'
import type { IotDataTexts } from './texts.ts'

export interface IotDataPageComponentOptions {
  readonly title?: string
  readonly pageSize?: number
  /** 文案覆盖（不传就用中文默认值）；见 `texts.ts`。 */
  readonly texts?: Partial<IotDataTexts>
  /**
   * 是否自动注入本页 CSS；缺省 `true`。
   *
   * 严格 CSP（`style-src` 不允许内联）的项目传 `false`，自己用
   * {@link IOT_DATA_PAGE_CSS} 或 `@zjarlin/iot-data-ui/style.css` 带上样式。
   */
  readonly styles?: boolean
  /** 采集器状态文案（连接中 / 重试中 / 运行中…）；由运行时从采集 worker 透传，可为 ref。 */
  readonly workerStatus?: MaybeRef<
    DeviceCollectionMode | 'connecting' | 'retrying' | 'stopped' | 'failed' | undefined
  >
}

/**
 * 把一个数据服务固定到页面组件上。
 *
 * 组件本身**不依赖任何 UI 框架**：只 import `vue`，模板是语义化 HTML + 自己的 CSS。
 * 因此它可以直接放进任意 Vue 应用（自带 Ant Design Vue / Naive UI / 什么都没有都行），
 * 也可以被本库自己的 `render()` 挂载。
 *
 * 样式在组件 `setup` 里注入：路由形态下页面由消费方的 app 渲染，`render()` 从未执行，
 * 样式若只挂在 `render()` 上，那一页就是没有样式的白板。
 */
export function createIotDataPageComponent(
  service: IotDeviceDataService,
  options: IotDataPageComponentOptions = {}
): Component {
  return markRaw(
    defineComponent({
      name: 'IotDataPageHost',
      setup() {
        if (options.styles !== false) injectIotDataStyles()
        return () =>
          h(DeviceDataPage, {
            service,
            title: options.title,
            pageSize: options.pageSize,
            texts: options.texts,
            // 状态可能是 ref：在渲染函数里 unref，才能跟着 worker 变化重渲染。
            workerStatus: options.workerStatus === undefined ? undefined : unref(options.workerStatus)
          })
      }
    })
  )
}

/**
 * 挂载到一个 DOM 容器（最小形态：消费方连 `createApp` 都不用写）。
 *
 * 只安装 Vue 应用本身；不 `app.use` 任何 UI 框架，也不需要消费方先装 Element Plus。
 */
export function mountIotDataPage(
  target: string | Element,
  component: Component
): App {
  const app = createApp(component)
  app.mount(target)
  return app
}
