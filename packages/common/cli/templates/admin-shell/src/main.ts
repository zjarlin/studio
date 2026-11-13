import { createApp } from 'vue'
import { createI18n } from 'vue-i18n'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import '@ui-kit/styles/theme.css'
import 'virtual:uno.css'
import { installPageHost } from '@ui-kit/compat'
import { installHostPorts } from '@ui-kit/compat/host'
import * as shellConfig from './config'
import * as shellAuth from '@ui-kit/utils/auth'
import * as shellDict from '@ui-kit/utils/dict'
import { copyMessages, configureMessages } from '@ui-kit/locales'
import { messages as exampleMessages } from './features/examples/messages'
import { messages as loginMessages } from '@zjarlin/feature-login/messages'
import LoginSettings from '@zjarlin/feature-login/settings'
import LoginPreview from '@zjarlin/feature-login/preview'
import Iconify from '@purge-icons/generated'
import { installRuntimeCrud } from '@zjarlin/runtime-crud-ui/install'
import { UPLOAD_FILE_API } from '@ui-kit/components/UploadFile'
import * as FileApi from '@zjarlin/system-api/infra/file/index'
import { appConfig, initializeConfigurationCenter } from './config'
import { router } from './router'
import App from './App.vue'
import { installDevTools } from '@zjarlin/devtools/runtime'
import { devtoolsEditorLink, devtoolsEnabled } from '@ui-kit/utils/devtools'
import { checkPermi, checkRole } from '@ui-kit/utils/permission'

// 配置请求前注入宿主端口，避免共享请求客户端捕获默认 API 地址。
configureMessages(exampleMessages, loginMessages)
installHostPorts({
  config: shellConfig,
  auth: shellAuth,
  dict: shellDict,
  permission: { checkPermi, checkRole },
  iconify: { renderSVG: (icon: string) => Iconify.renderSVG(icon) },
  components: { LoginSettings, LoginPreview }
})

/**
 * 装配应用。
 *
 * 之所以包成 async：运行期配置（标题、logo、主题色、登录页、开关、DevTools 门控）
 * 来自后端，必须在 `createApp()`/`mount()` 之前拿到；DevTools 钩子也必须在同一窗口内装好。
 * Vue 的 renderer 在模块求值时就调用 setDevtoolsHook()，钩子缺席后 3 秒即丢弃事件，
 * 迟到的钩子再也拿不到 app:init 与组件树。未授权时 installDevTools() 立即返回，
 * 不会额外下载任何 chunk。不用顶层 await，避免宿主构建目标对 TLA 的额外要求。
 */
const bootstrap = async (): Promise<void> => {
  // 先拉运行期配置再决定标题与 DevTools：反过来会让页面先闪一遍默认品牌，
  // 而 DevTools 的门控角色本身就来自这份配置。
  await initializeConfigurationCenter()
  // index.html 的 <title> 只是构建期首帧（`%VITE_APP_TITLE%` 占位，由 Vite 填充），
  // 真实标题（含用户偏好里的覆盖）以运行期配置为准。
  document.title = appConfig.title

  if (devtoolsEnabled()) {
    // editorLink 让拾取卡片多一个「在 VS Code 打开」：线上产物在服务器上，
    // 只有编辑器协议能把「服务器上的文件」交给开发者本机的 VS Code（含 Remote-SSH）。
    await installDevTools({ editorLink: devtoolsEditorLink() })
  }

  const i18n = createI18n({
    legacy: false,
    globalInjection: true,
    locale: 'zh-CN',
    fallbackLocale: 'zh-CN',
    messages: { 'zh-CN': copyMessages() },
    flatJson: true
  })
  const app = createApp(App)
  // 编译期把 v-hasPermi / v-hasRole 降级成 v-if 后，模板里的条件就是这两个全局方法
  // （`vite.config.ts` 的 demotePermissionDirectives）；未授权时组件根本不会创建。
  app.config.globalProperties.$hasPermi = checkPermi
  app.config.globalProperties.$hasRole = checkRole
  app.use(ElementPlus, { locale: zhCn })
  app.use(i18n)
  installRuntimeCrud(app)
  installPageHost(app)
  // 上传组件只认注入的文件接口，未注入会直接抛错；唯一实现在 system-api。
  app.provide(UPLOAD_FILE_API, FileApi)
  app.use(router)
  app.mount('#app')
}

void bootstrap()
