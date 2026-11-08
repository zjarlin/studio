import { appConfig } from '@/config'
import { getSessionState } from './auth'
import { checkRole } from './permission'

/**
 * 是否为本页启用 Vue DevTools。
 *
 * 生产构建里的 DevTools 能看到全部组件状态，默认只对超级管理员开放；
 * 需要放开时在 app.config.json 里写 `devtools.enabled` / `devtools.roles`。
 * 演示数据模式没有真实会话，按平台惯例放行，方便本地排查。
 */
export const devtoolsEnabled = (): boolean => {
  const config = (appConfig as { devtools?: { enabled?: boolean; roles?: string[] } }).devtools
  if (config?.enabled === false) return false
  if (appConfig.dataMode === 'demo') return true
  if (!getSessionState().accessToken) return false
  return checkRole(config?.roles?.length ? config.roles : ['super_admin'])
}

/** 入口按钮是否可见；与运行期开关同源，避免出现「按钮在但钩子没装」。 */
export const devtoolsVisible = (): boolean => devtoolsEnabled()
