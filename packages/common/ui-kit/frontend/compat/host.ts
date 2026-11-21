import { reactive } from 'vue'
import {
  configureHostAuth,
  configureHostComponents,
  configureHostConfig,
  configureHostDict,
  configureHostI18n,
  configureHostPermission,
  configureHostStorage,
  configureHostUser,
  configureIconRenderer,
  type DictDataType,
  type HostComponentMap,
  type HostUserProfile
} from '@ui-kit/host'
import type { AppConfigLike, AppSettings } from '@ui-kit/host/types'
import { configureHttpClient, type RequestClient } from '@ui-kit/http'
import { Icon } from '@ui-kit/components/Icon'
import { DictTag } from '@ui-kit/components/DictTag'
import request from '@ui-kit/config/axios'
import { CACHE_KEY, useCache } from '@ui-kit/hooks/useCache'
import { configureLogoFileMessages } from '@ui-kit/utils/logoFile'
import { messages } from './messages'
import { t as shellTranslate } from '@ui-kit/locales'
import { accountState } from '@ui-kit/features/account/account'

/**
 * 宿主端口注入。
 *
 * 页面包（studio/packages/*）只使用 `@ui-kit/host`、`@ui-kit/http`、`@ui-kit/components`
 * 这三组公共入口；应用壳专属能力（配置、会话、字典、缓存、请求、账号）在这里注入一次。
 * 必须在 `app.mount()` 之前执行：ui-kit 的 config/auth/storage 端口是模块级 live binding，
 * 注入后包内每次 import 读到的才是宿主那份响应式对象。
 *
 * 这些能力**由宿主传进来**（`installHostPorts(bindings)`），包内不得 import 宿主源码：
 * 一则包内解析不到宿主的 `src/config` 之类应用壳路径，二则拿包内 fallback 端口注入给它自己
 * （自注入）是最坏的结果 —— 永远显示默认品牌且不报错。
 */
export interface HostPortBindings {
  config: {
    appConfig: AppConfigLike
    settings: AppSettings
    settingsSaveState: { value: 'saved' | 'saving' | 'error' }
    resetSettings: () => void
    reloadSettings: () => Promise<void>
    resolveAssetUrl: (value: string) => string
  }
  auth: {
    getAccessToken: () => string | undefined
    getRefreshToken: () => string | undefined
    getTenantId: () => string | number | undefined
    getVisitTenantId: () => string | number | undefined
    setVisitTenantId: (id: string | number) => void
    hasSession: () => boolean
    sessionRevision: { value: number }
  }
  dict: {
    getDictMap: () => Record<string, DictDataType[]>
    getDictOptions: (dictType: string) => DictDataType[]
    loadDictOptions: () => Promise<void>
  }
  permission: { checkPermi: (values: string[]) => boolean; checkRole: (values: string[]) => boolean }
  /**
   * iconify 渲染实现。`@purge-icons/generated` 由**宿主**的 vite-plugin-purge-icons 生成，
   * 不能出现在包内静态 import：没装该插件的宿主连类型都解析不到（TS2307）。
   *
   * 返回类型必须与 `IconRendererPort.renderSVG` 一致：**是 SVGElement，不是 string**。
   * 写成 string 会让宿主的 `Iconify.renderSVG(icon)` 类型不匹配，而组件侧真正需要的是
   * 一个可 append 的节点；画不出时返回 `null`/`undefined`，由 Icon 保留空 span 兜底。
   */
  iconify: { renderSVG: (icon: string) => SVGElement | null | undefined }
  /**
   * 功能包提供的组件端口（目前是登录页的 `LoginSettings` / `LoginPreview`）。
   *
   * `SettingsDrawer` 属于共享壳，它需要「登录页」页签，但不能 import `@zjarlin/login-ui`
   * —— 那会让 ui-kit 依赖功能包成环。所以实现由宿主传进来；没装的宿主拿到占位组件。
   */
  components?: Partial<HostComponentMap>
}

let installed = false

const fallbackUser = reactive<HostUserProfile>({
  id: 0,
  avatar: '',
  nickname: ''
})

const useUserStore = () => ({
  get user(): HostUserProfile {
    // 身份只取自账号状态：会话里没有昵称/部门，profile 是唯一完整的来源。
    const profile = accountState.profile
    return {
      ...fallbackUser,
      id: profile?.id ?? 0,
      username: profile?.username ?? '',
      nickname: profile?.nickname ?? '',
      avatar: profile?.avatar ?? '',
      deptId: profile?.dept?.id ?? 0
    }
  },
  // 个人中心由宿主 `PersonalCenter.vue` 以 props + 回调驱动，这两个写方法只为
  // 包内旧组件保留同形契约；宿主账号状态仍由 `features/account` 统一更新。
  setUserNicknameAction: (nickname: string) => {
    fallbackUser.nickname = nickname
  },
  setUserAvatarAction: (avatar: string) => {
    fallbackUser.avatar = avatar
  }
})

export const installHostPorts = (bindings: HostPortBindings): void => {
  if (installed) {
    return
  }
  installed = true

  configureHostConfig({
    appConfig: bindings.config.appConfig,
    settings: bindings.config.settings,
    settingsSaveState: bindings.config.settingsSaveState,
    resetSettings: bindings.config.resetSettings,
    reloadSettings: bindings.config.reloadSettings,
    resolveAssetUrl: bindings.config.resolveAssetUrl
  })
  configureHostAuth({
    getAccessToken: bindings.auth.getAccessToken,
    getRefreshToken: bindings.auth.getRefreshToken,
    getTenantId: bindings.auth.getTenantId,
    // 被访问租户：租户是唯一的数据隔离维度，`TenantSelect` 通过 setVisitTenantId 写入。
    // 端口必须接上 —— 缺席时 @ui-kit/http 会认为宿主不支持 visit-tenant-id。
    getVisitTenantId: bindings.auth.getVisitTenantId,
    setVisitTenantId: bindings.auth.setVisitTenantId,
    hasSession: bindings.auth.hasSession,
    sessionRevision: bindings.auth.sessionRevision
  })
  configureHostDict({
    getDictOptions: bindings.dict.getDictOptions,
    getDictMap: bindings.dict.getDictMap,
    loadDictOptions: bindings.dict.loadDictOptions,
    // 演示枚举由 `features/system-demo` 种植，API 模式由布局拉取后覆盖，宿主没有独立重置入口。
    resetDict: async () => {}
  })
  // 两个应用壳的扁平词条表：宿主壳词条优先，包内旧键走 compat/messages。
  configureHostI18n((key: string) => messages[key] ?? shellTranslate(key))
  configureHostPermission(bindings.permission)
  configureHostUser({ useUserStore })
  configureHostStorage({ useCache, CACHE_KEY })
  // Icon / DictTag 的唯一实现在 ui-kit，宿主只做全局注册与端口注册。
  configureHostComponents({ Icon, DictTag, ...bindings.components })
  // ui-kit 的 Icon 把 iconify 图标交给宿主端口渲染。少了这一句，所有 `<Icon icon="ep:...">`
  // 都只会留下空的 data-icon span：按钮还在、能点，但完全看不见。
  configureIconRenderer({ renderSVG: bindings.iconify.renderSVG })
  // 宿主 axios 门面的方法集与 ui-kit `RequestClient` 同形（download 返回 Blob）。
  configureHttpClient(request as unknown as RequestClient)
  // 图标/头像选择的校验实现在 ui-kit，错误以 i18n key 返回；本宿主词条表用 `settings.*` 前缀。
  configureLogoFileMessages('settings')
}
