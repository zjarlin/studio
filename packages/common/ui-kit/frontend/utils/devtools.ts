import type { DevToolsEditorLink } from '@studio/common/infra-ui/devtools/frontend/runtime'
import { appConfig } from '@ui-kit/host/config'
import { getSessionState } from '@zjarlin/system-auth/session'
import { checkRole } from './permission'

interface DevToolsConfiguration {
    enabled?: boolean
    roles?: string[]
    /**
     * 拾取卡片上「在 VS Code 打开」的工程路径。
     *
     * 语义：**永远是当前这台电脑的 VS Code 打开**，只是工程根可以指向两份副本之一。
     * 线上产物跑在服务器上，浏览器拿不到文件系统，只能把工程根交给编辑器协议，
     * 由它拼上仓库内相对路径。
     *
     * 用 `zjarlin.zj-opener` 扩展（`element-picker/opener/`）的 URI handler：
     * 一次点击同时把工程设为工作区根并定位到行列——`vscode://file/...` 做不到设工程根，
     * 而浏览器一次手势只允许拉起一次外部协议，分两步必被拦。
     * - 本地项目路径：`{ base: "vscode://zjarlin.zj-opener/open", root: "/Users/me/proj" }`
     * - 远程开发项目路径：`{ base: "vscode://zjarlin.zj-opener/open", root: "/opt/.../proj", remote: "okm182" }`
     *
     * `root` 是**编辑器那一侧**的工程根，与 CI 构建目录无关。同一份仓库在这两种打开
     * 方式下 root 完全不同、无法互推，所以两条都要写（卡片上仍是单入口 + 路径选择器）。
     */
    editorLink?: DevToolsEditorLink | DevToolsEditorLink[]
}

// 宿主配置实现里的 devtools 段只做透传（editorLink 的形状由本文件校验），
// 所以这里读出来要断言成本文件的窄类型 —— 归一化时已保证不是对象就回落默认值。
const devtoolsConfig = (): DevToolsConfiguration =>
    (appConfig.devtools ?? {}) as DevToolsConfiguration

/**
 * 是否为本页启用 Vue DevTools。
 *
 * 生产构建里的 DevTools 能看到全部组件状态，默认只对超级管理员开放；
 * 需要放开时改后端运行期配置的 `devtools` 段（`infra_config` 里 `category='ui'`、
 * `config_key='devtools'`），不必重新发版 —— 这份配置正因此才不在构建期固化。
 * 演示数据模式没有真实会话，按平台惯例放行，方便本地排查。
 */
export const devtoolsEnabled = (): boolean => {
    const config = devtoolsConfig()
    if (config.enabled === false) return false
    if (appConfig.dataMode === 'demo') return true
    if (!getSessionState().accessToken) return false
    return checkRole(config.roles?.length ? config.roles : ['super_admin'])
}

/**
 * 拾取卡片「在 VS Code 打开」的工程路径；未配置（或配置不完整）时返回 undefined。
 *
 * 保持顺序：第一项是点组件链时的默认路径，所以把日常用的那个写在最前面。
 * 缺 base/root 的条目直接丢掉，宁可不给按钮也不给一个点了报错的入口。
 */
export const devtoolsEditorLink = (): DevToolsEditorLink | DevToolsEditorLink[] | undefined => {
    const configured = devtoolsConfig().editorLink
    if (!configured) return undefined
    const list = (Array.isArray(configured) ? configured : [configured]).filter(
        (link): link is DevToolsEditorLink => Boolean(link?.base && link?.root)
    )
    if (!list.length) return undefined
    return Array.isArray(configured) ? list : list[0]
}

/** 入口按钮是否可见；与运行期开关同源，避免出现「按钮在但钩子没装」。 */
export const devtoolsVisible = (): boolean => devtoolsEnabled()
