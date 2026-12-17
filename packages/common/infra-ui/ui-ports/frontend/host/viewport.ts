import { onBeforeUnmount, ref, type Ref } from 'vue'
import { onResolverChange, getServiceOptional } from '@zjarlin/cordis-ext/resolver'
import { HOST_VIEWPORT, MOBILE_QUERY, type HostViewportPort } from '../../shared/viewport.ts'

/**
 * 宿主视口端口。
 *
 * 页面包不能读应用壳的 `useAppStore().getMobile`（会把壳的 pinia 拖进 studio），
 * 但详情/描述列表需要按移动端切换排版。宿主把「移动端」的响应式引用绑定到
 * `HOST_VIEWPORT`；未注入时固定为桌面端，独立预览与测试按桌面布局渲染。
 *
 * 真实宿主的绑定在 `./viewport-plugin.ts`（`provide` 阶段，随 ui-ports 的 `./di`
 * 一起装载）；断点常量在 `../../shared/viewport.ts`。
 * 三个独立形态（`iot-device/standalone`、`ui/scripts/iot-hotplug`、`ui/scripts/component-shots`）
 * 仍自己 `bindInstance(HOST_VIEWPORT, { mobile: ref(false) })`：它们要的是**确定性**，
 * 不是「跟着窗口变」。
 */
export type { HostViewportPort } from '../../shared/viewport.ts'

/** 一个视口断点的订阅：`mobile` 是响应式引用，`dispose` 解除媒体查询监听。 */
export interface ViewportMobile {
  readonly mobile: Ref<boolean>
  readonly dispose: () => void
}

/**
 * 创建断点订阅（**不依赖 Vue 组件生命周期**）。
 *
 * 三个消费方的挂载方式各不相同，共用这一段实现：
 *
 * | 消费方 | 谁回收 |
 * | --- | --- |
 * | 本文件的 `useIsMobile()`（壳、登录页、入口门） | `onBeforeUnmount` |
 * | `HOST_VIEWPORT` 的绑定插件（`./viewport-plugin.ts`） | Cordis Fiber 的 `effect` |
 * | 独立预览 / 截图夹具（自己 `bindInstance`） | 进程结束 |
 *
 * 监听 `change` 而不是 `resize`：`matchMedia` 的 `change` 只在跨越断点时触发一次，
 * 拖动窗口不会再跑一堆与断点无关的重排回调。SSR / 单测没有 `window` 时按桌面处理
 * （`false`），**且首帧就是真实值** —— 等到 `onMounted` 再赋会让桌面偏好在手机上
 * 闪一下再退回侧栏。
 */
export function createViewportMobile(): ViewportMobile {
  const query =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia(MOBILE_QUERY)
      : undefined
  const mobile = ref(query?.matches ?? false)
  const update = () => {
    mobile.value = query?.matches ?? false
  }
  query?.addEventListener('change', update)
  return {
    mobile,
    dispose: () => query?.removeEventListener('change', update)
  }
}

/** 当前视口是否窄屏（`<= MOBILE_QUERY`），随组件生命周期回收监听器。 */
export function useIsMobile(): Ref<boolean> {
  const { mobile, dispose } = createViewportMobile()
  onBeforeUnmount(dispose)
  return mobile
}

/**
 * 兜底**固定桌面端**，不跟随真实视口。
 *
 * 只有「没有宿主」的场合会读到它：SSR、单测、以及忘记绑定的独立预览。这些场合
 * 要的是确定性（同一份夹具在哪台机器上都截出同一张图），跟着窗口变反而更糟。
 */
const fallback: HostViewportPort = { mobile: ref(false) }

const current = (): HostViewportPort => getServiceOptional(HOST_VIEWPORT) ?? fallback

/** 当前是否移动端（宿主响应式引用）。 */
export let mobile: Ref<boolean> = current().mobile

onResolverChange(() => {
  mobile = current().mobile
})
