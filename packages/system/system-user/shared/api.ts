import { SettingsPersistencePort } from '@zjarlin/config-center/shared'
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_AUTH, type HostAuthPort } from '@zjarlin/system-auth/shared'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import { watch } from 'vue'
import {
    PermissionService,
    type PermissionAssignRoleDataScopeReqVO,
    type PermissionAssignRoleMenuReqVO,
    type PermissionAssignUserRoleReqVO
} from './index.ts'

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
 * URL、方法、参数与旧聚合 `@ui-kit/system-services/services` 的
 * `createPermissionApi()` **逐字一致**（含 `?roleId=` / `?userId=` 这种自己拼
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
