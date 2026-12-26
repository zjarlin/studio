import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

/** 角色列表与编辑表单共用的线上形态。 */
export interface RoleVO {
  id: number
  name: string
  code: string
  sort: number
  status: number
  type: number
  dataScope: number
  /** 部门编号是 `bigint`，读接口按字符串下发。 */
  dataScopeDeptIds: string[]
  createTime: Date
}

/** 角色状态修改请求。 */
export interface UpdateStatusReqVO {
  id: number
  status: number
}

/** 角色资源的前端契约。 */
export abstract class RoleService {
  abstract getRolePage(params: PageQuery): Promise<PageResult<RoleVO>>
  abstract getSimpleRoleList(): Promise<RoleVO[]>
  abstract getRole(id: number): Promise<RoleVO>
  abstract createRole(data: RoleVO): Promise<unknown>
  abstract updateRole(data: RoleVO): Promise<unknown>
  abstract updateRoleStatus(data: UpdateStatusReqVO): Promise<unknown>
  abstract deleteRole(id: number): Promise<unknown>
  abstract deleteRoleList(ids: number[]): Promise<unknown>
  abstract exportRole(params: Record<string, unknown>): Promise<Blob>
}
