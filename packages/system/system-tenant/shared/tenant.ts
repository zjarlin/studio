import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

/** 租户列表与编辑表单共用的线上形态。 */
export interface TenantVO {
  id: number
  name: string
  contactName: string
  contactMobile: string
  status: number
  domain: string
  packageId: number
  username: string
  password: string
  expireTime: Date
  accountCount: number
  createTime: Date
}

/** 租户分页查询。 */
export interface TenantPageReqVO extends PageQuery {
  name?: string
  contactName?: string
  contactMobile?: string
  status?: number
  createTime?: Date[]
}

/** 租户导出查询。 */
export interface TenantExportReqVO {
  name?: string
  contactName?: string
  contactMobile?: string
  status?: number
  createTime?: Date[]
}

/** 租户资源的前端契约。 */
export abstract class TenantService {
  abstract getTenantPage(params: TenantPageReqVO): Promise<PageResult<TenantVO>>
  abstract getTenant(id: number): Promise<TenantVO>
  abstract getTenantList(): Promise<TenantVO[]>
  abstract createTenant(data: TenantVO): Promise<unknown>
  abstract updateTenant(data: TenantVO): Promise<unknown>
  abstract deleteTenant(id: number): Promise<unknown>
  abstract deleteTenantList(ids: number[]): Promise<unknown>
  abstract exportTenant(params: TenantExportReqVO): Promise<Blob>
}
