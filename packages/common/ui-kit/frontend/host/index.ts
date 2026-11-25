export {
    getAccessToken,
    getRefreshToken,
    getTenantId,
    getVisitTenantId, hasSession,
    isHostAuthConfigured,
    sessionRevision, setVisitTenantId, type HostAuthPort
} from '../../../../system/system-auth/frontend/host/auth.ts'
export type { AppConfigLike, AppSettings } from '../../../infra/config-center/shared/settings.ts'
export {
    appConfig, DEFAULT_APP_CONFIG,
    DEFAULT_SETTINGS, reloadSettings, resetSettings, resolveAssetUrl, settings,
    settingsSaveState, type HostConfigPort
} from './config'
export {
    DICT_TYPE, getBoolDictOptions, getDictLabel,
    getDictMap, getDictObj,
    getDictOptions, getDictTypes, getIntDictOptions,
    getStrDictOptions,
    loadDictOptions,
    resetDict,
    useDictStore, type DictDataType, type HostDictPort,
    type HostDictStoreLike, type NumberDictDataType,
    type StringDictDataType
} from './dict'
// i18n 已独立成包（`@zjarlin/i18n`）：端口契约、词条表与 vue-i18n 适配都在那里，
// 这里**不转发**（与 `@ui-kit/utils/tree` 退役时同一条政策）：转发会让同一个符号有两条
// import 路径，两处各自演进后就会出现「页面的 t 与宿主绑定的 t 是两份表」。
// 页面与功能包统一改 `@zjarlin/i18n/host`。
export { iconRenderer, type IconRendererPort } from './icon-renderer'
export {
    message,
    useMessage, type ConfirmOptions, type HostMessagePort
} from './message'
export {
    allows, checkPermi,
    checkRole, usePermission,
    useRole,
    type HostPermissionPort,
    type PermissionGate,
    type PermissionHooks,
    type PermissionValues
} from './permission'
export {
    CACHE_KEY, useCache, type HostStoragePort,
    type HostWsCache
} from './storage'
export {
    useUserStore,
    type HostUserPort, type HostUserProfile, type HostUserStoreLike
} from './user'
export { mobile, type HostViewportPort } from './viewport'

