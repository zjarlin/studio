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
 * 三个授权请求体（`/system/permission` 的三条 POST）。
 *
 * 名字里的 `ReqVO` 与旧聚合 `SystemServices.permission` 里的那三份逐字相同：
 * 它们描述的是**线上形状**，不是页面表单 —— `RoleMenuFormData` 多带了 `name` /
 * `code` 两个只用于回显的字段、没有 `roleId`，直接当请求体会少发参数。
 */
export interface PermissionAssignRoleMenuReqVO {
  roleId: number
  menuIds: number[]
}

export interface PermissionAssignRoleDataScopeReqVO {
  roleId: number
  dataScope: number
  dataScopeDeptIds: number[]
}

export interface PermissionAssignUserRoleReqVO {
  userId: number
  roleIds: number[]
}

/**
 * 授权契约：角色-菜单、角色数据范围、用户-角色。
 *
 * 五条端点在 `system-user` 的后端半边（`backend/permission-route.ts`，routeKey
 * `/system/permission`），所以契约与 HTTP 默认实现的归属也在这里 —— 不要新建包，
 * 也不要放进 `system-permission`（那个包只做前端权限指令与宿主端口）。
 *
 * 页面通过 `useService(PermissionService)` 取实现，不认 URL、不认传输。
 * 方法名照后端 `PermissionService`（`listRoleMenuIds` / `assignRoleMenus` …），
 * 只是省掉了那一侧永远在第一个的 `HttpContext`。
 */
export abstract class PermissionService {
  /**
   * `GET /system/permission/list-role-menus?roleId=`
   *
   * 返回类型照旧聚合与页面（`RoleMenuFormData.menuIds: number[]`）写 `number[]`，
   * 但**线上元素是字符串**：后端是 Kotlin 的 `Set<Long>`，序列化后是
   * `["4032","4033",…]`（`system-user/tests/permission.test.ts` 钉的是
   * `readonly string[]`）。消费方只把它喂给 `el-tree` 的 `node-key` /
   * `setCheckedKeys` / `getNode`，那三处都按字符串键匹配，所以现在两端都跑得通；
   * 要收紧成 `string[]` 得连表单模型一起改并在 182 实测，不要只改这一行 ——
   * 那样 TS 会在页面里报「`string[]` 不能赋给 `number[]`」，而运行时一行没变。
   */
  abstract listRoleMenuIds(roleId: number): Promise<number[]>
  /** `POST /system/permission/assign-role-menu` */
  abstract assignRoleMenus(data: PermissionAssignRoleMenuReqVO): Promise<boolean>
  /** `POST /system/permission/assign-role-data-scope` */
  abstract assignRoleDataScope(data: PermissionAssignRoleDataScopeReqVO): Promise<boolean>
  /** `GET /system/permission/list-user-roles?userId=`；元素同上，线上是字符串。 */
  abstract listUserRoleIds(userId: number): Promise<number[]>
  /** `POST /system/permission/assign-user-role` */
  abstract assignUserRoles(data: PermissionAssignUserRoleReqVO): Promise<boolean>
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
