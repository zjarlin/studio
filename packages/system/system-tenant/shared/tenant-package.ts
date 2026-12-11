import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'

/** 租户套餐。菜单编号按十进制字符串传递。 */
export interface TenantPackageVO {
  id: number
  name: string
  status: number
  remark: string
  creator: string
  updater: string
  updateTime: string
  menuIds: string[]
  createTime: Date
}

/** 租户套餐资源的前端契约。 */
export abstract class TenantPackageService {
  abstract getTenantPackagePage(params: PageQuery): Promise<PageResult<TenantPackageVO>>
  abstract getTenantPackage(id: number): Promise<TenantPackageVO>
  abstract createTenantPackage(data: TenantPackageVO): Promise<unknown>
  abstract updateTenantPackage(data: TenantPackageVO): Promise<unknown>
  abstract deleteTenantPackage(id: number): Promise<unknown>
  abstract deleteTenantPackageList(ids: number[]): Promise<unknown>
  abstract getTenantPackageList(): Promise<TenantPackageVO[]>
}
