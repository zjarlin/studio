import { createApp } from 'vue'
import ElementPlus from 'element-plus'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import 'element-plus/dist/index.css'
import 'element-plus/theme-chalk/dark/css-vars.css'
import './styles/theme.css'
import 'virtual:uno.css'
import { installPageHost } from './compat'
import { installHostPorts } from './compat/host'
import { UPLOAD_FILE_API } from '@ui-kit/components/UploadFile'
import * as FileApi from '@zjarlin/system-api/infra/file/index'
import { appConfig } from './config'
import { router } from './router'
import App from './App.vue'
import { installDevTools } from '@zjarlin/devtools/runtime'
import { devtoolsEnabled } from '@/utils/devtools'
import { checkPermi, checkRole } from '@/utils/permission'

// 标签页标题来自 app.config.json：模板 index.html 的 <title> 是空的，
// 不设置就会出现「浏览器标签页没有名字」。
document.title = appConfig.title

/**
 * 装配应用。
 *
 * 之所以包成 async：DevTools 钩子必须在 createApp()/mount() 之前装好。
 * Vue 的 renderer 在模块求值时就调用 setDevtoolsHook()，钩子缺席后 3 秒即丢弃事件，
 * 迟到的钩子再也拿不到 app:init 与组件树。未授权时 installDevTools() 立即返回，
 * 不会额外下载任何 chunk。不用顶层 await，避免宿主构建目标对 TLA 的额外要求。
 */
const bootstrap = async (): Promise<void> => {
  if (devtoolsEnabled()) {
    await installDevTools()
  }

  // 页面包通过 @ui-kit/host 读取的宿主能力（配置、会话、字典、缓存、请求、账号）
  // 必须在 createApp()/mount() 之前注入一次；不注入的话包内拿到空字典、无令牌。
  installHostPorts()

  const app = createApp(App)
  // 编译期把 v-hasPermi / v-hasRole 降级成 v-if 后，模板里的条件就是这两个全局方法
  // （`vite.config.ts` 的 demotePermissionDirectives）；未授权时组件根本不会创建。
  app.config.globalProperties.$hasPermi = checkPermi
  app.config.globalProperties.$hasRole = checkRole
  app.use(ElementPlus, { locale: zhCn })
  installPageHost(app)
  // 上传组件只认注入的文件接口，未注入会直接抛错；唯一实现在 system-api。
  app.provide(UPLOAD_FILE_API, FileApi)
  app.use(router)
  app.mount('#app')
}

void bootstrap()
