import { appConfig, type DevToolsConfiguration } from '@/config'
import { getSessionState } from './auth'
import type { DevToolsEditorLink } from '@zjarlin/devtools/runtime'
import { checkRole } from './permission'

// `src/config.ts` 里的 devtools 段只做透传（editorLink 的形状由本文件校验），
// 所以这里读出来要断言成本文件的窄类型 —— 归一化时已保证不是对象就回落默认值。
const devtoolsConfig = (): DevToolsConfiguration => (appConfig.devtools ?? {}) as DevToolsConfiguration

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
  if (config?.enabled === false) return false
  if (appConfig.dataMode === 'demo') return true
  if (!getSessionState().accessToken) return false
  return checkRole(config?.roles?.length ? config.roles : ['super_admin'])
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
