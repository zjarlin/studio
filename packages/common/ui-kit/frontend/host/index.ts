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
export { getLocale, useI18n, t, createTranslator, type HostI18nPort } from './i18n'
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
} from '../../../../system/system-permission/frontend/host/permission.ts'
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
