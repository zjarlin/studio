/**
 * 用户端口契约（`HOST_USER` 与 `HostUserProfile` / `HostUserPort`）的**唯一实现**在
 * `@zjarlin/ui-kit/shared/user`：最低使用方是 `@ui-kit/host/user`（页面包读昵称/头像、
 * 改完让顶栏立即刷新）。留在本包会让 `common/ui-kit → system/system-user` 成为上行边
 * （违反「common 不得反向依赖 system」`studio/packages/README.md`），并与另外四条上行边
 * 构成 9 包环（plugin-market ↔ ui-kit ↔ system-dict ↔ system-permission ↔ system-user ↔
 * runtime-crud ↔ online-openapi ↔ layout ↔ system-post）。
 *
 * 这里只做具名转导：既存 `@zjarlin/system-user-ui/shared` 的 import 逐字不变；
 * 绑定实现（`frontend/cordis-plugin.ts`）与页面用的表单模型仍在本包。
 */
export {
  HOST_USER,
  type HostUserProfile,
  type HostUserStoreLike,
  type HostUserPort
} from '@zjarlin/ui-kit/shared/user'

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
 * 侧栏可见性由页面源码里的 `v-meta`（`hidden`）维护，它是**唯一**的显隐开关
 * （`system_menu.status` 已由迁移 `20261124.120000` 删除），所以表单刻意不含
 * `visible`，也不再有「视图状态」那一对单选；`createTime` 是后端生成的只读字段，
 * 表单也不提交。这两条差异属于表单语义而不是后端契约，所以单独命名而不是直接复用
 * `MenuVO`。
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
