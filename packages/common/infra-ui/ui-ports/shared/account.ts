import type { Token } from '@zjarlin/cordis-ext/resolver'

/** 个人中心渲染需要的资料快照；实现与请求归 `system-auth`。 */
export interface HostAccountProfile {
  id: number
  username: string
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

/** 权限与菜单快照；壳只读 roles / permissions / menus。 */
export interface HostPermissionInfo {
  user?: HostAccountProfile
  roles: string[]
  permissions: string[]
  menus: unknown[]
}

export interface HostAccountState {
  profile: HostAccountProfile | null
  permissionInfo: HostPermissionInfo | null
  loading: boolean
}

/**
 * 账号端口：布局只消费「当前资料」和两个动作。
 *
 * 不把 `system-auth/account` 的整份实现（登录、改密、头像上传、菜单声明同步）
 * 拖进布局包；实现方可选，端口缺席时布局按未登录占位渲染。
 */
export interface HostAccountPort {
  getState: () => HostAccountState
  loadProfile: (options?: { force?: boolean }) => Promise<HostAccountProfile | null>
  logout: () => Promise<void>
}

export const HOST_ACCOUNT: Token<HostAccountPort> = Symbol.for('host:account')
