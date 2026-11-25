import { SettingsTabContribution } from '@zjarlin/layout'
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import LoginSettingsTab from './LoginSettingsTab.vue'
import { t } from './i18n'

/**
 * 登录页设置页签。
 *
 * 贡献写成类而不是字面量：token 是抽象类，`contribute()` 要求它的形状。
 * 生命周期仍归插件 —— `apply` 在插件 Fiber 内登记，卸载后页签跟着消失。
 */
class LoginSettingsContribution extends SettingsTabContribution {
  readonly id = 'login'
  readonly title = t('login.tab')
  override readonly order = -100
  readonly public = true
  readonly component = LoginSettingsTab
}

export default createPluginMarketRegistration({
  id: 'login-ui/settings',
  name: '登录页设置',
  description: '向设置中心提供登录页编辑与预览。',
  category: 'layout',
  builtIn: true,
  plugin: {
    name: 'login-ui/settings',
    inject: ['di'],
    apply(ctx) {
      ctx.di.contribute(SettingsTabContribution, new LoginSettingsContribution())
    },
  },
})
