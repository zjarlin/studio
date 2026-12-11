import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { PageQuery, PageResult } from '@zjarlin/ui-foundation/types/api'
import { TenantPackageService, type TenantPackageVO } from './tenant-package.ts'
import { TenantService, type TenantExportReqVO, type TenantPageReqVO, type TenantVO } from './tenant.ts'

/** 租户资源的 HTTP 默认实现。 */
@Single(TenantService)
export class HttpTenantService extends TenantService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getTenantPage(params: TenantPageReqVO): Promise<PageResult<TenantVO>> {
    return this.request.get<PageResult<TenantVO>>({ url: '/system/tenant/page', params })
  }

  getTenant(id: number): Promise<TenantVO> {
    return this.request.get<TenantVO>({ url: '/system/tenant/get?id=' + id })
  }

  getTenantList(): Promise<TenantVO[]> {
    return this.request.get<TenantVO[]>({ url: '/system/tenant/simple-list' })
  }

  createTenant(data: TenantVO): Promise<unknown> {
    return this.request.post({ url: '/system/tenant/create', data })
  }

  updateTenant(data: TenantVO): Promise<unknown> {
    return this.request.put({ url: '/system/tenant/update', data })
  }

  deleteTenant(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/tenant/delete?id=' + id })
  }

  deleteTenantList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/tenant/delete-list', params: { ids: ids.join(',') } })
  }

  exportTenant(params: TenantExportReqVO): Promise<Blob> {
    return this.request.download<Blob>({ url: '/system/tenant/export-excel', params })
  }
}

/** 租户套餐资源的 HTTP 默认实现。 */
@Single(TenantPackageService)
export class HttpTenantPackageService extends TenantPackageService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getTenantPackagePage(params: PageQuery): Promise<PageResult<TenantPackageVO>> {
    return this.request.get<PageResult<TenantPackageVO>>({ url: '/system/tenant-package/page', params })
  }

  getTenantPackage(id: number): Promise<TenantPackageVO> {
    return this.request.get<TenantPackageVO>({ url: '/system/tenant-package/get?id=' + id })
  }

  createTenantPackage(data: TenantPackageVO): Promise<unknown> {
    return this.request.post({ url: '/system/tenant-package/create', data })
  }

  updateTenantPackage(data: TenantPackageVO): Promise<unknown> {
    return this.request.put({ url: '/system/tenant-package/update', data })
  }

  deleteTenantPackage(id: number): Promise<unknown> {
    return this.request.delete({ url: '/system/tenant-package/delete?id=' + id })
  }

  deleteTenantPackageList(ids: number[]): Promise<unknown> {
    return this.request.delete({ url: '/system/tenant-package/delete-list', params: { ids: ids.join(',') } })
  }

  getTenantPackageList(): Promise<TenantPackageVO[]> {
    return this.request.get<TenantPackageVO[]>({ url: '/system/tenant-package/simple-list' })
  }
}
