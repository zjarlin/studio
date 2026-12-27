import { watch } from 'vue'
import request from '@zjarlin/http/client'
import {
  hasSession,
  invalidateSession,
  saveApiSession,
  sessionRevision,
  updateSessionPermissions,
  updateSessionTenant
} from '../session.ts'
import { sessionFailureOf } from '../../shared/session.mjs'
import { t } from '@zjarlin/i18n/messages'
// 租户头名取自平台线协议（`@zjarlin/platform-http-contract/shared`），不写字面量：
// 入站侧按同一个符号读，两侧各写一份时改一处会静默落到默认租户。
import { TENANT_HEADER } from '@zjarlin/platform-http-contract/shared'
import { createConsoleLogger } from '@zjarlin/platform-logger/console'
import {
  accountState,
  loadProfileData,
  updatePassword,
  updateProfile,
  type AccountProfile,
  type PermissionInfo,
  type ProfileChanges
} from './profile.ts'

export { accountState, updatePassword, updateProfile }
export type { AccountProfile, PermissionInfo, ProfileChanges }

/**
 * 账号域的日志出口。本地存储不可写这类失败用 `warn` 留在控制台，但不冒充崩溃。
 */
const logger = createConsoleLogger({ level: 'warn', prefix: 'account' })

let pendingHostProfile: Promise<AccountProfile | null> | undefined
// 同一会话里身份只加载一次：登录成功后 login() 已经取过资料与权限，
// 布局挂载时的 refreshNavigation() 不该再把 profile + 权限 + 元数据同步 + 权限重取重跑一遍
// （线上实测这一轮重复约 0.8s，全部压在「菜单还没出来」的冷启动窗口里）。
// 菜单变更、手动重试这类确实需要新数据的入口用 `loadProfile({ force: true })`。
let loadedHostRevision = -1

/**
 * 「这次失败是会话本身的问题，不该当成业务错误」。
 *
 * 判据在 `sessionFailureOf`（`system-auth` 的共享层）里只有一处，理由也写在那里：
 * 只认 401，以及**传输层已判定为租户分叉的 403**（`tenantDrift`）。
 * 普通业务 403（`不可导出`、没有某按钮权限）不算 —— 那类错误重登一次照样发生，
 * 把用户踢回登录页只会让他以为账号坏了。
 */
const sessionExpired = sessionFailureOf

// 会话切换立即清空身份信息；慢请求不得把已退出用户重新写回页头。
watch(
  sessionRevision,
  () => {
    accountState.profile = null
    accountState.permissionInfo = null
    accountState.loading = false
    pendingHostProfile = undefined
    loadedHostRevision = -1
  },
  { flush: 'sync' }
)

export const loadProfile = (options: { force?: boolean } = {}): Promise<AccountProfile | null> => {
  if (!hasSession()) {
    return Promise.resolve(null)
  }
  if (pendingHostProfile) {
    return pendingHostProfile
  }
  // 以「本次会话已加载过身份」为判据，不看 profile 是否为空：
  // 资料缺失时页面已按占位渲染，再反复重取只会把同一份空结果拉两遍。
  if (!options.force && loadedHostRevision === sessionRevision.value) {
    return Promise.resolve(accountState.profile)
  }
  const revision = sessionRevision.value
  accountState.loading = true
  const pending = (async () => {
    // 资料读取由档案模块完成；本层负责把权限快照写回会话状态。
    const profile = await loadProfileData({ force: options.force, loading: false })
    if (revision !== sessionRevision.value || !hasSession()) {
      return null
    }
    const permissionInfo = accountState.permissionInfo
    if (!permissionInfo) {
      throw new Error('个人资料权限快照缺失')
    }
    const permissions = Array.isArray(permissionInfo.permissions) ? permissionInfo.permissions : []
    const roles = Array.isArray(permissionInfo.roles) ? permissionInfo.roles : []
    updateSessionPermissions(permissions, roles)
    // 登录响应不含租户号：用身份接口补齐，租户切换器首帧才能显示登录租户而不是占位符。
    updateSessionTenant(permissionInfo.user?.tenantId ?? '')
    // 资料缺失（data=null）时仍然继续：权限与菜单照常生效，页头退回「个人中心」占位。
    accountState.permissionInfo = {
      ...permissionInfo,
      permissions,
      roles,
      menus: permissionInfo.menus ?? []
    }
    loadedHostRevision = revision
    return profile
  })()
    .catch((error: unknown) => {
      if (revision === sessionRevision.value && sessionExpired(error)) {
        invalidateSession()
      }
      throw error
    })
    .finally(() => {
      if (revision === sessionRevision.value) {
        accountState.loading = false
        pendingHostProfile = undefined
      }
    })
  pendingHostProfile = pending
  return pending
}

export const login = async (credentials: {
  username: string
  password: string
  tenantId?: string
  captchaVerification?: string
}): Promise<void> => {
  const revision = sessionRevision.value
  const token = await request.post<{
    accessToken: string
    refreshToken?: string
    userId?: number
    tenantId?: number | string
  }>({
    url: '/system/auth/login',
    data: {
      username: credentials.username,
      password: credentials.password,
      captchaVerification: credentials.captchaVerification
    },
    headers: credentials.tenantId ? { [TENANT_HEADER]: String(credentials.tenantId) } : undefined
  })
  if (typeof token?.accessToken !== 'string' || !token.accessToken.trim()) {
    throw new Error(t('account.missingToken'))
  }
  if (revision !== sessionRevision.value) {
    throw new Error(t('account.sessionChanged'))
  }
  saveApiSession({
    accessToken: token.accessToken,
    refreshToken: token.refreshToken,
    userId: token.userId,
    tenantId: token.tenantId ?? credentials.tenantId
  })
  const loginRevision = sessionRevision.value
  try {
    await loadProfile()
    if (
      loginRevision !== sessionRevision.value ||
      !hasSession()
    ) {
      throw new Error(t('account.sessionChanged'))
    }
  } catch (error) {
    if (loginRevision === sessionRevision.value && sessionExpired(error)) {
      invalidateSession()
      throw error
    }
    if (
      loginRevision !== sessionRevision.value ||
      !hasSession()
    ) {
      throw error
    }
    // 登录令牌已经签发成功。资料或菜单的网络/服务端错误由布局继续装配重试，
    // 不应把一次成功登录当成认证失败，也不应让登录页停留在原地址。
  }
}

export const logout = async (): Promise<void> => {
  const revision = sessionRevision.value
  try {
    if (hasSession()) {
      await request.post({ url: '/system/auth/logout' })
    }
  } catch (error) {
    if (!sessionExpired(error)) {
      throw error
    }
  }
  if (revision === sessionRevision.value) {
    invalidateSession()
  }
}
