import type { Context } from '@deepseek-ai/cordis'
import { appConfig } from '@zjarlin/config-center/host'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import ElementPlus from 'element-plus'
import en from 'element-plus/es/locale/lang/en'
import zhCn from 'element-plus/es/locale/lang/zh-cn'

/** 安装 Element Plus 时只需要一个具备 `use()` 的应用对象。 */
interface VueAppLike {
  use(plugin: unknown, ...options: unknown[]): void
}

const VUE_APP = 'vue-app'

const ELEMENT_PLUS_LOCALES: Record<string, unknown> = {
  'zh-CN': zhCn,
  'en-US': en
}

/** Element Plus 是基础控件包的前提；语言取自运行期配置。 */
@Single(CompiletimePlugin)
export class ElementPlusCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    name: 'Element Plus',
    description: '应用基础组件与主题能力。',
    version: '2.x'
  }

  override readonly phase = 'after-app' as const

  override apply(root: Context): void {
    const locale =
      ELEMENT_PLUS_LOCALES[appConfig.locale] ?? ELEMENT_PLUS_LOCALES['zh-CN']
    root.plugin({
      name: `${this.id}/vue-install`,
      inject: [VUE_APP],
      apply(ctx: Context): void {
        ;(ctx.get(VUE_APP) as VueAppLike).use(ElementPlus, { locale })
      }
    })
  }
}
