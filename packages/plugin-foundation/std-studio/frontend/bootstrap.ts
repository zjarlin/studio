import type { Context } from '@deepseek-ai/cordis'
import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import zhCN from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import 'virtual:uno.css'
import './plugins/layout/styles/components.css'
import { configureMessages } from '@zjarlin/i18n/messages'
import { createVueI18n } from '@zjarlin/i18n/vue'
import './shell.css'
import App from './App.vue'
import { contextKey } from './kernel/registry'
import { UiSkinPlugin } from '@zjarlin/ui-overlay/ui-skin'
import { registerElementPlusSkin } from '@zjarlin/ui-overlay-adapter-element-plus'
import { registerBlenderSkin } from '@zjarlin/ui-overlay-adapter-blender'
import auth from './plugins/auth'
import router from './plugins/router'
import layout from './plugins/layout'
import views from './plugins/views'
import menuCatalog from './plugins/menu-catalog'
import pageAgent from './plugins/page-agent'
import settings from './plugins/settings'
import theme from './plugins/theme'
import marketplace from './plugins/marketplace'
import operationLog from './plugins/operation-log'
import runtimeCrud from './plugins/runtime-crud'

/** Vue 与业务插件延迟到 DevTools 准备完成后再求值；DevTools 自身不得阻塞首屏。 */
export async function mountStudio(root: Context, devToolsReady?: Promise<unknown>): Promise<void> {
  // DevTools 允许在后台补装；session 慢时不能让业务首屏一直等它。
  void devToolsReady
  configureMessages({ 'account.logout': '退出登录', 'account.logoutConfirm': '确定退出登录吗？' })
  // runtime-crud 在 page-agent 之后装载：元数据编辑器要把页面助手注册表绑进同一个解析器。
  for (const plugin of [auth, router, layout, operationLog, views, menuCatalog, pageAgent, runtimeCrud, settings, theme, marketplace]) {
    await root.plugin(plugin)
  }
  // 屏蔽浏览器原生右键菜单（返回/重新加载/翻译/检查等）：window 捕获阶段统一 preventDefault，
  // 子组件 @contextmenu.prevent 仍收到事件弹自绘菜单，没被处理的一律不弹系统菜单。
  const onContextMenu = (event: MouseEvent) => event.preventDefault()
  window.addEventListener('contextmenu', onContextMenu, { capture: true })
  root.effect(() => () => window.removeEventListener('contextmenu', onContextMenu, { capture: true }))
  const navigation = root.get('std:router')!
  const { i18n, port: i18nPort } = createVueI18n({ locale: 'zh-CN' })
  root.provide('host:i18n', i18nPort)
  const app = createApp(App).provide(contextKey, root).use(navigation).use(i18n).use(ElementPlus, { locale: zhCN })
  const skins = root.get('std:ui-skins')
  if (skins) {
    registerElementPlusSkin(skins)
    registerBlenderSkin(skins)
    app.use(UiSkinPlugin, { registry: skins })
  }
  await navigation.isReady()
  app.mount('#app')
}
