import { SettingsPersistencePort } from '@zjarlin/config-center/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_AUTH, type HostAuthPort } from '@zjarlin/system-auth/shared'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'
import { MENUS_CHANGED_EVENT } from '@zjarlin/navigation/events'
import { watch } from 'vue'
import {
    PermissionService,
    type PermissionAssignRoleDataScopeReqVO,
    type PermissionAssignRoleMenuReqVO,
    type PermissionAssignUserRoleReqVO
} from './index.ts'
import { DeptService, type DeptVO } from './dept.ts'
import { MenuService, type MenuMoveCommand, type MenuParentCommand, type MenuSimpleVO, type MenuVO, type MenuWriteForm } from './menu.ts'
import { RoleService, type RoleVO, type UpdateStatusReqVO } from './role.ts'
import { UserProfileService, type ProfileVO, type UserProfileUpdateReqVO } from './profile.ts'
import { UserService, type UserVO } from './user.ts'

@Single(SettingsPersistencePort)
export class UserPreferences implements SettingsPersistencePort {
    constructor(
        @inject(HOST_AUTH) private readonly auth: HostAuthPort,
        @inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient
    ) { }

    cacheKey(): string {
        const userId = this.auth.getSessionState?.().userId
        return userId && this.auth.getAccessToken() ? `user-${userId}` : 'anonymous'
    }

    subscribeIdentity(listener: () => void): () => void {
        return watch(() => this.auth.sessionRevision.value, listener, { flush: 'post' })
    }

    async load(application: string): Promise<Record<string, unknown> | null> {
        if (this.cacheKey() === 'anonymous') return null
        return this.request.get<Record<string, unknown> | null>({
            url: '/system/user/preferences/get', params: { application }
        })
    }

    async save(value: Record<string, unknown>, identity: string, application: string): Promise<void> {
        if (identity === 'anonymous' || identity !== this.cacheKey()) return
        await this.request.put({
            url: '/system/user/preferences/update',
            data: { application, value }
        })
    }
}

/**
 * `/system/permission` 五条的 HTTP 默认实现。
 *
 * URL、方法与历史旧协议逐字一致（含 `?roleId=` / `?userId=` 这种自己拼
 * 查询串的写法 —— 后端 `legacySingleParameter` 判重复键，改走 `params` 会让
 * 「重复键 → 400」那条实测契约看不见）。
 *
 * 返回类型照契约写 `string[]`（页面把它直接赋给 `RoleMenuFormData.menuIds`）：
 * 线上元素本来就是编号字符串，见 `PermissionService.listRoleMenuIds` 的注释。
 */
@Single(PermissionService)
export class HttpPermissionService extends PermissionService {
    constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
        super()
    }

    listRoleMenuIds(roleId: number): Promise<string[]> {
        return this.request.get<string[]>({ url: '/system/permission/list-role-menus?roleId=' + roleId })
    }

    assignRoleMenus(data: PermissionAssignRoleMenuReqVO): Promise<boolean> {
        return this.request.post<boolean>({ url: '/system/permission/assign-role-menu', data })
    }

    assignRoleDataScope(data: PermissionAssignRoleDataScopeReqVO): Promise<boolean> {
        return this.request.post<boolean>({ url: '/system/permission/assign-role-data-scope', data })
    }

    listUserRoleIds(userId: number): Promise<number[]> {
        return this.request.get<number[]>({ url: '/system/permission/list-user-roles?userId=' + userId })
    }

    assignUserRoles(data: PermissionAssignUserRoleReqVO): Promise<boolean> {
        return this.request.post<boolean>({ url: '/system/permission/assign-user-role', data })
    }
}


/** 用户资源的 HTTP 默认实现。 */
@Single(UserService)
export class HttpUserService extends UserService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getUserPage(params: PageQuery): Promise<PageResult<UserVO>> {
    return this.request.get<PageResult<UserVO>>({ url: '/system/user/page', params })
  }

  getUser(id: number): Promise<UserVO> {
    return this.request.get<UserVO>({ url: '/system/user/get?id=' + id })
  }

  createUser(data: UserVO): Promise<unknown> {
    return this.request.post({ url: '/system/user/create', data })
  }

  updateUser(data: UserVO): Promise<unknown> {
    return this.request.put({ url: '/system/user/update', data })
  }

  deleteUser(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/user/delete?id=' + id })
  }

  deleteUserList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/user/delete-list', params: { ids: ids.join(',') } })
  }

  exportUser(params: Record<string, unknown>): Promise<Blob> {
    return this.request.download<Blob>({ url: '/system/user/export-excel', params })
  }

  importUserTemplate(): Promise<Blob> {
    return this.request.download<Blob>({ url: '/system/user/get-import-template' })
  }

  importUsers(data: FormData, updateSupport: boolean): Promise<unknown> {
    return this.request.upload({ url: '/system/user/import', data, params: { updateSupport } })
  }

  resetUserPassword(id: number, password: string): Promise<unknown> {
    return this.request.put({ url: '/system/user/update-password', data: { id, password } })
  }

  updateUserStatus(id: number, status: number): Promise<unknown> {
    return this.request.put({ url: '/system/user/update-status', data: { id, status } })
  }

  getSimpleUserList(): Promise<UserVO[]> {
    return this.request.get<UserVO[]>({ url: '/system/user/simple-list' })
  }
}

/** 部门资源的 HTTP 默认实现。 */
@Single(DeptService)
export class HttpDeptService extends DeptService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getSimpleDeptList(): Promise<DeptVO[]> {
    return this.request.get<DeptVO[]>({ url: '/system/dept/simple-list' })
  }

  getDeptList(params: Record<string, unknown>): Promise<DeptVO[]> {
    return this.request.get<DeptVO[]>({ url: '/system/dept/list', params })
  }

  getDeptPage(params: PageQuery): Promise<DeptVO[]> {
    return this.request.get<DeptVO[]>({ url: '/system/dept/list', params })
  }

  getDept(id: number): Promise<DeptVO> {
    return this.request.get<DeptVO>({ url: '/system/dept/get?id=' + id })
  }

  createDept(data: DeptVO): Promise<unknown> {
    return this.request.post({ url: '/system/dept/create', data })
  }

  updateDept(data: DeptVO): Promise<unknown> {
    return this.request.put({ url: '/system/dept/update', data })
  }

  deleteDept(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/dept/delete?id=' + id })
  }

  deleteDeptList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/dept/delete-list', params: { ids: ids.join(',') } })
  }
}

/** 角色资源的 HTTP 默认实现。 */
@Single(RoleService)
export class HttpRoleService extends RoleService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getRolePage(params: PageQuery): Promise<PageResult<RoleVO>> {
    return this.request.get<PageResult<RoleVO>>({ url: '/system/role/page', params })
  }

  getSimpleRoleList(): Promise<RoleVO[]> {
    return this.request.get<RoleVO[]>({ url: '/system/role/simple-list' })
  }

  getRole(id: number): Promise<RoleVO> {
    return this.request.get<RoleVO>({ url: '/system/role/get?id=' + id })
  }

  createRole(data: RoleVO): Promise<unknown> {
    return this.request.post({ url: '/system/role/create', data })
  }

  updateRole(data: RoleVO): Promise<unknown> {
    return this.request.put({ url: '/system/role/update', data })
  }

  updateRoleStatus(data: UpdateStatusReqVO): Promise<unknown> {
    return this.request.put({ url: '/system/role/update-status', data })
  }

  deleteRole(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/role/delete?id=' + id })
  }

  deleteRoleList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/role/delete-list', params: { ids: ids.join(',') } })
  }

  exportRole(params: Record<string, unknown>): Promise<Blob> {
    return this.request.download<Blob>({ url: '/system/role/export-excel', params })
  }
}

/** 只提交菜单可编辑字段，防止关联对象和展示字段进入实体保存。 */
const menuWriteData = (data: MenuWriteForm) => {
  const fields = {
    name: data.name,
    permission: data.permission,
    type: data.type,
    sort: data.sort,
    parentId: data.parentId,
    path: data.path,
    icon: data.icon,
    component: data.component,
    componentName: data.componentName,
    visible: data.visible,
    keepAlive: data.keepAlive
  }
  return Object.fromEntries(Object.entries(fields).filter(([, value]) => value !== undefined))
}

/** 菜单写操作成功后通知布局重新装配导航。 */
const notifyMenusChanged = (): void => {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new Event(MENUS_CHANGED_EVENT))
  }
}

/** 菜单资源的 HTTP 默认实现。 */
@Single(MenuService)
export class HttpMenuService extends MenuService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getSimpleMenusList(): Promise<MenuSimpleVO[]> {
    return this.request.get<MenuSimpleVO[]>({ url: '/system/menu/simple-list' })
  }

  getMenuList(params: Record<string, unknown>): Promise<MenuVO[]> {
    return this.request.get<MenuVO[]>({ url: '/system/menu/list', params })
  }

  getMenu(id: number | string): Promise<MenuVO> {
    return this.request.get<MenuVO>({ url: '/system/menu/get?id=' + id })
  }

  async createMenu(data: MenuWriteForm): Promise<unknown> {
    const result = await this.request.post({ url: '/system/menu/create', data: menuWriteData(data) })
    notifyMenusChanged()
    return result
  }

  async updateMenu(data: MenuWriteForm & Pick<MenuVO, 'id'>): Promise<unknown> {
    const result = await this.request.put({
      url: '/system/menu/update',
      data: { id: data.id, ...menuWriteData(data) }
    })
    notifyMenusChanged()
    return result
  }

  async deleteMenu(id: number | string): Promise<unknown> {
    const result = await this.request.delete({ url: '/system/menu/delete?id=' + id })
    notifyMenusChanged()
    return result
  }

  async moveMenu(data: MenuMoveCommand): Promise<boolean> {
    const result = await this.request.put<boolean>({ url: '/system/menu/move', data })
    notifyMenusChanged()
    return result
  }

  async changeParent(data: MenuParentCommand): Promise<boolean> {
    const result = await this.request.put<boolean>({ url: '/system/menu/change-parent', data })
    notifyMenusChanged()
    return result
  }

  hasMenuDefaults(id: number | string): Promise<boolean> {
    return this.request.get<boolean>({ url: '/system/menu/metadata/exists', params: { id } })
  }

  async resetMenuDefaults(id: number | string): Promise<boolean> {
    const result = await this.request.put<boolean>({ url: '/system/menu/metadata/reset', params: { id } })
    notifyMenusChanged()
    return result
  }
}

/** 个人资料资源的 HTTP 默认实现。 */
@Single(UserProfileService)
export class HttpUserProfileService extends UserProfileService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getUserProfile(): Promise<ProfileVO> {
    return this.request.get<ProfileVO>({ url: '/system/user/profile/get' })
  }

  updateUserProfile(data: UserProfileUpdateReqVO): Promise<unknown> {
    return this.request.put({ url: '/system/user/profile/update', data })
  }

  updateUserPassword(oldPassword: string, newPassword: string): Promise<unknown> {
    return this.request.put({
      url: '/system/user/profile/update-password',
      data: { oldPassword, newPassword }
    })
  }
}
