// `@zjarlin/mobile-ui` 的内核插件：移动端组件库（Vant）的注册。
//
// 以前由 `@zjarlin/layout`（`frontend/di.ts`）注册——那是「主包替业务包装依赖」：
// 桌面宿主明明不用 vant，也被迫挂上整套移动组件库。现在收回给真正消费它的包：
// 谁的组件写 `<van-*>`，谁自己装（与 ui-kit 的 `ElementPlusCompiletimePlugin` 同一原则）。
//
// 宿主已声明 `vant`（peer），本包只负责「装进应用」；宿主侧由 宿主真实注册模块（`ui/src/host/registrations.ts`）
// 扫描本包 `package.json` 的 `exports['./di']` 自动副作用导入，不需要宿主写一行。
import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import { createVueEffectPlugin } from '@zjarlin/cordis-ext/frontend/vue-app'
import { defineAsyncComponent } from 'vue'

const vantComponents = {
  VanButton: 'Button',
  VanCellGroup: 'CellGroup',
  VanDialog: 'Dialog',
  VanField: 'Field',
  VanIcon: 'Icon',
  VanNavBar: 'NavBar',
  VanRadio: 'Radio',
  VanRadioGroup: 'RadioGroup',
  VanTabbar: 'Tabbar',
  VanTabbarItem: 'TabbarItem',
  VanUploader: 'Uploader'
} as const

async function loadVant() {
  const [vant] = await Promise.all([import('vant'), import('vant/lib/index.css')])
  return vant
}

/**
 * Vant 移动端组件库。
 *
 * 保留移动壳的 `resolveComponent` 契约，首次渲染 Vant 组件时才加载库和样式。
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
    await root.plugin(createVueEffectPlugin(this.id, ({ app }) => {
      for (const [name, exportName] of Object.entries(vantComponents)) {
        app.component(name, defineAsyncComponent(async () => (await loadVant())[exportName]))
      }
    }))
  }
}
