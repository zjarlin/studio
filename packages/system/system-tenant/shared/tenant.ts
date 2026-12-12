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

/**
 * 租户表单模型 = 契约可写列 + 仅新增的管理员账号。
 *
 * `username` / `password` 不在 `system_tenant` 表里，它们是建租户端点额外的入参；
 * 单独放在表单模型里，避免污染 `TenantVO` 的响应形状。
 */
export interface TenantFormModel {
  id?: number
  name: string
  tenantPackageId?: number
  contactName: string
  contactMobile: string
  accountCount?: number
  expireTime?: string
  websites: string[]
  status: number
  username?: string
  password?: string
}
