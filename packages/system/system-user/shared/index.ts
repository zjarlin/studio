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

/** 角色「分配菜单」弹窗的表单模型。`menuIds` 是编号的字符串形态，见下方的精度说明。 */
export interface RoleMenuFormData {
  id?: number
  name: string
  code: string
  menuIds: string[]
}

/** 角色「数据权限」弹窗的表单模型。 */
export interface RoleDataPermissionFormData {
  id?: number
  name: string
  code: string
  dataScope?: number
  dataScopeDeptIds: string[]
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
  /**
   * 编号的**字符串**形态：`system_menu.id` 是 19 位 `bigint`，过 `Number()` 会丢精度
   * （丢精度 = 授权到隔壁那条）。后端 `legacyLongSetOf` 收字符串并归一成十进制文本。
   */
  menuIds: string[]
}

export interface PermissionAssignRoleDataScopeReqVO {
  roleId: number
  dataScope: number
  /** 同上：部门编号也是 `bigint`，按字符串提交。 */
  dataScopeDeptIds: string[]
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
   * **元素是编号的字符串形态**：后端是 Kotlin 的 `Set<Long>`，序列化后是
   * `["4032","4033",…]`（`system-user/tests/permission.test.ts` 钉的是
   * `readonly string[]`），`system_menu.id` 另有 19 位的负号段（`-88464600172792`）。
   *
   * 消费方把它喂给 `el-tree` 的 `node-key` / `setCheckedKeys` / `getCheckedKeys`，
   * 这三处都按字符串键匹配。页面曾按 `typeof key === 'number'` 过滤勾选结果，
   * 于是字符串键被**全部丢掉**——「授权保存后什么都没变」就是这条。
   */
  abstract listRoleMenuIds(roleId: number): Promise<string[]>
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
 * 视图表单的可编辑字段。
 *
 * `visible` **在**这里：它是「导航栏显示」的唯一列，列表那一列的直接开关与表单
 * 写的是同一个字段。`createTime` 是服务端接管、表单不提交。
 *
 * 一段历史：`8a4a0033` 曾把 `visible` 从表单移除（当时认为源码 `v-meta.hidden`
 * 才是唯一开关），后来的 `f7950a8e` 又把列表开关加回来 —— 于是「列表能改、表单看
 * 不到也改不了」。源码 `hidden` 的定位是**建菜单时的默认值**，不是运行期的唯一开关。
 */
export type MenuFormModel = Omit<
  Partial<import('@ui-kit/system-services/system/menu').MenuVO>,
  'createTime'
>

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
