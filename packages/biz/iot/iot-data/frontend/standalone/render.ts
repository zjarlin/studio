import { computed, createApp, defineComponent, h, markRaw, type App, type Component } from 'vue'
import ElementPlus, { ElConfigProvider, useGlobalConfig } from 'element-plus'
import type { Language } from 'element-plus/es/locale'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import type { IotDeviceDataService } from '../../shared/index.ts'
import DeviceDataPage from './DeviceDataPage.vue'
import { injectIotDataStyles } from './styles.ts'

export interface IotDataPageComponentOptions {
  readonly title?: string
  readonly pageSize?: number
  /**
   * Element Plus 语言包。
   *
   * 不传时的解析顺序：消费方已通过 `app.use(ElementPlus, { locale })` 或外层
   * `ElConfigProvider` 设过就沿用，否则用 `zh-cn`（本页文案是中文，分页/空态不该
   * 混排英文）。显式传值优先级最高。
   */
  readonly locale?: Language
  /**
   * 是否让组件自带注入 Element Plus 的 CSS。缺省 `true`。
   *
   * 消费方已经全局引过 Element Plus 样式时传 `false`，避免多塞 300KB。
   * 本页自己的样式（内边距、表格、徽标）始终注入 —— 它只此一份。
   */
  readonly elementPlus?: boolean
}

/**
 * 把服务固定到页面组件上，供路由记录/宿主直接复用。
 *
 * 组件自带 `ElConfigProvider`：路由形态下页面是被消费方的 app 渲染的，那边**没有**
 * `app.use(ElementPlus, { locale })`，不自己提供语言包时分页会退成英文 `Total / /page`。
 * 自带之后，「一行 render」与「一行注册路由」两种形态的分页文案一致。
 *
 * 但不硬改成中文：消费方已经设过语言就沿用他的（见 {@link IotDataPageComponentOptions.locale}）。
 */
export function createIotDataPageComponent(
  service: IotDeviceDataService,
  options: IotDataPageComponentOptions = {}
): Component {
  const { locale, elementPlus, ...pageProps } = options
  return markRaw(
    defineComponent({
      name: 'IotDataPageHost',
      setup() {
        // 在组件里注入而不是在 `render()` 里：路由形态下页面由消费方的 app 渲染，
        // `runtime.render()` 从未执行；样式若只挂在 render 上，那一页就没有样式。
        injectIotDataStyles({ elementPlus })
        // 必须在 setup 里读：`useGlobalConfig()` 先 `inject` 外层 ConfigProvider，
        // 拿不到再回落到 `app.use(ElementPlus, ...)` 设置的全局配置。
        const inherited = useGlobalConfig()
        const resolved = computed<Language>(() => locale ?? inherited.value?.locale ?? zhCn)
        return () =>
          // ConfigProvider 的 `locale` prop 与 `Language` 不同源，只做透传。
          h(ElConfigProvider, { locale: resolved.value as never }, () =>
            h(DeviceDataPage, { service, ...pageProps })
          )
      }
    })
  )
}

/**
 * 挂载到一个 DOM 容器。
 *
 * 默认把 Element Plus 与页面样式一起注入，保证「一行 render」在任意 Vue 应用里
 * 都不是裸 HTML。消费方已经装过 Element Plus 时传 `elementPlus: false`。
 *
 * `locale` 同样在 `app.use(ElementPlus)` 时生效；不传就落到 `zh-cn`。
 */
export function mountIotDataPage(
  target: string | Element,
  component: Component,
  options: { elementPlus?: boolean; locale?: Language } = {}
): App {
  injectIotDataStyles(options)
  const app = createApp(component)
  if (options.elementPlus !== false) app.use(ElementPlus, { locale: (options.locale ?? zhCn) as never })
  app.mount(target)
  return app
}
