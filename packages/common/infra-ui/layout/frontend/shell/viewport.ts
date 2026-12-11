import { onBeforeUnmount, type Ref } from 'vue'
import { MOBILE_QUERY } from '@zjarlin/ui-ports/shared/viewport'
import { createViewportMobile } from '@zjarlin/ui-ports/host/viewport'

// 断点常量住在 `@zjarlin/ui-ports/shared/viewport`：它是宿主视口端口（`HOST_VIEWPORT`）的
// 一半，ui-kit 自己的组件（`Descriptions` 的纵向/横向）读的也是它。订阅实现在
// `@zjarlin/ui-ports/host/viewport`（`createViewportMobile`），由绑定插件与这里共用。
// 布局包**不再定义第二份字面量** —— 那正是「改一处漏一处、手机进了壳而登录页还是
// 桌面双栏」的老病因。
export { MOBILE_MAX_WIDTH, MOBILE_QUERY } from '@zjarlin/ui-ports/shared/viewport'
export { createViewportMobile, type ViewportMobile } from '@zjarlin/ui-ports/host/viewport'

/** 当前视口是否窄屏（`<= MOBILE_QUERY`），随组件生命周期回收监听器。 */
export function useIsMobile(): Ref<boolean> {
  const { mobile, dispose } = createViewportMobile()
  onBeforeUnmount(dispose)
  return mobile
}
