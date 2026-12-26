import { Context } from '@deepseek-ai/cordis'
import { devToolsPlugin } from '@zjarlin/devtools/cordis-plugin'
import { canUseDevTools as hasDevToolsAccess } from './devtools-access'

/**
 * 入口顺序不能交换：Vue 渲染器在模块求值时就读取 DevTools 钩子，而钩子必须先于 Vue 安装。
 * 权限只决定是否安装；匿名超管与管理员可看，操作员、只读用户不看。
 */
async function canUseDevTools(): Promise<boolean> {
  try {
    const response = await fetch('/api/session', { headers: { Accept: 'application/json' } })
    if (!response.ok) return false
    const session = await response.json()
    return hasDevToolsAccess(session)
  } catch {
    return false
  }
}

const root = new Context()
// DevTools 装钩子的最后期限是页面启动后 3 秒，不能挡住业务首屏。
// 先让角色可用时立刻装；查询慢或失败就后台补，不把整个应用停在这个请求上。
let devToolsReady: Promise<void>
try {
  devToolsReady = Promise.resolve().then(async () => {
    const allowed = await canUseDevTools()
    if (allowed) await root.plugin(devToolsPlugin({
      allowed: () => allowed,
      initialVisible: true,
      editorLink: __STD_DEVTOOLS_EDITOR_LINK__ ?? undefined,
      // inspectorWorkspacePaths 已把 data-v-inspector 改成仓库根相对路径。
      // 这里再加前缀会把同一段路径拼两次，点按钮打开的不是那个文件。
      viteBase: '',
    }))
  }).catch(() => undefined)
} catch {
  devToolsReady = Promise.resolve()
}
const { mountStudio } = await import('./bootstrap')
await mountStudio(root, devToolsReady)
