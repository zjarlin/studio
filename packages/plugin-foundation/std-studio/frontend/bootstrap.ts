import type { Context } from '@deepseek-ai/cordis'
import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import zhCN from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import 'virtual:uno.css'
import './plugins/layout/styles/components.css'
import { configureMessages } from '@zjarlin/i18n/messages'
import './shell.css'
import App from './App.vue'
import { contextKey } from './kernel/registry'
import auth from './plugins/auth'
import router from './plugins/router'
import layout from './plugins/layout'
import views from './plugins/views'
import menuCatalog from './plugins/menu-catalog'
import pageAgent from './plugins/page-agent'
import settings from './plugins/settings'
import theme from './plugins/theme'
import marketplace from './plugins/marketplace'

/** Vue 与业务插件延迟到 DevTools 钩子安装后再求值。 */
export async function mountStudio(root: Context): Promise<void> {
  configureMessages({ 'account.logout': '退出登录', 'account.logoutConfirm': '确定退出登录吗？' })
  for (const plugin of [auth, router, layout, views, menuCatalog, pageAgent, settings, theme, marketplace]) {
    await root.plugin(plugin)
  }
  const navigation = root.get('std:router')!
  const app = createApp(App).provide(contextKey, root).use(navigation).use(ElementPlus, { locale: zhCN })
  await navigation.isReady()
  app.mount('#app')
}
