// ui-ports 只保留基础控件共同消费的几类宿主能力。
// 会话归 `@zjarlin/system-auth`，权限归 `@zjarlin/system-permission`，
// 菜单与路由归 `@zjarlin/navigation`，页面不再从这里取得领域服务。
export {
  getAccessToken,
  getRefreshToken,
  getSessionState,
  getTenantId,
  getVisitTenantId,
  hasSession,
  isHostAuthConfigured,
  safeRedirect,
  sessionFailureOf,
  sessionRevision,
  setVisitTenantId,
  type HostAuthPort,
  type HostSessionState
} from './auth.ts'
export { getAccountState, loadProfile, logout, type HostAccountPort } from './account.ts'
export { getDictOptions, type DictDataType, type HostDictPort } from './dict.ts'
export { HeaderContribution } from './header.ts'
export { iconRenderer, type IconRendererPort } from './icon-renderer'
export {
  message,
  useMessage,
  type ConfirmOptions,
  type HostMessagePort
} from './message'
export {
  allows,
  checkPermi,
  checkRole,
  usePermission,
  useRole,
  type HostPermissionPort,
  type PermissionGate,
  type PermissionHooks,
  type PermissionValues
} from './permission'
export {
  CACHE_KEY,
  useCache,
  type HostStoragePort,
  type HostWsCache
} from './storage'
export {
  createViewportMobile,
  mobile,
  useIsMobile,
  type HostViewportPort,
  type ViewportMobile
} from './viewport'
