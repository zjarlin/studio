import { defineAsyncComponent } from 'vue'
import { SettingsTabContribution } from '@zjarlin/layout'
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import { t } from '@zjarlin/i18n/host'

const LoginSettingsTab = defineAsyncComponent(() => import('./LoginSettingsTab.vue'))

/**
 * 登录页设置页签。
 *
 * 贡献写成类而不是字面量：token 是抽象类，`contribute()` 要求它的形状。
 * 生命周期仍归插件 —— `apply` 在插件 Fiber 内登记，卸载后页签跟着消失。
 *
 * `title` 是 **getter**，不是字段。宿主真实注册模块（`ui/src/host/registrations.ts`） 用**静态 import** 引入本文件
 * （它同时要 `./di` 的副作用），所以模块体在 `InversifyUi` 建容器、i18n 端口发布之前
 * 就执行了；写成 `readonly title = t('login.tab')` 会在那一刻把键名冻进对象，
 * 之后设置抽屉永远显示 `login.tab`。抽屉渲染时读取 getter，才拿到真正的译文。
 */
class LoginSettingsContribution extends SettingsTabContribution {
  readonly id = 'login'
  get title(): string {
    return t('login.tab')
  }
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
      // 词条不在这里注册：它归 `./di` 的 `LoginMessagesCompiletimePlugin`（`after-app`）。
      // 市场条目在 `final` 阶段才 apply，而应用在更早的 `final` 里已经 `mount()`，
      // 在这里 `registerMessages()` 会让首帧的登录页直出键名。
      ctx.di.contribute(SettingsTabContribution, new LoginSettingsContribution())
    },
  },
})
