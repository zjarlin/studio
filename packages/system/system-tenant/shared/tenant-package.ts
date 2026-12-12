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

/**
 * 套餐表单模型：可写列全部来自契约，只把服务端接管的四个时间/操作人列改成可选。
 *
 * `menuIds` 的唯一真源是树勾选；页面提交前必须现取一次树状态，不能信这个字段的旧值。
 */
export type TenantPackageFormModel = Omit<
  TenantPackageVO,
  'id' | 'creator' | 'updater' | 'updateTime' | 'createTime'
> & {
  id?: TenantPackageVO['id']
  creator?: TenantPackageVO['creator']
  updater?: TenantPackageVO['updater']
  updateTime?: TenantPackageVO['updateTime']
  createTime?: TenantPackageVO['createTime']
}
