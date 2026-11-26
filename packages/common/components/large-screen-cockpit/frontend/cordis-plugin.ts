import { SettingsTabContribution } from '@zjarlin/layout'
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import CockpitSettings from './components/cockpit-settings/CockpitSettings.vue'
import { t } from './i18n/index.ts'

/**
 * 驾驶舱的设置页签。
 *
 * 写成类而不是字面量：token 是抽象类，`contribute()` 要的就是它的形状。
 * 生命周期归插件 —— `apply` 在插件 Fiber 内登记，卸载后页签跟着消失。
 */
class CockpitSettingsContribution extends SettingsTabContribution {
  readonly id = 'cockpit'
  readonly title = t('cockpit.title')
  readonly description = t('cockpit.settingsDescription')
  override readonly order = -50
  readonly component = CockpitSettings
}

/**
 * 市场条目：驾驶舱设置。
 *
 * `defaultEnabled: true` + `builtIn: false` = 「构建期就带上、用户可关」。
 * 关掉它只影响设置抽屉里的那个页签；首屏面板与已有选择仍在（端口在 `./di` 里），
 * 因为把设置入口也一起卸掉会让「换驾驶舱」变得无处可去。
 */
export default createPluginMarketRegistration({
  id: 'large-screen/cockpit-settings',
  name: '驾驶舱设置',
  description: '在设置中心选择进入系统后首先展示的画面。',
  category: 'layout',
  publisher: '平台 UI',
  defaultEnabled: true,
  builtIn: false,
  plugin: {
    name: 'large-screen/cockpit-settings',
    inject: ['di'],
    apply(ctx) {
      ctx.di.contribute(SettingsTabContribution, new CockpitSettingsContribution())
    }
  }
})
