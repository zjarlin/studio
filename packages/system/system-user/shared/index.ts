import type { Token } from '@zjarlin/cordis-ext/resolver'

export const HOST_USER: Token<HostUserPort> = Symbol.for('host:user')

export interface HostUserProfile {
  id: number | string
  avatar: string
  nickname: string
  deptId?: number | string
  [key: string]: unknown
}

export interface HostUserStoreLike {
  user: HostUserProfile
  setUserNicknameAction?: (nickname: string) => unknown
  setUserAvatarAction?: (avatar: string) => unknown
}

export interface HostUserPort {
  useUserStore: () => HostUserStoreLike
}

/**
 * 用户权限功能包的共享契约。
 *
 * 这里只放「页面之间、页面与宿主之间必须同形」的东西：
 * 角色弹窗的表单模型、菜单表单模型、个人中心的可编辑档案。
 * 后端 RPC / 仓储契约仍在 `backend/contract.ts`，它们是服务端半边，页面看不到。
 */

/** 角色「分配菜单」弹窗的表单模型。 */
export interface RoleMenuFormData {
  id?: number
  name: string
  code: string
  menuIds: number[]
}

/** 角色「数据权限」弹窗的表单模型。 */
export interface RoleDataPermissionFormData {
  id?: number
  name: string
  code: string
  dataScope?: number
  dataScopeDeptIds: number[]
}

/**
 * 菜单表单模型。
 *
 * 侧栏可见性由包根 `pages.config.json` 的 `pages.hidden` 维护，表单刻意不含 `visible`；
 * `createTime` 是后端生成的只读字段，表单也不提交。这两条差异属于表单语义而不是
 * 后端契约，所以单独命名而不是直接复用 `MenuVO`。
 */
export type MenuFormModel = Omit<Partial<import('@ui-kit/system-services/system/menu').MenuVO>, 'visible' | 'createTime'>

/** 个人中心展示的账户档案。 */
export interface Profile {
  username: string
  nickname: string
  email: string
  mobile: string
  sex: number
  avatar: string
  createTime?: string | number
  dept?: { name: string } | null
  roles?: { name: string }[]
  posts?: { name: string }[]
}

/** 个人中心提交的档案变更；`avatarFile` 只在预览前后存在，不提交给后端。 */
export type ProfileChanges = Pick<Profile, 'nickname' | 'email' | 'mobile' | 'sex'> & {
  avatar: string
  avatarFile?: File | null
}
