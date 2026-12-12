// 本包的自注册入口。
//
// 宿主的依赖发现器（宿主真实注册模块（`ui/src/host/registrations.ts`））只读 `package.json` 的 `./di` 导出并显式
// import 这个文件；类上的 `@Single(CompiletimePlugin)` 因此进 Inversify 元数据，
// 组合根一次 `getAll(CompiletimePlugin)` 就把它装进启动序列。
//
// ## 为什么词条注册必须在 `./di`，而不是市场插件里
//
// `/login` 是宿主 `router.ts` 里的静态路由，页面由本包直接提供（`/m/login` 只剩一条
// 跳到 `/login` 的兼容重定向：移动端排版由视口断点选，不由地址前缀选）；
// 市场条目（`login-ui/settings`）要等 `FeaturePluginsCompiletimePlugin` 在 `final`
// 阶段装载才 `apply`，而 Vue 应用在更早的 `final` 里就 `mount()` 过了。
// 把 `registerMessages()` 放在市场条目里，首帧（也就是用户看到的登录页）会先拿到
// 一批键名，插件装好才换成中文 —— 一闪而过，但截图与首屏断言都会抓到。
//
// `after-app` 早于 `final`，又晚于 i18n 端口发布的 `before-app`，正好是「端口在、
// 应用还没挂」的那一段。
import type { Context } from '@deepseek-ai/cordis'
import {
  CompiletimePlugin,
  Single,
  type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import './host-routes.ts'
import { messages } from './messages'

/**
 * 把 `login.*` 词条并入宿主词表。
 *
 * 词条必须与用到它们的组件同包：只装功能包、没改宿主词条表的应用也要能显示中文，
 * 所以不写回 `@zjarlin/i18n` 的壳表（那张表只放壳与账号词条）。
 *
 * 扁平表直接交出去：端口契约只认整串键（`'login.layout'`），嵌套词条要先过
 * `flattenMessages` —— 本包是扁平表，不需要。
 */
@Single(CompiletimePlugin)
export class LoginMessagesCompiletimePlugin extends CompiletimePlugin {
  readonly manifest: CompiletimePluginManifest = {
    id: 'login-ui/messages',
    name: '登录页词条',
    description: '把登录页与登录页设置面板的词条并入宿主词表。',
    category: 'layout'
  }

  override readonly phase = 'after-app' as const

  override apply(root: Context): void {
    // 端口缺席（宿主没装 `@zjarlin/i18n`）时静默跳过：组件里的 `t()` 会退回键名，
    // 那是「没有词条能力」的既有语义，不该让登录页整体装配失败。
    root.get('host:i18n', false)?.registerMessages(messages)
  }
}
