/**
 * 驾驶舱选择的默认实现：直接落配置中心的偏好命名空间。
 *
 * ## 为什么选择存「偏好」而不是「后台配置」
 *
 * 驾驶舱是**这台部署的样子**，不是账号的样子吗？两种读法都有道理，但这里的取舍是：
 * 「进系统先看到哪一份画面」跟主题、页签开关同类，属于用户可见的界面偏好。存偏好有三条好处：
 *
 *   1. 不需要新表、新端点、新权限码 —— `/system/user/preferences/**` 已经在跑；
 *   2. 换人登录看到自己的驾驶舱，而不是全租户互相覆盖；
 *   3. 装配失败时回落默认值，不会因为一次保存失败让首屏变白。
 *
 * 需要「全租户统一指定驾驶舱」的部署，把 `CockpitSelectionPort` 换成读 `infra_config`
 * 的实现即可 —— 契约只要求 `value` 是响应式、`select/reset` 可调用。
 */
import type { Context } from '@deepseek-ai/cordis'
import type { CustomConfigHandle } from '@zjarlin/config-center/shared'
// `registerCustomConfig` 在 `./application` 子入口（`@zjarlin/config-center` 的 `.` 只导出
// 运行期配置中心本身）；`@zjarlin/config-center/host` 消费端门面转出的也是同一个实现。
import { registerCustomConfig } from '@zjarlin/config-center/application'
import { COCKPIT_CONFIG_ID, type CockpitConfig, type CockpitSelection } from '../../shared/contracts.ts'
import { CockpitSelectionPort } from '../../shared/contracts.ts'
import { normalizeCockpitConfig } from '../../shared/normalize.mjs'

/**
 * 把配置中心句柄包成端口。
 *
 * 不缓存 `value`：句柄的 `value` getter 读的是配置中心的 `reactive` 段，
 * 组件里 `computed(() => port.value.code)` 因此能逐帧跟踪。若这里
 * `readonly value = handle.value` 拷一份，改完要刷新才生效 —— 症状是
 * 「点了设为驾驶舱，首屏没变，刷新一下又对了」。
 */
export class PreferenceCockpitSelection extends CockpitSelectionPort {
  constructor(private readonly handle: CustomConfigHandle<CockpitConfig>) {
    super()
  }

  get value(): Readonly<CockpitConfig> {
    return this.handle.value
  }

  select(selection: CockpitSelection): void {
    this.handle.update({
      kind: selection.kind,
      code: selection.code,
      title: selection.title
    })
  }

  reset(): void {
    this.handle.reset()
  }
}

/**
 * 注册驾驶舱偏好命名空间并返回端口。
 *
 * `owner` 必须是**发起注册的 Cordis Fiber**：配置中心把句柄的生命周期挂在它上面，
 * 插件卸载时命名空间一起消失，不在偏好里留下一个没有主人的键。
 */
export function createCockpitSelection(owner: Context): CockpitSelectionPort {
  const handle = registerCustomConfig<CockpitConfig>(owner, {
    id: COCKPIT_CONFIG_ID,
    // 默认空：没有 `code` 就是「未选择」，由呈现器决定回落，不在偏好里写死一个业务画面。
    defaults: {},
    normalize: (value, fallback) => ({ ...fallback, ...normalizeCockpitConfig(value) })
  })
  return new PreferenceCockpitSelection(handle)
}
