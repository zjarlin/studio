import type { RequestClient } from '@zjarlin/http/contract'
import type {
  EntityId,
  EntityInput,
  EntityRecord,
  IotDeviceAssemblyView,
  IotDeviceProductAssignment,
  IotDeviceService,
  TreeMoveInput,
  TreeParentInput,
} from './index.ts'

export class HttpIotDeviceService implements IotDeviceService {
  private readonly request: RequestClient

  constructor(request: RequestClient) {
    this.request = request
  }

  private getById<T = EntityRecord>(url: string, id: EntityId): Promise<T> {
    return this.request.get<T>({ url, params: { id } })
  }

  private deleteById(url: string, id: EntityId): Promise<boolean> {
    return this.request.delete<boolean>({ url, params: { id } })
  }

  /**
   * 批量删除的查询参数必须是**重复键** `?ids=1&ids=2`。
   *
   * 后端照 JVM 的 `List<Long>` 反序列化判据：逗号不是分隔符，`?ids=1,2` 是 400。
   * 宿主 axios 的 `qs.stringify({ allowDots: true })` 会把数组展开成 `ids[0]=1`，
   * 同样读不到值；这里直接在 URL 上拼重复键，避开全局序列化配置。
   */
  private deleteMany(url: string, ids: EntityId[]): Promise<boolean> {
    const query = new URLSearchParams()
    for (const id of ids) query.append('ids', String(id))
    return this.request.delete<boolean>({ url: `${url}?${query.toString()}` })
  }

  readonly getIotProductPage = (params: Record<string, unknown>) => this.request.get({ url: '/iot/product/page', params })
  readonly getIotProduct = (id: EntityId) => this.getById('/iot/product/get', id)
  readonly getIotProductSimpleList = (params?: Record<string, unknown>) => this.request.get({ url: '/iot/product/simple-list', params })
  readonly listIotProductByCondition = (data?: EntityInput) => this.request.post({ url: '/iot/product/list-by-condition', data })
  readonly createIotProduct = (data: EntityInput) => this.request.post({ url: '/iot/product/create', data })
  readonly upsertIotProduct = (data: EntityInput) => this.request.post({ url: '/iot/product/upsert', data })
  readonly updateIotProduct = (data: EntityInput) => this.request.put({ url: '/iot/product/update', data })
  readonly deleteIotProduct = (id: EntityId) => this.deleteById('/iot/product/delete', id)
  readonly deleteIotProductList = (ids: EntityId[]) => this.deleteMany('/iot/product/delete-list', ids)

  readonly getIotDevicePage = (params: Record<string, unknown>) => this.request.get({ url: '/iot/device/page', params })
  readonly getIotDevice = (id: EntityId) => this.getById('/iot/device/get', id)
  readonly getIotDeviceSimpleList = (params?: Record<string, unknown>) => this.request.get({ url: '/iot/device/simple-list', params })
  readonly listIotDeviceByCondition = (data?: EntityInput) => this.request.post({ url: '/iot/device/list-by-condition', data })
  readonly createIotDevice = (data: EntityInput) => this.request.post({ url: '/iot/device/create', data })
  readonly upsertIotDevice = (data: EntityInput) => this.request.post({ url: '/iot/device/upsert', data })
  readonly updateIotDevice = (data: EntityInput) => this.request.put({ url: '/iot/device/update', data })
  readonly deleteIotDevice = (id: EntityId) => this.deleteById('/iot/device/delete', id)
  readonly deleteIotDeviceList = (ids: EntityId[]) => this.deleteMany('/iot/device/delete-list', ids)

  readonly getIotProductCategoryPage = (params: Record<string, unknown>) => this.request.get({ url: '/iot/product-category/page', params })
  readonly getIotProductCategory = (id: EntityId) => this.getById('/iot/product-category/get', id)
  readonly getIotProductCategorySimpleList = (params?: Record<string, unknown>) => this.request.get({ url: '/iot/product-category/simple-list', params })
  readonly listIotProductCategoryByCondition = (data?: EntityInput) => this.request.post({ url: '/iot/product-category/list-by-condition', data })
  readonly createIotProductCategory = (data: EntityInput) => this.request.post({ url: '/iot/product-category/create', data })
  readonly upsertIotProductCategory = (data: EntityInput) => this.request.post({ url: '/iot/product-category/upsert', data })
  readonly updateIotProductCategory = (data: EntityInput) => this.request.put({ url: '/iot/product-category/update', data })
  readonly deleteIotProductCategory = (id: EntityId) => this.deleteById('/iot/product-category/delete', id)
  readonly deleteIotProductCategoryList = (ids: EntityId[]) => this.deleteMany('/iot/product-category/delete-list', ids)
  readonly getIotProductCategoryTree = (params?: { keyword?: string }) => this.request.get({ url: '/iot/product-category/tree', params })
  readonly moveIotProductCategory = (data: TreeMoveInput) => this.request.put({ url: '/iot/product-category/move', data })
  readonly changeParentIotProductCategory = (data: TreeParentInput) => this.request.put({ url: '/iot/product-category/change-parent', data })

  readonly getIotDeviceCategoryPage = (params: Record<string, unknown>) => this.request.get({ url: '/iot/device-category/page', params })
  readonly getIotDeviceCategory = (id: EntityId) => this.getById('/iot/device-category/get', id)
  readonly getIotDeviceCategorySimpleList = (params?: Record<string, unknown>) => this.request.get({ url: '/iot/device-category/simple-list', params })
  readonly listIotDeviceCategoryByCondition = (data?: EntityInput) => this.request.post({ url: '/iot/device-category/list-by-condition', data })
  readonly createIotDeviceCategory = (data: EntityInput) => this.request.post({ url: '/iot/device-category/create', data })
  readonly upsertIotDeviceCategory = (data: EntityInput) => this.request.post({ url: '/iot/device-category/upsert', data })
  readonly updateIotDeviceCategory = (data: EntityInput) => this.request.put({ url: '/iot/device-category/update', data })
  readonly deleteIotDeviceCategory = (id: EntityId) => this.deleteById('/iot/device-category/delete', id)
  readonly deleteIotDeviceCategoryList = (ids: EntityId[]) => this.deleteMany('/iot/device-category/delete-list', ids)
  readonly getIotDeviceCategoryTree = (params?: { keyword?: string }) => this.request.get({ url: '/iot/device-category/tree', params })
  readonly moveIotDeviceCategory = (data: TreeMoveInput) => this.request.put({ url: '/iot/device-category/move', data })
  readonly changeParentIotDeviceCategory = (data: TreeParentInput) => this.request.put({ url: '/iot/device-category/change-parent', data })

  readonly getIotDeviceAssembly = (id: EntityId) => this.getById<IotDeviceAssemblyView>('/iot/device/assembly', id)
  readonly applyIotDeviceProduct = (data: IotDeviceProductAssignment) => {
    return this.request.post({ url: '/iot/device/assembly/apply-product', params: { id: data.deviceId }, data })
  }
}
