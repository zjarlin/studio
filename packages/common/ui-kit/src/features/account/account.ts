import { reactive, watch } from 'vue'
import { catalog } from 'virtual:page-catalog'
import request from '@ui-kit/config/axios'
import { appConfig } from '@ui-kit/host/config'
import {
  hasSession,
  invalidateSession,
  saveApiSession,
  sessionRevision,
  updateSessionPermissions
} from '@ui-kit/utils/auth'
import { t } from '@ui-kit/locales'
import { buildAvatarUploadForm, withResolvedAvatar } from '@ui-kit/features/account/profileUpload.mjs'
import { collectCatalogDrift, type MenuRecord } from '@ui-kit/features/navigation/catalog.mjs'

export interface AccountProfile {
  id: number
  username: string
  nickname: string
  email: string
  mobile: string
  sex: number
  avatar: string
  createTime?: string | number
  dept?: { id?: number; name: string } | null
  roles?: { id?: number; name: string; code?: string }[]
  posts?: { id?: number; name: string }[]
}

export type ProfileChanges = Pick<AccountProfile, 'nickname' | 'email' | 'mobile' | 'sex'> & {
  avatar: string
  avatarFile?: File | null
}

export interface PermissionInfo {
  user?: AccountProfile
  roles: string[]
  permissions: string[]
  menus: MenuRecord[]
}

export const accountState = reactive<{
  profile: AccountProfile | null
  permissionInfo: PermissionInfo | null
  loading: boolean
}>({ profile: null, permissionInfo: null, loading: false })

let pendingProfile: Promise<AccountProfile | null> | undefined
// 同一会话里身份只加载一次：登录成功后 login() 已经取过资料与权限，
// 布局挂载时的 refreshNavigation() 不该再把 profile + 权限 + 元数据同步 + 权限重取重跑一遍
// （线上实测这一轮重复约 0.8s，全部压在「菜单还没出来」的冷启动窗口里）。
// 菜单变更、手动重试这类确实需要新数据的入口用 `loadProfile({ force: true })`。
let loadedRevision = -1

/**
 * 菜单声明同步的去重标记。
 *
 * 超级管理员每次加载身份都要把整份菜单声明 POST 给后端（幂等写入 + 人工覆盖保护），
 * 再重取一次权限才有新菜单树 —— 两趟往返纯属为「声明没变」重复付出。
 * 声明内容由构建产物决定，逐字节不变就没有同步的必要；摘要变了、或后端返回的菜单为空
 * （库被重建的情况）都会照常同步，不会把菜单丢在未安装状态。
 */
const catalogDigestKey = (): string => `${appConfig.appId}:menu-catalog-digest:v1`

const catalogDigest = (value: unknown): string => {
  const text = JSON.stringify(value)
  // FNV-1a 32 位：够区分构建产物，且不引入异步 crypto。
  let hash = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index)
    hash = Math.imul(hash, 0x01000193)
  }
  return `${(hash >>> 0).toString(16)}:${text.length}`
}

const readCatalogDigest = (): string => {
  try {
    return localStorage.getItem(catalogDigestKey()) ?? ''
  } catch {
    return ''
  }
}

const saveCatalogDigest = (digest: string): void => {
  try {
    localStorage.setItem(catalogDigestKey(), digest)
  } catch (error) {
    console.warn('无法记录菜单同步标记，下次进入会重新同步菜单。', error)
  }
}

const sessionExpired = (error: unknown): boolean => {
  const response = error as { status?: number; code?: string | number }
  return response.status === 401 || Number(response.code) === 401
}

// 会话切换立即清空身份信息；慢请求不得把已退出用户重新写回页头。
watch(
  sessionRevision,
  () => {
    accountState.profile = null
    accountState.permissionInfo = null
    accountState.loading = false
    pendingProfile = undefined
    loadedRevision = -1
  },
  { flush: 'sync' }
)

export const loadProfile = (options: { force?: boolean } = {}): Promise<AccountProfile | null> => {
  if (!hasSession()) {
    return Promise.resolve(null)
  }
  if (pendingProfile) {
    return pendingProfile
  }
  // 以「本次会话已加载过身份」为判据，不看 profile 是否为空：
  // 资料缺失时页面已按占位渲染，再反复重取只会把同一份空结果拉两遍。
  if (!options.force && loadedRevision === sessionRevision.value) {
    return Promise.resolve(accountState.profile)
  }
  const revision = sessionRevision.value
  accountState.loading = true
  const pending = (async () => {
    // 后端在「身份与租户不匹配」等异常下会返回 data=null（HTTP 200），
    // 这里必须按可空处理：菜单/权限仍可用，不能因为读不到资料就整页报错。
    const [profile, initialPermissionInfo] = await Promise.all([
      request.get<AccountProfile | null>({ url: '/system/user/profile/get' }),
      request.get<PermissionInfo>({ url: '/system/auth/get-permission-info' })
    ])
    if (revision !== sessionRevision.value || !hasSession()) {
      return null
    }
    let permissionInfo = initialPermissionInfo
    if (appConfig.dataMode === 'api' && initialPermissionInfo.roles?.includes('super_admin')) {
      const digest = catalogDigest(catalog)
      const installed = (initialPermissionInfo.menus ?? []).length > 0
      // 摘要只覆盖构建产物：数据库被改成旧组件名（后台手工编辑、旧版本客户端同步过）时
      // 摘要不变，但那些菜单在本构建里挂不上路由、侧栏按路径判为不可用而消失。
      // 这类漂移必须重发一次声明，否则要等到下一次构建才会自愈。
      const drift = collectCatalogDrift(initialPermissionInfo.menus, catalog)
      for (const item of drift) {
        console.warn(
          `菜单声明已变更：${item.path} 的组件是 ${item.actual || '(空)'}，当前构建为 ${item.expected}；重新同步菜单声明。`
        )
      }
      if (!installed || drift.length > 0 || readCatalogDigest() !== digest) {
        await request.post({ url: '/system/menu/metadata/sync', data: catalog, mode: 'api' })
        if (revision !== sessionRevision.value || !hasSession()) return null
        saveCatalogDigest(digest)
        permissionInfo = await request.get<PermissionInfo>({
          url: '/system/auth/get-permission-info'
        })
        if (revision !== sessionRevision.value || !hasSession()) return null
      }
    }
    const permissions = Array.isArray(permissionInfo.permissions) ? permissionInfo.permissions : []
    const roles = Array.isArray(permissionInfo.roles) ? permissionInfo.roles : []
    updateSessionPermissions(permissions, roles)
    // 资料缺失（data=null）时仍然继续：权限与菜单照常生效，页头退回「个人中心」占位。
    const resolvedProfile = withResolvedAvatar(appConfig.apiBase, profile)
    accountState.profile = resolvedProfile
    accountState.permissionInfo = {
      ...permissionInfo,
      permissions,
      roles,
      menus: permissionInfo.menus ?? []
    }
    loadedRevision = revision
    return resolvedProfile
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
        pendingProfile = undefined
      }
    })
  pendingProfile = pending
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
    headers: credentials.tenantId ? { 'tenant-id': credentials.tenantId } : undefined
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
    const profile = await loadProfile()
    if (!profile) {
      throw new Error(t('account.sessionChanged'))
    }
  } catch (error) {
    if (loginRevision === sessionRevision.value) {
      invalidateSession()
    }
    throw error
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

export const updateProfile = async (changes: ProfileChanges): Promise<void> => {
  const revision = sessionRevision.value
  const { nickname, email, mobile, sex } = changes
  let avatar = changes.avatar
  // 服务端只接受文件地址；本机图片先保留预览，确认保存时再上传原始文件。
  if (changes.avatarFile) {
    const data = buildAvatarUploadForm(changes.avatarFile)
    const uploaded = await request.upload<{ data: string }>({
      url: '/infra/file/upload',
      mode: 'api',
      data
    })
    if (typeof uploaded.data !== 'string' || !uploaded.data) {
      throw new Error(t('account.avatarUploadFailed'))
    }
    avatar = uploaded.data
  }
  if (revision !== sessionRevision.value || !hasSession()) {
    return
  }
  await request.put({
    url: '/system/user/profile/update',
    data: { nickname, email, mobile, sex, avatar }
  })
  if (revision === sessionRevision.value && hasSession()) {
    // 资料刚被改过：必须绕开「本会话已加载」的复用，否则页面读回的是旧昵称/旧头像。
    await loadProfile({ force: true })
  }
}

export const updatePassword = async (oldPassword: string, newPassword: string): Promise<void> => {
  await request.put({
    url: '/system/user/profile/update-password',
    data: { oldPassword, newPassword }
  })
}
