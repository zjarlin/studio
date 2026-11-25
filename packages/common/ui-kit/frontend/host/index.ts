export {
  appConfig,
  settings,
  settingsSaveState,
  resetSettings,
  reloadSettings,
  resolveAssetUrl,
  DEFAULT_APP_CONFIG,
  DEFAULT_SETTINGS,
  type HostConfigPort
} from './config'
export type { AppConfigLike, AppSettings } from '../../../config-center/shared/settings.ts'
export {
  getAccessToken,
  getRefreshToken,
  getTenantId,
  getVisitTenantId,
  setVisitTenantId,
  hasSession,
  isHostAuthConfigured,
  sessionRevision,
  type HostAuthPort
} from '../../../../system/system-auth/frontend/host/auth.ts'
export {
  getDictLabel,
  getDictMap,
  getDictTypes,
  getDictObj,
  getDictOptions,
  getBoolDictOptions,
  getIntDictOptions,
  getStrDictOptions,
  loadDictOptions,
  resetDict,
  useDictStore,
  DICT_TYPE,
  type DictDataType,
  type NumberDictDataType,
  type StringDictDataType,
  type HostDictPort,
  type HostDictStoreLike
} from './dict'
// i18n 已独立成包（`@zjarlin/i18n`）：端口契约、词条表与 vue-i18n 适配都在那里，
// 这里**不转发**（与 `@ui-kit/utils/tree` 退役时同一条政策）：转发会让同一个符号有两条
// import 路径，两处各自演进后就会出现「页面的 t 与宿主绑定的 t 是两份表」。
// 页面与功能包统一改 `@zjarlin/i18n/host`。
export {
  checkPermi,
  checkRole,
  allows,
  usePermission,
  useRole,
  type HostPermissionPort,
  type PermissionGate,
  type PermissionHooks,
  type PermissionValues
} from './permission'
export {
  message,
  useMessage,
  type HostMessagePort,
  type ConfirmOptions
} from './message'
export {
  useUserStore,
  type HostUserPort,
  type HostUserStoreLike,
  type HostUserProfile
} from './user'
export { mobile, type HostViewportPort } from './viewport'
export {
  useCache,
  CACHE_KEY,
  type HostStoragePort,
  type HostWsCache
} from './storage'
export { iconRenderer, type IconRendererPort } from './icon-renderer'
