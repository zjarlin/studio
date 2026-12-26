import { appConfig } from '@zjarlin/config-center/active'
import { createPermissionChecks, type PermissionChecks } from '@zjarlin/ui-foundation/value/permission'
import { getSessionState } from './session.ts'

/**
 * 用**本包的会话**直接构造一对权限判定（`checkPermi` / `checkRole`）。
 *
 * 这是「权限判定的领域知识属于谁」的答案落点：
 *   * 判定规则（通配符 `*:*:*`、`super_admin`、演示模式短路）在
 *     `@zjarlin/ui-foundation/value/permission` —— 它是**纯值谓词**，被本包与
 *     `system-permission` 同时使用，放在任一方都会让二者成环；
 *   * 判定所读的**事实**（当前会话的 `permissions` / `roles`、当前是否演示模式）
 *     属于 `system-auth`，所以这一层装配留在这里。
 *
 * 谁用它：
 *   * `@zjarlin/system-permission` 的 Cordis 插件把它绑成 `HOST_PERMISSION`；
 *   * `ui/scripts/*` 的验收夹具（没有 Cordis 运行时的宿主）。
 *
 * 页面代码不要直接 import 这里 —— 页面一律 `import { checkPermi } from '@zjarlin/ui-ports/host'`
 * （走容器里的 `HOST_PERMISSION`），这样宿主的权限实现可以被整体替换（图元沙箱就是
 * 这么换的：它的会话里没有真实令牌，走的是内联的放行策略）。
 */
export const createHostPermissionChecks = (): PermissionChecks =>
  createPermissionChecks(getSessionState, () => appConfig.dataMode === 'demo')

export const { checkPermi, checkRole } = createHostPermissionChecks()
