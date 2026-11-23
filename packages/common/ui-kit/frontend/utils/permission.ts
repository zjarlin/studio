import { appConfig } from '@ui-kit/host/config'
import { getSessionState } from '@zjarlin/system-auth/session'
import { createPermissionChecks } from '../../shared/permission.ts'

/**
 * 直接用宿主会话构造权限判定的便捷入口（`ui/scripts/*` 的验收夹具用）。
 *
 * 契约走本包的 `../../shared/permission.ts`，不是
 * `@zjarlin/system-permission/shared`：后者现在是**转导**本包契约的壳，从那里取会
 * 让本文件重新长出 `ui-kit → system-permission` 的上行边（违反「common 不得反向依赖
 * system」），并再次参与 9 包环。
 *
 * 页面代码不要用这个：页面一律 `import { checkPermi } from '@ui-kit/host'`
 * （走容器里的 `HOST_PERMISSION`），这样宿主的权限实现可以被整体替换。
 * 这里读的是宿主的模块级会话 + 配置，属于「没有 Cordis 运行时的宿主」的装配形状。
 */
export const { checkPermi, checkRole } = createPermissionChecks(getSessionState, () => appConfig.dataMode === 'demo')
