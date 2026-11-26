/**
 * 工单功能包（维修 / 保养 / 巡检 / 抄表）对外契约。
 *
 * 这里回答两个问题：「工单域的对象长什么样」与「页面能向它要什么」。
 * 页面只从这里取类型、常量与 token；HTTP 实现在 `shared/api.ts`，换数据源
 * （演示数据、sidecar、测试桩）只换 provider，页面一行不改。
 *
 * 本包是历史资产：后端模块已退役、菜单入口已停用，但页面仍参与宿主装配与
 * 将来重建，所以类型不能退回页面里各写一份——那会让重建时又多出三份互相漂移的契约。
 */
import type { EntityId, PageResult } from '@zjarlin/ui-foundation/types'

export type { EntityId, PageResult }

// ---------------------------------------------------------------------------
// 工单（通用工单表，维修/保养/巡检四组页面复用同一组端点）
// ---------------------------------------------------------------------------

/** 工单条目：后端按 `type` 区分业务线，字段比具体业务线更宽，未知字段原样保留。 */
export interface WorkOrderVO {
  id?: EntityId
  orderNo?: string
  title?: string
  type?: number | string
  orderCategory?: string
  deviceId?: EntityId
  deviceName?: string
  handlerId?: EntityId
  handlerName?: string
  handlerMobile?: string
  status?: number | string
  content?: string
  remark?: string
  createTime?: string
  updateTime?: string
  [key: string]: unknown
}

export interface WorkOrderPageQuery {
  pageNo: number
  pageSize: number
  type?: number | string
  orderNo?: string
  deviceName?: string
  orderCategory?: string
  createTime?: unknown[]
  [key: string]: unknown
}

export abstract class WorkOrderService {
  abstract getOrderPage(params: WorkOrderPageQuery): Promise<PageResult<WorkOrderVO>>
  abstract getOrder(id: EntityId): Promise<WorkOrderVO>
  abstract createOrder(data: WorkOrderVO): Promise<unknown>
}

// ---------------------------------------------------------------------------
// 设备（抄表页的「设备卡片」与维修表单的设备下拉）
// ---------------------------------------------------------------------------

/** 设备各状态数量：`state0` 是「未激活」，与首页统计口径一致。 */
export interface DeviceStatusCount {
  total: number
  state0: number
  state1: number
  state2: number
  state3: number
  state4: number
}

export interface EquipmentVO {
  id?: EntityId
  deviceName?: string
  deviceKey?: string
  categoryId?: EntityId
  deviceFamily?: string
  productId?: EntityId
  keepaliveTime?: number | string
  enableStatus?: number | string
  deviceStatus?: string
  [key: string]: unknown
}

export interface EquipmentPageQuery {
  pageNo?: number
  pageSize?: number
  categoryId?: EntityId | null
  deviceStatus?: string
  deviceType?: number | string
  deviceName?: string
  [key: string]: unknown
}

export abstract class EquipmentService {
  abstract getStatusCount(params?: { categoryId?: EntityId | null }): Promise<DeviceStatusCount>
  abstract getEquipmentPage(params: EquipmentPageQuery): Promise<PageResult<EquipmentVO>>
  abstract getSimpleDeviceList(): Promise<EquipmentVO[]>
  abstract getEquipment(id: EntityId): Promise<EquipmentVO>
  abstract createEquipment(data: EquipmentVO): Promise<unknown>
  abstract updateEquipment(data: EquipmentVO): Promise<unknown>
  abstract deleteEquipment(id: EntityId): Promise<boolean | number>
  abstract deleteEquipmentList(ids: EntityId[]): Promise<boolean | number>
  abstract exportEquipment(params?: Record<string, unknown>): Promise<Blob>
}

// ---------------------------------------------------------------------------
// 设备实时数据与指令下发
// ---------------------------------------------------------------------------

/** 指令下发结果：`upload` 之外的写接口会带上业务信封，失败原因在 `msg` 里。 */
export interface CommandResult {
  code: number
  msg?: string
  data?: unknown
}

export interface SendCommandInput {
  deviceId: EntityId | ''
  serviceKey: string
  password: string
}

export abstract class DeviceDataService {
  abstract getDeviceData(params: Record<string, unknown>): Promise<unknown>
  abstract getDeviceEvent(params: Record<string, unknown>): Promise<unknown>
  abstract getDeviceCommand(params: Record<string, unknown>): Promise<unknown>
  /** 分合闸等写入型指令：返回后端原始信封，页面按 `code` 判断成败。 */
  abstract getDeviceSendCommand(data: SendCommandInput): Promise<CommandResult>
  /** 通用「按后端接口地址取数据」选择器数据源（产品下拉等）。 */
  abstract getProductData(api: string, params?: Record<string, unknown>): Promise<PageResult<EquipmentVO>>
}

// ---------------------------------------------------------------------------
// 设备分类
// ---------------------------------------------------------------------------

export interface DeviceCategoryItem {
  id: EntityId
  name: string
  parentId?: EntityId | null
  type?: string | null
  status?: number
  description?: string | null
  children?: DeviceCategoryItem[]
}

export interface DeviceCategoryQuery {
  name?: string
  status?: number | string
  type?: string
  createTime?: unknown[]
  [key: string]: unknown
}

export interface DeviceCategoryMoveInput {
  sourceId: EntityId
  targetId: EntityId
  dropType: string
}

/** 分类类型下拉：`FOLDER` 只是分组，`BRAND` 才是设备品牌。 */
export const DEVICE_CATEGORY_TYPE_OPTIONS = [
  { label: '文件夹', value: 'FOLDER' },
  { label: '品牌', value: 'BRAND' }
] as const

/** 后端历史数据把类型存成对象/枚举/字符串三种形态，统一收敛成类型码。 */
export const normalizeDeviceCategoryType = (type?: unknown): string => {
  const rawType = (type as { code?: unknown; value?: unknown; name?: unknown })?.code
    ?? (type as { value?: unknown })?.value
    ?? (type as { name?: unknown })?.name
    ?? type
  const normalizedType = String(rawType || '').trim()
  return normalizedType || 'FOLDER'
}

export const getDeviceCategoryTypeLabel = (type?: unknown): string => {
  const normalizedType = normalizeDeviceCategoryType(type)
  return DEVICE_CATEGORY_TYPE_OPTIONS.find((item) => item.value === normalizedType)?.label || '文件夹'
}

/** 旧版「设备类别」下拉项：`value` 是历史 family 键，`categoryId` 是解析后的分类编号。 */
export interface LegacyDeviceCategoryOption {
  label: string
  value: string
  categoryId?: EntityId
}

export abstract class DeviceCategoryService {
  abstract getDeviceCategoryPage(params?: DeviceCategoryQuery): Promise<DeviceCategoryItem[]>
  abstract getDeviceCategoryList(params?: DeviceCategoryQuery): Promise<DeviceCategoryItem[]>
  abstract getDeviceCategoryTree(params?: { keyword?: string }): Promise<DeviceCategoryItem[]>
  abstract getDeviceCategorySimpleList(): Promise<DeviceCategoryItem[]>
  abstract getDeviceCategory(id: EntityId): Promise<DeviceCategoryItem>
  abstract createDeviceCategory(data: Partial<DeviceCategoryItem>): Promise<unknown>
  abstract updateDeviceCategory(data: Partial<DeviceCategoryItem>): Promise<unknown>
  abstract moveDeviceCategory(data: DeviceCategoryMoveInput): Promise<unknown>
  abstract deleteDeviceCategory(id: EntityId): Promise<unknown>
  abstract deleteDeviceCategoryList(ids: EntityId[]): Promise<unknown>
  abstract exportDeviceCategory(params?: Record<string, unknown>): Promise<Blob>
  abstract getDeviceClassBreadcrumb(id: EntityId): Promise<DeviceCategoryItem[]>
}

// ---------------------------------------------------------------------------
// 巡检点位
// ---------------------------------------------------------------------------

export interface PatrolPointVO {
  id?: EntityId
  pointName?: string
  pointNo?: string
  pointType?: string | number
  locationName?: string
  remark?: string
  [key: string]: unknown
}

export interface PatrolPointPageQuery {
  pageNo: number
  pageSize: number
  pointNo?: string
  pointName?: string
  pointType?: string | number
  [key: string]: unknown
}

export abstract class PatrolPointService {
  abstract getPointPage(params: PatrolPointPageQuery): Promise<PageResult<PatrolPointVO>>
  abstract getPoint(id: EntityId): Promise<PatrolPointVO>
  abstract createPoint(data: PatrolPointVO): Promise<unknown>
  abstract updatePoint(data: PatrolPointVO): Promise<unknown>
  abstract deletePoint(id: EntityId): Promise<unknown>
  abstract deletePointList(ids: EntityId[]): Promise<unknown>
  abstract getPointAll(): Promise<PatrolPointVO[]>
}

// ---------------------------------------------------------------------------
// 巡检路线
// ---------------------------------------------------------------------------

export interface PatrolRouteVO {
  id?: EntityId
  routeNo?: string
  routeName?: string
  remark?: string
  routePointIds?: EntityId[]
  routePoints?: PatrolPointVO[]
  [key: string]: unknown
}

export interface PatrolRoutePageQuery {
  pageNo: number
  pageSize: number
  routeNo?: string
  routeName?: string
  createTime?: unknown[]
  [key: string]: unknown
}

export abstract class PatrolRouteService {
  abstract getLinePage(params: PatrolRoutePageQuery): Promise<PageResult<PatrolRouteVO>>
  abstract getLineList(): Promise<PatrolRouteVO[]>
  abstract getLine(id: EntityId): Promise<PatrolRouteVO>
  abstract createLine(data: PatrolRouteVO): Promise<unknown>
  abstract updateLine(data: PatrolRouteVO): Promise<unknown>
  abstract deleteLine(id: EntityId): Promise<unknown>
  abstract deleteLineList(ids: EntityId[]): Promise<unknown>
  /** 路线点位是路线实体的 `routePointIds` 关联字段，读取走路线详情，不维护第二套端点。 */
  abstract getPoints(id: EntityId): Promise<PatrolPointVO[]>
  /** 写操作同样走路线 CRUD 的 `routePointIds`，后端按关联关系整体替换。 */
  abstract updatePoints(data: { routeId: EntityId; pointIds: EntityId[] }): Promise<unknown>
}

// ---------------------------------------------------------------------------
// 巡检计划
// ---------------------------------------------------------------------------

export interface PatrolPlanVO {
  id?: EntityId
  planName?: string
  routeId?: EntityId
  startDate?: string
  endDate?: string
  startTime?: string
  endTime?: string
  cycleType?: string | number
  status?: number
  handlerId?: EntityId
  handlerName?: string
  handlerMobile?: string
  [key: string]: unknown
}

export interface PatrolPlanPageQuery {
  pageNo: number
  pageSize: number
  planName?: string
  status?: number | string
  [key: string]: unknown
}

export abstract class PatrolPlanService {
  abstract getPlanPage(params: PatrolPlanPageQuery): Promise<PageResult<PatrolPlanVO>>
  abstract getPlan(id: EntityId): Promise<PatrolPlanVO>
  abstract createPlan(data: PatrolPlanVO): Promise<unknown>
  abstract updatePlan(data: PatrolPlanVO): Promise<unknown>
  abstract deletePlan(id: EntityId): Promise<unknown>
  abstract deletePlanList(ids: EntityId[]): Promise<unknown>
}

// ---------------------------------------------------------------------------
// 巡检任务
// ---------------------------------------------------------------------------

export interface PatrolTaskVO {
  id?: EntityId
  orderNo?: string
  planName?: string
  routeName?: string
  createTime?: string
  routeNo?: string
  status?: number | string
  [key: string]: unknown
}

export interface PatrolTaskPageQuery {
  pageNo: number
  pageSize: number
  routeNo?: string
  routeName?: string
  createTime?: unknown[]
  [key: string]: unknown
}

/** 巡检任务详情：任务编号保持字符串，兼容数据库 Long 编号。 */
export interface PatrolTaskDetail {
  id: string
  orderNo: string | null
  planName: string | null
  routeName: string | null
  createTime: string
  planTime: string | null
  deadlineTime: string | null
  handleTime: string | null
  handlerName: string | null
  handlerMobile: string | null
  statusName: string | null
  workOrderStatus: string | null
  handleContent: string | null
  points: Array<{ id: string; pointName: string; pointNo: string | null; locationName: string }>
}

export abstract class PatrolTaskService {
  abstract getTaskPage(params: PatrolTaskPageQuery): Promise<PageResult<PatrolTaskVO>>
  abstract getTask(id: EntityId): Promise<PatrolTaskVO>
  abstract createTask(data: PatrolTaskVO): Promise<unknown>
  abstract updateTask(data: PatrolTaskVO): Promise<unknown>
  abstract deleteTask(id: EntityId): Promise<unknown>
  abstract deleteTaskList(ids: EntityId[]): Promise<unknown>
  abstract getTaskDetail(id: string): Promise<PatrolTaskDetail>
}

// ---------------------------------------------------------------------------
// 维修任务
// ---------------------------------------------------------------------------

export interface RepairTaskVO {
  id?: EntityId
  type?: number
  deviceId?: EntityId
  deviceName?: string
  faultType?: string
  faultDescription?: string
  deadlineTime?: string
  deviceImage?: string
  handlerId?: EntityId
  handlerName?: string
  handlerMobile?: string
  status?: number | string
  [key: string]: unknown
}

export interface RepairTaskPageQuery {
  pageNo: number
  pageSize: number
  [key: string]: unknown
}

export abstract class RepairTaskService {
  abstract getRepairPage(params: RepairTaskPageQuery): Promise<PageResult<RepairTaskVO>>
  abstract getRepair(id: EntityId): Promise<RepairTaskVO>
  abstract createRepair(data: RepairTaskVO): Promise<unknown>
  abstract updateRepair(data: RepairTaskVO): Promise<unknown>
  abstract deleteRepair(id: EntityId): Promise<unknown>
  abstract deleteRepairList(ids: EntityId[]): Promise<unknown>
}

// ---------------------------------------------------------------------------
// 保养任务（/iot/maintenance-*）
// ---------------------------------------------------------------------------

export interface MaintenanceTask {
  id: string
  maintenancePlanId: string | null
  orderNo: string | null
  planName: string | null
  deviceName: string | null
  deviceLocation: string | null
  createTime: string
  plannedTime: string
  overdueTime: string
  completeTime: string | null
  handlerName: string | null
  handlerMobile: string | null
  workOrderStatus: string | null
  statusName: string | null
  maintenanceResult: string | null
  images: string[]
  itemChecklist: string[]
  tools: string | null
  standard: string | null
  notice: string | null
  version: number
}

export interface MaintenancePlan {
  id: string
  maintenanceType?: string
  device?: { name?: string }
  handlerName?: string
  handlerMobile?: string
  itemChecklist?: string[]
  tools?: string
  standard?: string
  notice?: string
}

export interface CreateMaintenanceTask {
  maintenancePlanId: string
  handlerName: string
  handlerMobile: string
  plannedTime: string
  overdueTime: string
  itemChecklist: string[]
  tools: string
  standard: string
  notice: string
}

export interface TaskPageQuery {
  keyword?: string
  taskStatus?: string
  pageNo: number
  pageSize: number
}

export abstract class MaintenanceTaskService {
  abstract getTask(id: string): Promise<MaintenanceTask>
  abstract getTaskPage(params: TaskPageQuery): Promise<PageResult<MaintenanceTask>>
  abstract getHistory(params: { id: string; pageNo: number; pageSize: number }): Promise<PageResult<MaintenanceTask>>
  abstract createTask(data: CreateMaintenanceTask): Promise<{ id: string }>
  abstract deleteTask(id: string): Promise<boolean>
  abstract deleteTasks(ids: string[]): Promise<boolean>
  abstract getPlans(): Promise<MaintenancePlan[]>
}

// ---------------------------------------------------------------------------
// 保养任务列表的纯函数与路由常量（页面与卡片共用，不进服务实现）
// ---------------------------------------------------------------------------

export const taskDetailPath = '/maintenance/tasks/detail'
export const taskListPath = '/Maintenance/taskList/index'

export const statusOptions = [
  { value: '0', label: '待处理' },
  { value: '1', label: '处理中' },
  { value: '2', label: '已完成' },
  { value: '3', label: '已逾期' },
  { value: '4', label: '已取消' }
]

export const statusType = (
  status: string | null
): 'primary' | 'success' | 'warning' | 'danger' | 'info' =>
  (({ '0': 'warning', '1': 'primary', '2': 'success', '3': 'danger', '4': 'info' }) as const)[
    status ?? ''
  ] ?? 'info'
