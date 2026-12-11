/**
 * 驾驶舱的默认装配：把「选择」这件事接进配置中心的偏好命名空间。
 *
 * 这一条属于**端口**而不是功能开关：面板与设置页都要读它，缺了就只能显示空态。
 * 可装卸的是**呈现器**（见各业务包的 `./cordis-plugin`）与设置页签（见本包
 * `./cordis-plugin`）—— 端口本身没有「卸掉更合理」的形态。
 *
 * `./di` 由宿主 宿主真实注册模块（`ui/src/host/registrations.ts`） 在 DI bridge 之前静态 import，所以
 * `@Single(CompiletimePlugin)` 的登记一定能进容器；`apply()` 里才拿到 Cordis 上下文，
 * 因为偏好命名空间必须挂在某个 Fiber 上（否则卸载时没人清理它）。
 */
import type { Context } from '@deepseek-ai/cordis'
import { CompiletimePlugin, Single, type CompiletimePluginManifest } from '@zjarlin/cordis-ext/frontend'
import { CockpitSelectionPort } from '../shared/contracts.ts'
import { createCockpitSelection } from './service/selection.ts'

@Single(CompiletimePlugin)
export class CockpitCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: 'large-screen/cockpit-port',
    name: '驾驶舱选择',
    description: '把首屏驾驶舱的选择落到用户偏好，并提供给首屏面板与设置页。',
    category: 'layout'
  }

  override readonly phase = 'after-app' as const

  override apply(root: Context): void {
    // `after-app` 阶段配置中心（`before-app`）已经装好，`host:configuration` 一定在场；
    // 缺了要响亮失败 —— 静默不给端口会让首屏永远显示「尚未选择驾驶舱」。
    root.di.bindInstance(CockpitSelectionPort, createCockpitSelection(root))
  }
}
