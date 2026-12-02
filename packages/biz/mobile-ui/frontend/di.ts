// `@zjarlin/mobile-ui` 的内核插件：移动端组件库（Vant）的注册。
//
// 以前由 `@zjarlin/layout`（`frontend/di.ts`）注册——那是「主包替业务包装依赖」：
// 桌面宿主明明不用 vant，也被迫挂上整套移动组件库。现在收回给真正消费它的包：
// 谁的组件写 `<van-*>`，谁自己装（与 ui-kit 的 `ElementPlusCompiletimePlugin` 同一原则）。
//
// 宿主已声明 `vant`（peer），本包只负责「装进应用」；宿主侧由 `virtual:cordis-plugins`
// 扫描本包 `package.json` 的 `exports['./di']` 自动副作用导入，不需要宿主写一行。
import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import { createVuePlugin } from '@zjarlin/cordis-ext/frontend/vue-app'
import Vant from 'vant'
import 'vant/lib/index.css'

/**
 * Vant 移动端组件库。
 *
 * 移动业务壳与个人中心的页面都写 `<van-*>`，「Vant 已 `app.use`」是这些页面的**前提**。
 * 消费方都有 `resolveComponent` 探测（未注册时优雅降级/不渲染），所以本插件卸载
 * （插件市场下架本包）不会让移动壳崩掉——只是默认底栏消失，与探测语义一致。
 *
 * `createVuePlugin` 自带 `inject: ['vue-app']`：不需要 `dependsOn`，那个插件由宿主提供，
 * 而「装进应用」只依赖服务名，不依赖类身份。
 */
@Single(CompiletimePlugin)
export class VantCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: 'Vant',
    description: '注册移动端组件库及全局样式。',
    version: '4.x'
  }

  override readonly phase = 'after-app' as const

  override async apply(root: Context): Promise<void> {
    await root.plugin(createVuePlugin(this.id, Vant))
  }
}
