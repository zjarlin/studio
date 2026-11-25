import { reactive, watch } from 'vue'
import request from '@ui-kit/config/axios'
import { appConfig } from '@ui-kit/host/config'
import { hasSession, sessionRevision } from '@ui-kit/host'
import { t } from '@zjarlin/i18n/messages'
import { buildAvatarUploadForm, withResolvedAvatar } from '@ui-kit/features/account/profileUpload.mjs'
import type { MenuRecord } from '@ui-kit/features/navigation/catalog.mjs'

export interface AccountProfile {
  id: number
  username: string
  /** 登录租户；`get-permission-info` 返回，个人资料接口可能不带。 */
  tenantId?: string | number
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

/**
 * 个人资料图元共享的状态。
 *
 * 这里只承载页面渲染需要的资料与权限快照，不保存访问令牌，也不执行菜单声明同步。
 * 宿主登录、刷新权限和菜单初始化继续留在 account.ts。
 */
export const accountState = reactive<{
  profile: AccountProfile | null
  permissionInfo: PermissionInfo | null
  loading: boolean
}>({ profile: null, permissionInfo: null, loading: false })

let pendingProfile: Promise<AccountProfile | null> | undefined
let loadedRevision = -1

// 会话身份变化时立即失效旧租户资料，避免慢请求把上一位用户写回页面。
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

/**
 * 读取个人中心所需资料与权限快照。
 *
 * `loading: false` 供宿主层在后续执行菜单同步时接管加载态；图元页面保持默认值，
 * 从开始读取到 finally 结束都由本模块负责显示骨架。
 */
export const loadProfileData = (
  options: { force?: boolean; loading?: boolean } = {}
): Promise<AccountProfile | null> => {
  if (!hasSession()) {
    return Promise.resolve(null)
  }
  if (pendingProfile) {
    return pendingProfile
  }
  if (!options.force && loadedRevision === sessionRevision.value) {
    return Promise.resolve(accountState.profile)
  }
  const revision = sessionRevision.value
  if (options.loading !== false) {
    accountState.loading = true
  }
  const pending = (async () => {
    const [profile, permissionInfo] = await Promise.all([
      request.get<AccountProfile | null>({ url: '/system/user/profile/get' }),
      request.get<PermissionInfo>({ url: '/system/auth/get-permission-info' })
    ])
    if (revision !== sessionRevision.value || !hasSession()) {
      return null
    }
    const permissions = Array.isArray(permissionInfo.permissions) ? permissionInfo.permissions : []
    const roles = Array.isArray(permissionInfo.roles) ? permissionInfo.roles : []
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
    .finally(() => {
      if (revision === sessionRevision.value) {
        if (options.loading !== false) {
          accountState.loading = false
        }
        pendingProfile = undefined
      }
    })
  pendingProfile = pending
  return pending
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
    // 资料刚被改过：必须绕开会话内缓存，否则页面会读回旧昵称或旧头像。
    await loadProfileData({ force: true })
  }
}

export const updatePassword = async (oldPassword: string, newPassword: string): Promise<void> => {
  await request.put({
    url: '/system/user/profile/update-password',
    data: { oldPassword, newPassword }
  })
}
