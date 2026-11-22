import { LAYOUT_SETTINGS_SLOT } from '@zjarlin/layout'
import { createPluginMarketRegistration } from '@zjarlin/plugin-market'
import LoginSettingsTab from './LoginSettingsTab.vue'
import { t } from './i18n'

export default createPluginMarketRegistration({
  id: 'login-ui/settings',
  name: '登录页设置',
  description: '向设置中心提供登录页编辑与预览。',
  category: 'layout',
  builtIn: true,
  plugin: {
    name: 'login-ui/settings',
    inject: ['layout'],
    apply(ctx) {
      ctx.layout.register(LAYOUT_SETTINGS_SLOT, {
        id: 'login',
        title: t('login.tab'),
        order: -100,
        public: true,
        component: LoginSettingsTab
      })
    }
  }
})
