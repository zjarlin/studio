// ui-kit 的内核插件：**端口由谁定义、就由谁绑定**，组件库由**用它的包**装配。
//
// 这几个插件以前全写在宿主 `ui/src/cordis-plugins/providers.ts` 里。它们绑的每一个东西
// （`HOST_REQUEST_CLIENT`、`HOST_STORAGE`、`SYSTEM_SERVICES`、`HOST_ICON_RENDERER`、
// `CONFIGURATION_CENTER_INPUT`）与本包 `frontend/` 的实现**全部**在 ui-kit 内，宿主那几行
// 只是「把 A 包里的 token 绑到 A 包里的实现」—— 换一个宿主就得抄一遍，抄漏的症状还很隐蔽：
//   * 漏绑 `HOST_STORAGE` → 页签与字典缓存静默走内存，刷新即丢；
//   * 漏绑 `HOST_REQUEST_CLIENT` → 所有 `useService(..., { optional: true })` 拿到 `undefined`；
//   * 漏绑系统服务 → 未迁移的旧页面在 `resolveSystemServices()` 处抛「未装配服务」；
//   * 漏绑 `HOST_ICON_RENDERER` → 所有 iconify 图标退化成空 span（整排图标看不见）；
//   * 漏绑 `CONFIGURATION_CENTER_INPUT` → 配置中心构造期直接抛「没有绑定」，整站起不来。
//
// 另外两个（Element Plus、排查工具）不由宿主「绑」什么，而是**本包自己的前提条件**：
//   * 本包每个组件都写 `<el-*>`（`ElementPlus` 必须已 `app.use`），语言包取自运行期配置
//     `appConfig.locale`，不再由某个宿主硬编码 `zhCn`；
//   * 排查工具的开关判定（`utils/devtools.ts` 的 `devtoolsEnabled`）就在本包，安装动作跟着它走。
//
// 现在它们跟着 `@zjarlin/ui-kit/di` 走：宿主 `import '@zjarlin/ui-kit/di'`（或经
// `virtual:cordis-plugins` 自动发现）就有，宿主 `ui/src/` 里不再有这几段接线。
//
import type { Context } from '@deepseek-ai/cordis'
import { ConfigurationCenterCompiletimePlugin } from '@studio/common/infra/config-center/frontend/di.ts'
import {
    CompiletimePlugin,
    Single,
    type CompiletimePluginManifest
} from '@zjarlin/cordis-ext/frontend'
import ElementPlus from 'element-plus'
import en from 'element-plus/es/locale/lang/en'
import zhCn from 'element-plus/es/locale/lang/zh-cn'
import {
    HOST_REQUEST_CLIENT,
    HOST_REQUEST_CLIENT_NAME,
    type RequestClient
} from '../shared/http.ts'
import { HOST_STORAGE } from '../shared/storage.ts'
import { SYSTEM_SERVICES } from '../shared/system-services.ts'
import { CACHE_KEY, useCache } from './hooks/useCache.ts'
import { appConfig } from './host/config.ts'
import './system-services/services.ts'
import { devtoolsEditorLink, devtoolsEnabled } from './utils/devtools.ts'

// 这两条 `export … from` 同时是**求值入口**：`@Single` 在模块求值期登记，
// `export … from` 与 `import` 一样会先求值那个模块。写成 export 而不是 import，
// 是因为这两个类对外有用（独立预览、夹具要手动 `apply()` 一份），不留一条
// 「import 了却没人引用」的无用导入。
export { HostConfigurationInput } from './host-configuration.ts'
export { IconRendererCompiletimePlugin } from './host-icon-renderer.ts'

/** 供 `apply` 里读端口用的最小内核上下文：只取本文件真正用到的两件事。 */
type KernelContext = Context

/**
 * `vue-app` 是本包唯一需要宿主提供的服务；形状按最小可用面声明。
 *
 * 刻意不引 `@zjarlin/plugin-market` 的类型：市场是 ui-kit 的**上层**（它 peer 本包的
 * `page-components`），引一句 `import type` 也会让 `ui-kit → plugin-market → ui-kit` 成环。
 * 装进应用只需要「有 `use()` 的东西」，不需要知道提供者是谁。
 */
const VUE_APP = 'vue-app'

interface VueAppLike {
    use(plugin: unknown, ...options: unknown[]): void
}

/**
 * 请求客户端端口。
 *
 * 绑的是**策略层**（`config/axios`：演示数据路由、401 无感刷新、错误文案、菜单变更事件），
 * 不是某个 axios 实例。它内部只通过容器里的 `HOST_NETWORK_FETCH` 发请求，所以
 * 「浏览器 fetch / 替换过的物理跳」换的是那一跳，这一份绑定两种情况完全相同。
 */
@Single(CompiletimePlugin)
export class HostRequestCompiletimePlugin extends CompiletimePlugin {
    readonly manifest: CompiletimePluginManifest = {
        id: 'host/request',
        name: '请求客户端',
        description: '把应用传输层绑定为宿主请求端口。'
    }

    // 必须是 `provide`：配置中心（`before-app`）要解析 `SettingsPersistencePort`，
    // 而它的实现 `UserPreferences` 构造时 `@inject(HOST_REQUEST_CLIENT)`。
    // 绑定晚一个阶段，整条装配就在第一次 `getOptional()` 处抛「没有绑定」。
    override readonly phase = 'provide' as const

    override async apply(root: KernelContext): Promise<void> {
        // **动态 import 而不是顶层 import**：策略层（`config/axios`）静态读
        // `virtual:page-catalog`，那是宿主构建期才有的虚拟模块。写成顶层 import 会让
        // `@zjarlin/ui-kit/di` 在「没有 vite 插件的地方」（单测、独立预览、别的宿主）
        // 一加载就 `Cannot find package 'virtual:page-catalog'` —— 端口绑定这件小事不该
        // 成为整个包不可 import 的理由。
        //
        // `provide` 阶段的 `apply` 是 `await` 的（组合根逐个 `await plugin.apply()`），
        // 所以这次异步装载仍然确定早于 `before-app` 的配置中心 —— 同步绑定那条硬约束没有破。
        const { default: request } = await import('./config/axios/index.ts')
        // 唯一的请求门面注入点：容器绑定即可，`http/` 的门面自己从容器解析。
        root.di.bindInstance(HOST_REQUEST_CLIENT, request as unknown as RequestClient, {
            cordisName: HOST_REQUEST_CLIENT_NAME
        })
    }
}

/**
 * 本地缓存端口（页签、角色路由、字典）。
 *
 * `useCache()` 的键名前缀读 `appConfig.appId`，那个值是**调用时**才求值的闭包
 * （见 `hooks/useCache.ts` 的 `storageKey`），所以在这里绑定不会把构建期默认值固化成
 * 命名空间 —— 真正影响行为的只有「端口有没有绑」，而那正是不该由宿主记住的事。
 */
@Single(HOST_STORAGE)
export class HostStorageBean {
    static readonly cordisValue = (value: HostStorageBean) => ({ value })

    readonly CACHE_KEY = CACHE_KEY
    readonly useCache = useCache
}

@Single(CompiletimePlugin)
export class PageCacheCompiletimePlugin extends CompiletimePlugin {
    readonly manifest = {
        id: 'host/storage',
        name: '页面缓存',
        description: '提供页签、角色路由与字典的本地缓存端口。'
    } satisfies CompiletimePluginManifest

    override readonly phase = 'provide' as const

    override apply(root: KernelContext): void {
        root.di.get(HOST_STORAGE)
    }
}

/** 传输端口在 provide 阶段绑定；旧页面共用的 API 于挂载前创建。 */
@Single(CompiletimePlugin)
export class SystemServicesCompiletimePlugin extends CompiletimePlugin {
    readonly manifest = {
        name: '系统服务',
        description: '为尚未迁移的页面注入旧系统服务。',
        category: 'system'
    } satisfies CompiletimePluginManifest

    override apply(root: KernelContext): void {
        root.di.get(SYSTEM_SERVICES)
    }
}

/** `appConfig.locale` → element-plus 语言包。缺省回落 `zh-CN`（与 `DEFAULT_APP_CONFIG` 一致）。 */
const ELEMENT_PLUS_LOCALES: Record<string, unknown> = {
    'zh-CN': zhCn,
    'en-US': en
}

/**
 * Element Plus。
 *
 * 本包每个组件都写 `<el-*>` —— 也就是说「Element Plus 已 `app.use`」是本包的**前提**，
 * 不是某个宿主的偏好。所以由本包自己装（`@zjarlin/ui-kit/di` 一被 import 就生效）。
 *
 * 语言包不再是硬编码的 `zhCn`：它属于运行期配置（`appConfig.locale`，来自
 * `infra_config` 的 `category='ui'` 白名单），和后端下发标题、主题色是同一类东西。
 * 语言模块是静态 import（element-plus 的 locale 没有运行期解析入口），打包进两套：
 * 需要第三种语言时在这里加一行，不要指望 `import(<变量>)`。
 *
 * 不带 `dependsOn`：`after-app` 里的读配置发生在配置中心（`before-app`）之后，阶段就够。
 * 装进应用那一步用 Cordis 原生 `inject: ['vue-app']` —— `createVuePlugin` 在
 * `@zjarlin/cordis-ext/frontend/vue-app`，这样本包不需要 import 上层市场。
 */
@Single(CompiletimePlugin)
export class ElementPlusCompiletimePlugin extends CompiletimePlugin {
    readonly manifest: CompiletimePluginManifest = {
        name: 'Element Plus',
        description: '应用基础组件与主题能力。',
        version: '2.x'
    }

    override readonly phase = 'after-app' as const

    override apply(root: KernelContext): void {
        const locale = ELEMENT_PLUS_LOCALES[appConfig.locale] ?? ELEMENT_PLUS_LOCALES['zh-CN']
        root.plugin({
            name: `${this.id}/vue-install`,
            inject: [VUE_APP],
            apply(ctx: Context): void {
                (ctx.get(VUE_APP) as VueAppLike).use(ElementPlus, { locale })
            }
        })
    }
}

/**
 * 排查工具（页内 Vue DevTools + 元素拾取）。
 *
 * 开关判定 `devtoolsEnabled()` 就在本包 `utils/devtools.ts`：它读运行期配置的 `devtools` 段
 * （`infra_config` 里 `category='ui'`、`config_key='devtools'`）+ 超级管理员角色。
 * 判定和安装必须待在同一个包里，否则宿主又得把「读哪个配置、认哪个角色」抄一遍。
 *
 * **必须是 `before-app`**：Vue 的 renderer 在 `createApp()` 时就 `setDevtoolsHook()`，
 * 钩子缺席 3 秒后事件即被丢弃 —— 迟到的钩子再也拿不到 `app:init` 与组件树。
 * 本插件 `dependsOn` 配置中心，保证读到的 `appConfig` 是后端下发过的那一份，而不是默认值。
 *
 * `installDevTools()` 用动态 import：未授权时连那个 chunk 都不下载（与宿主旧写法一致）。
 */
@Single(CompiletimePlugin)
export class DevToolsCompiletimePlugin extends CompiletimePlugin {
    readonly manifest: CompiletimePluginManifest = {
        name: '排查工具',
        description: '按权限安装页内 DevTools 与元素拾取。',
        category: 'developer'
    }

    override readonly phase = 'before-app' as const
    override readonly dependsOn = [ConfigurationCenterCompiletimePlugin]

    override async apply(): Promise<void> {
        if (!devtoolsEnabled()) return
        const { installDevTools } = await import('@studio/common/infra-ui/devtools/frontend/runtime.ts')
        await installDevTools({ editorLink: devtoolsEditorLink() })
    }
}
