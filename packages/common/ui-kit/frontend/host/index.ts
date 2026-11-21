export {
  appConfig,
  settings,
  settingsSaveState,
  resetSettings,
  reloadSettings,
  resolveAssetUrl,
  configureHostConfig,
  DEFAULT_APP_CONFIG,
  DEFAULT_SETTINGS,
  type HostConfigPort
} from './config'
export type { AppConfigLike, AppSettings } from '../../../config-center/shared/settings.ts'
export {
  configureHostAuth,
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
  configureHostDict,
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
  type HostDictStoreLike
} from './dict'
export { configureHostI18n, configureHostLocale, getLocale, useI18n, t, createTranslator } from './i18n'
export {
  configureHostPermission,
  checkPermi,
  checkRole,
  allows,
  usePermission,
  useRole,
  type PermissionGate,
  type PermissionHooks,
  type PermissionValues
} from '../../../../system/system-permission/frontend/host/permission.ts'
export {
  configureHostMessage,
  message,
  useMessage,
  type HostMessagePort,
  type ConfirmOptions
} from './message'
export {
  configureHostUser,
  useUserStore,
  type HostUserPort,
  type HostUserStoreLike,
  type HostUserProfile
} from './user'
export {
  configureHostComponents,
  hostComponent,
  type HostComponentMap,
  type HostComponentName
} from './components'
export {
  configureHostViewport,
  mobile,
  type HostViewportPort
} from './viewport'
export {
  configureHostCaptcha,
  captcha,
  type HostCaptchaPort,
  type CaptchaCodeRequest,
  type CaptchaCodeResponse,
  type CaptchaCheckRequest,
  type CaptchaCheckResponse
} from './captcha'
export {
  configureHostStorage,
  useCache,
  CACHE_KEY,
  type HostStoragePort,
  type HostWsCache
} from './storage'
export {
  configureIconRenderer,
  iconRenderer,
  type IconRendererPort
} from './icon-renderer'
