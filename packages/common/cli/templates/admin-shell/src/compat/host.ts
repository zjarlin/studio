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
  type HostUserProfile
} from '@ui-kit/host'
import { configureHttpClient, type RequestClient } from '@ui-kit/http'
import Iconify from '@purge-icons/generated'
import { Icon } from '@ui-kit/components/Icon'
import { DictTag } from '@ui-kit/components/DictTag'
import request from '@/config/axios'
import { appConfig, resetSettings, resolveAssetUrl, settings, settingsSaveState } from '@/config'
import {
  getAccessToken,
  getRefreshToken,
  getSessionState,
  getTenantId,
  hasSession,
  sessionRevision
} from '@/utils/auth'
import { getDictMap, getDictOptions, loadDictOptions } from '@/utils/dict'
import { checkPermi, checkRole } from '@/utils/permission'
import { CACHE_KEY, useCache } from '@/hooks/web/useCache'
import { messages } from './messages'
import { t as shellTranslate } from '@/locales'
import { accountState } from '@/features/account/account'
// 登录页是独立功能包：页面/设置面板/预览弹窗/词条都在 `@zjarlin/feature-login`。
// 共享壳（ui-kit 的 SettingsDrawer）不能 import 功能包，所以由宿主在这里注入成组件端口。
import LoginSettings from '@zjarlin/feature-login/settings'
import LoginPreview from '@zjarlin/feature-login/preview'
import { messages as loginMessages } from '@zjarlin/feature-login/messages'

/**
 * 宿主端口注入。
 *
 * 页面包（studio/packages/*）只使用 `@ui-kit/host`、`@ui-kit/http`、`@ui-kit/components`
 * 这三组公共入口；应用壳专属能力（配置、会话、字典、缓存、请求、账号）在这里注入一次。
 * 必须在 `app.mount()` 之前执行：ui-kit 的 config/auth/storage 端口是模块级 live binding，
 * 注入后包内每次 import 读到的才是宿主那份响应式对象。
 */
let installed = false

const fallbackUser = reactive<HostUserProfile>({
  id: 0,
  avatar: '',
  nickname: ''
})

const useUserStore = () => ({
  get user(): HostUserProfile {
    const profile = accountState.profile
    const session = getSessionState()
    return {
      ...fallbackUser,
      id: profile?.id ?? session.userId ?? 0,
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

export const installHostPorts = (): void => {
  if (installed) {
    return
  }
  installed = true

  configureHostConfig({ appConfig, settings, settingsSaveState, resetSettings, resolveAssetUrl })
  configureHostAuth({
    getAccessToken,
    getRefreshToken,
    getTenantId,
    hasSession,
    sessionRevision
  })
  configureHostDict({
    getDictOptions,
    getDictMap,
    loadDictOptions,
    // 演示枚举由 `features/system-demo` 种植，API 模式由布局拉取后覆盖，宿主没有独立重置入口。
    resetDict: async () => {}
  })
  // 三个扁平词条表：宿主壳词条优先，其次是功能包词条（登录页 `login.*`），最后是 compat/messages。
  // 词条与用到它们的组件必须同包 —— 登录页搬进 `@zjarlin/feature-login` 后，`login.*`
  // 也跟着搬过去，壳不再持有副本。
  configureHostI18n((key: string) => messages[key] ?? loginMessages[key] ?? shellTranslate(key))
  configureHostPermission({ checkPermi, checkRole })
  configureHostUser({ useUserStore })
  configureHostStorage({ useCache, CACHE_KEY })
  // Icon / DictTag 的唯一实现在 ui-kit，宿主只做全局注册与端口注册。
  // 登录页的设置面板与预览弹窗由功能包实现，这里注册成端口给共享壳取用。
  configureHostComponents({ Icon, DictTag, LoginSettings, LoginPreview })
  // iconify 集合的渲染来自本宿主的 purge-icons 构建插件；ui-kit 的 Icon 只认端口。
  configureIconRenderer({ renderSVG: (icon, options) => Iconify.renderSVG(icon, options) })
  // 宿主 axios 门面的方法集与 ui-kit `RequestClient` 同形（download 返回 Blob）。
  configureHttpClient(request as unknown as RequestClient)
}
