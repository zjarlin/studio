/**
 * 工单功能包的 HTTP 默认实现。
 *
 * 传输层从容器取（`HOST_REQUEST_CLIENT`），不 import `@zjarlin/http` 单例：
 * 应用壳与独立预览是两个宿主，各自绑一份请求客户端；页面因此完全不用知道
 * 请求是 axios、fetch 还是内存桩。
 */
import { inject, Single } from '@zjarlin/cordis-ext/backend'
import { HOST_REQUEST_CLIENT, type RequestClient } from '@zjarlin/http/contract'
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'
import {
  DeviceCategoryService,
  DeviceDataService,
  EquipmentService,
  MaintenanceTaskService,
  PatrolPlanService,
  PatrolPointService,
  PatrolRouteService,
  PatrolTaskService,
  RepairTaskService,
  WorkOrderService,
  normalizeDeviceCategoryType,
  type CommandResult,
  type CreateMaintenanceTask,
  type DeviceCategoryItem,
  type DeviceCategoryMoveInput,
  type DeviceCategoryQuery,
  type DeviceStatusCount,
  type EquipmentPageQuery,
  type EquipmentVO,
  type MaintenancePlan,
  type MaintenanceTask,
  type PatrolPlanPageQuery,
  type PatrolPlanVO,
  type PatrolPointPageQuery,
  type PatrolPointVO,
  type PatrolRoutePageQuery,
  type PatrolRouteVO,
  type PatrolTaskDetail,
  type PatrolTaskPageQuery,
  type PatrolTaskVO,
  type RepairTaskPageQuery,
  type RepairTaskVO,
  type SendCommandInput,
  type TaskPageQuery,
  type WorkOrderPageQuery,
  type WorkOrderVO
} from './index.ts'

/** 后端可能把 `total` 序列化成字符串（Long），统一收敛成 number。 */
function toPageResult<T>(page: { list?: T[]; total?: number | string } | undefined): PageResult<T> {
  return { list: page?.list ?? [], total: Number(page?.total ?? 0) }
}

@Single(WorkOrderService)
export class HttpWorkOrderService extends WorkOrderService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async getOrderPage(params: WorkOrderPageQuery) {
    return toPageResult(
      await this.request.get<{ list?: WorkOrderVO[]; total?: number | string }>({
        url: '/iot/work-order/page',
        params
      })
    )
  }

  getOrder(id: EntityId) {
    return this.request.get<WorkOrderVO>({ url: '/iot/work-order/get', params: { id } })
  }

  createOrder(data: WorkOrderVO) {
    return this.request.post<unknown>({ url: '/iot/work-order/create', data })
  }
}

@Single(EquipmentService)
export class HttpEquipmentService extends EquipmentService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  /**
   * 各状态设备数量。
   *
   * 首页统计接口不支持按分类过滤；带分类时复用设备分页的「分类 + 状态」筛选，
   * 每个状态只读一条拿总数。这是后端口径限制，不是页面该知道的细节。
   */
  async getStatusCount(params: { categoryId?: EntityId | null } = {}): Promise<DeviceStatusCount> {
    const categoryId = params.categoryId
    if (categoryId === undefined || categoryId === null || categoryId === '') {
      return this.request.get<DeviceStatusCount>({ url: '/iot/home/statusCount' })
    }
    const counts = await Promise.all(
      [undefined, 'ONLINE', 'OFFLINE', 'HEARTBEAT_LOST', 'DATA_ABNORMAL'].map(async (deviceStatus) => {
        const page = await this.request.get<{ total?: number | string }>({
          url: '/iot/device/page',
          params: { categoryId, deviceStatus, pageNo: 1, pageSize: 1 }
        })
        return Number(page.total ?? 0)
      })
    )
    const [total, state1, state2, state3, state4] = counts
    return { total, state0: Math.max(0, total - state1 - state2 - state3 - state4), state1, state2, state3, state4 }
  }

  async getEquipmentPage(params: EquipmentPageQuery) {
    return toPageResult(
      await this.request.get<{ list?: EquipmentVO[]; total?: number | string }>({
        url: '/iot/device/page',
        params
      })
    )
  }

  getSimpleDeviceList() {
    return this.request.get<EquipmentVO[]>({ url: '/iot/device/simple-list' })
  }

  getEquipment(id: EntityId) {
    return this.request.get<EquipmentVO>({ url: '/iot/device/get', params: { id } })
  }

  createEquipment(data: EquipmentVO) {
    return this.request.post<unknown>({ url: '/iot/device/create', data })
  }

  updateEquipment(data: EquipmentVO) {
    return this.request.put<unknown>({ url: '/iot/device/update', data })
  }

  deleteEquipment(id: EntityId) {
    return this.request.delete<boolean | number>({ url: '/iot/device/delete', params: { id } })
  }

  deleteEquipmentList(ids: EntityId[]) {
    return this.request.delete<boolean | number>({ url: '/iot/device/delete-list', params: { ids: ids.join(',') } })
  }

  exportEquipment(params: Record<string, unknown> = {}) {
    return this.request.download<Blob>({ url: '/iot/device/export-excel', params })
  }
}

@Single(DeviceDataService)
export class HttpDeviceDataService extends DeviceDataService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getDeviceData(params: Record<string, unknown>) {
    return this.request.get<unknown>({ url: '/iot/device-data/getByDeviceId', params })
  }

  getDeviceEvent(params: Record<string, unknown>) {
    return this.request.get<unknown>({ url: '/iot/device-event/getByDeviceId', params })
  }

  getDeviceCommand(params: Record<string, unknown>) {
    return this.request.get<unknown>({ url: '/iot/device-command/getByDeviceId', params })
  }

  getDeviceSendCommand(data: SendCommandInput) {
    return this.request.postOriginal({ url: '/iot/device-command/sendCommand', data }) as Promise<CommandResult>
  }

  async getProductData(api: string, params?: Record<string, unknown>) {
    return toPageResult(await this.request.get<{ list?: EquipmentVO[]; total?: number | string }>({ url: api, params }))
  }
}

@Single(DeviceCategoryService)
export class HttpDeviceCategoryService extends DeviceCategoryService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  /**
   * 分类分页目前没有后端 `/page` 端点：读全量树再本地过滤。
   * 过滤条件与旧实现逐条对齐（名称包含、状态、类型、创建时间区间）。
   */
  async getDeviceCategoryPage(params?: DeviceCategoryQuery) {
    const list = await this.getDeviceCategorySimpleList()
    if (!params) return list
    return list.filter((item) => {
      if (params.name && !String(item.name || '').includes(String(params.name))) return false
      if (params.status !== '' && params.status !== undefined && params.status !== null) {
        if (String(item.status) !== String(params.status)) return false
      }
      if (params.type && normalizeDeviceCategoryType(item.type) !== normalizeDeviceCategoryType(params.type)) {
        return false
      }
      if (Array.isArray(params.createTime) && params.createTime.length === 2) {
        const createTime = Number((item as { createTime?: unknown }).createTime)
        const startTime = new Date(params.createTime[0] as string).getTime()
        const endTime = new Date(params.createTime[1] as string).getTime()
        if (!Number.isNaN(createTime) && (createTime < startTime || createTime > endTime)) return false
      }
      return true
    })
  }

  async getDeviceCategoryList(params?: DeviceCategoryQuery) {
    try {
      return await this.request.get<DeviceCategoryItem[]>({ url: '/iot/device-category/simple-list', params })
    } catch {
      return this.request.get<DeviceCategoryItem[]>({ url: '/iot/device-category/getDeviCecategoryList', params })
    }
  }

  async getDeviceCategoryTree(params?: { keyword?: string }) {
    try {
      return await this.request.get<DeviceCategoryItem[]>({ url: '/iot/device-category/tree', params })
    } catch {
      return this.request.get<DeviceCategoryItem[]>({ url: '/iot/device-category/tree-list', params })
    }
  }

  async getDeviceCategorySimpleList() {
    try {
      return await this.request.get<DeviceCategoryItem[]>({ url: '/iot/device-category/simple-list' })
    } catch {
      return this.request.get<DeviceCategoryItem[]>({ url: '/iot/device-category/getDeviCecategoryList' })
    }
  }

  getDeviceCategory(id: EntityId) {
    return this.request.get<DeviceCategoryItem>({ url: '/iot/device-category/get', params: { id } })
  }

  createDeviceCategory(data: Partial<DeviceCategoryItem>) {
    return this.request.post<unknown>({ url: '/iot/device-category/create', data })
  }

  updateDeviceCategory(data: Partial<DeviceCategoryItem>) {
    return this.request.put<unknown>({ url: '/iot/device-category/update', data })
  }

  moveDeviceCategory(data: DeviceCategoryMoveInput) {
    return this.request.put<unknown>({ url: '/iot/device-category/move', data })
  }

  deleteDeviceCategory(id: EntityId) {
    return this.request.delete<unknown>({ url: '/iot/device-category/delete', params: { id } })
  }

  deleteDeviceCategoryList(ids: EntityId[]) {
    return this.request.delete<unknown>({ url: '/iot/device-category/delete-list', params: { ids: ids.join(',') } })
  }

  exportDeviceCategory(params: Record<string, unknown> = {}) {
    return this.request.download<Blob>({ url: '/iot/device-category/export-excel', params })
  }

  getDeviceClassBreadcrumb(id: EntityId) {
    return this.request.get<DeviceCategoryItem[]>({ url: '/iot/device-category/breadcrumb', params: { nodeId: id } })
  }
}

@Single(PatrolPointService)
export class HttpPatrolPointService extends PatrolPointService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async getPointPage(params: PatrolPointPageQuery) {
    return toPageResult(
      await this.request.get<{ list?: PatrolPointVO[]; total?: number | string }>({
        url: '/iot/patrol-point/page',
        params
      })
    )
  }

  getPoint(id: EntityId) {
    return this.request.get<PatrolPointVO>({ url: '/iot/patrol-point/get', params: { id } })
  }

  createPoint(data: PatrolPointVO) {
    return this.request.post<unknown>({ url: '/iot/patrol-point/create', data })
  }

  updatePoint(data: PatrolPointVO) {
    return this.request.put<unknown>({ url: '/iot/patrol-point/update', data })
  }

  deletePoint(id: EntityId) {
    return this.request.delete<unknown>({ url: '/iot/patrol-point/delete', params: { id } })
  }

  deletePointList(ids: EntityId[]) {
    return this.request.delete<unknown>({ url: '/iot/patrol-point/delete-list', params: { ids: ids.join(',') } })
  }

  getPointAll() {
    return this.request.get<PatrolPointVO[]>({ url: '/iot/patrol-point/list-all' })
  }
}

@Single(PatrolRouteService)
export class HttpPatrolRouteService extends PatrolRouteService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async getLinePage(params: PatrolRoutePageQuery) {
    return toPageResult(
      await this.request.get<{ list?: PatrolRouteVO[]; total?: number | string }>({
        url: '/iot/patrol-route/page',
        params
      })
    )
  }

  getLineList() {
    return this.request.get<PatrolRouteVO[]>({ url: '/iot/patrol-route/simple-list' })
  }

  getLine(id: EntityId) {
    return this.request.get<PatrolRouteVO>({ url: '/iot/patrol-route/get', params: { id } })
  }

  createLine(data: PatrolRouteVO) {
    return this.request.post<unknown>({ url: '/iot/patrol-route/create', data })
  }

  updateLine(data: PatrolRouteVO) {
    return this.request.put<unknown>({ url: '/iot/patrol-route/update', data })
  }

  deleteLine(id: EntityId) {
    return this.request.delete<unknown>({ url: '/iot/patrol-route/delete', params: { id } })
  }

  deleteLineList(ids: EntityId[]) {
    return this.request.delete<unknown>({ url: '/iot/patrol-route/delete-list', params: { ids: ids.join(',') } })
  }

  async getPoints(id: EntityId) {
    const route = await this.getLine(id)
    return route?.routePoints ?? []
  }

  updatePoints(data: { routeId: EntityId; pointIds: EntityId[] }) {
    return this.request.put<unknown>({
      url: '/iot/patrol-route/update',
      data: { id: data.routeId, routePointIds: data.pointIds }
    })
  }
}

@Single(PatrolPlanService)
export class HttpPatrolPlanService extends PatrolPlanService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async getPlanPage(params: PatrolPlanPageQuery) {
    return toPageResult(
      await this.request.get<{ list?: PatrolPlanVO[]; total?: number | string }>({
        url: '/iot/patrol-plan/page',
        params
      })
    )
  }

  getPlan(id: EntityId) {
    return this.request.get<PatrolPlanVO>({ url: '/iot/patrol-plan/get', params: { id } })
  }

  createPlan(data: PatrolPlanVO) {
    return this.request.post<unknown>({ url: '/iot/patrol-plan/create', data })
  }

  updatePlan(data: PatrolPlanVO) {
    return this.request.put<unknown>({ url: '/iot/patrol-plan/update', data })
  }

  deletePlan(id: EntityId) {
    return this.request.delete<unknown>({ url: '/iot/patrol-plan/delete', params: { id } })
  }

  deletePlanList(ids: EntityId[]) {
    return this.request.delete<unknown>({ url: '/iot/patrol-plan/delete-list', params: { ids: ids.join(',') } })
  }
}

@Single(PatrolTaskService)
export class HttpPatrolTaskService extends PatrolTaskService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async getTaskPage(params: PatrolTaskPageQuery) {
    return toPageResult(
      await this.request.get<{ list?: PatrolTaskVO[]; total?: number | string }>({
        url: '/iot/patrol-task/page',
        params
      })
    )
  }

  getTask(id: EntityId) {
    return this.request.get<PatrolTaskVO>({ url: '/iot/patrol-task/get', params: { id } })
  }

  createTask(data: PatrolTaskVO) {
    return this.request.post<unknown>({ url: '/iot/patrol-task/create', data })
  }

  updateTask(data: PatrolTaskVO) {
    return this.request.put<unknown>({ url: '/iot/patrol-task/update', data })
  }

  deleteTask(id: EntityId) {
    return this.request.delete<unknown>({ url: '/iot/patrol-task/delete', params: { id } })
  }

  deleteTaskList(ids: EntityId[]) {
    return this.request.delete<unknown>({ url: '/iot/patrol-task/delete-list', params: { ids: ids.join(',') } })
  }

  getTaskDetail(id: string) {
    return this.request.get<PatrolTaskDetail>({ url: '/iot/patrol-task/detail', params: { id } })
  }
}

@Single(RepairTaskService)
export class HttpRepairTaskService extends RepairTaskService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  async getRepairPage(params: RepairTaskPageQuery) {
    return toPageResult(
      await this.request.get<{ list?: RepairTaskVO[]; total?: number | string }>({
        url: '/iot-repair-task/page',
        params
      })
    )
  }

  getRepair(id: EntityId) {
    return this.request.get<RepairTaskVO>({ url: '/iot-repair-task/get', params: { id } })
  }

  createRepair(data: RepairTaskVO) {
    return this.request.post<unknown>({ url: '/iot-repair-task/create', data })
  }

  updateRepair(data: RepairTaskVO) {
    return this.request.put<unknown>({ url: '/iot-repair-task/update', data })
  }

  deleteRepair(id: EntityId) {
    return this.request.delete<unknown>({ url: '/iot-repair-task/delete', params: { id } })
  }

  deleteRepairList(ids: EntityId[]) {
    return this.request.delete<unknown>({ url: '/iot-repair-task/delete-list', params: { ids: ids.join(',') } })
  }
}

@Single(MaintenanceTaskService)
export class HttpMaintenanceTaskService extends MaintenanceTaskService {
  constructor(@inject(HOST_REQUEST_CLIENT) private readonly request: RequestClient) {
    super()
  }

  getTask(id: string) {
    return this.request.get<MaintenanceTask>({ url: '/iot/maintenance-task/detail', params: { id } })
  }

  async getTaskPage(params: TaskPageQuery) {
    return toPageResult(
      await this.request.get<{ list?: MaintenanceTask[]; total?: number | string }>({
        url: '/iot/maintenance-task/view-page',
        params
      })
    )
  }

  async getHistory(params: { id: string; pageNo: number; pageSize: number }) {
    return toPageResult(
      await this.request.get<{ list?: MaintenanceTask[]; total?: number | string }>({
        url: '/iot/maintenance-task/history-page',
        params
      })
    )
  }

  createTask(data: CreateMaintenanceTask) {
    return this.request.post<{ id: string }>({ url: '/iot/maintenance-task/create', data })
  }

  deleteTask(id: string) {
    return this.request.delete<boolean>({ url: '/iot/maintenance-task/delete', params: { id } })
  }

  deleteTasks(ids: string[]) {
    return this.request.delete<boolean>({ url: '/iot/maintenance-task/delete-list', params: { ids: ids.join(',') } })
  }

  getPlans() {
    return this.request.get<MaintenancePlan[]>({ url: '/iot/maintenance-plan/simple-list' })
  }
}
