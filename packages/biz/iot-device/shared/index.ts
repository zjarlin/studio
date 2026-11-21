export type ServiceToken<T> = symbol & { readonly __serviceType?: T }

export const PLC_DATA_TYPES = [
  "bool", "byte", "int16", "uint16", "int32", "uint32", "int64", "uint64",
  "float", "double", "string", "bytes",
] as const

export type PlcDataType = (typeof PLC_DATA_TYPES)[number]
export type PlcScalar = boolean | number | bigint | string | Uint8Array
export type PlcQuality = "good" | "uncertain" | "bad"

export interface PlcSample<T = PlcScalar | readonly PlcScalar[]> {
  readonly tagId?: string
  readonly address: string
  readonly dataType: PlcDataType
  readonly value: T | undefined
  readonly quality: PlcQuality
  readonly timestamp: string
  readonly sourceTimestamp?: string
  readonly error?: { readonly code: string; readonly message: string; readonly detail?: unknown }
}

export interface PointRef {
  readonly deviceId: string
  readonly tagId: string
}

export interface AcquisitionService {
  readPoint(point: PointRef): Promise<PlcSample>
}

export const ACQUISITION = "iot.acquisition" as const

export type EntityId = string | number
export type EntityInput = Record<string, any>

export interface EntityRecord extends EntityInput {
  id: EntityId
}

export interface PageResult<T extends EntityRecord = EntityRecord> {
  list: T[]
  total: number
}

export interface TreeNode extends EntityRecord {
  children: TreeNode[]
}

export interface TreeMoveInput {
  sourceId: EntityId
  targetId: EntityId
  dropType: "before" | "after" | "inner"
}

export interface TreeParentInput {
  nodeId: EntityId
  parentId?: EntityId | null
}

export type CategoryKind = "product" | "device"

export interface CategorySource {
  kind: CategoryKind
  label: string
  hasSort: boolean
  tree(): Promise<TreeNode[]>
  load(id: EntityId): Promise<EntityRecord>
  create(input: EntityInput): Promise<EntityRecord>
  update(input: EntityInput): Promise<unknown>
  remove(id: EntityId): Promise<unknown>
  removeMany(ids: EntityId[]): Promise<unknown>
  move(input: TreeMoveInput): Promise<unknown>
  changeParent(input: TreeParentInput): Promise<unknown>
}

export interface IotDeviceRequestOptions {
  readonly url: string
  readonly params?: Readonly<Record<string, unknown>> | object
  readonly data?: unknown
}

export interface IotDeviceTransport {
  get<T = any>(options: IotDeviceRequestOptions): Promise<T>
  post<T = any>(options: IotDeviceRequestOptions): Promise<T>
  put<T = any>(options: IotDeviceRequestOptions): Promise<T>
  delete<T = any>(options: IotDeviceRequestOptions): Promise<T>
}

export interface IotDeviceAssemblyView {
  revision: string
}

export interface IotDeviceProductAssignment extends EntityInput {
  deviceId: EntityId
  productId: EntityId
  expectedRevision: string
}

export interface IotDeviceService {
  getIotProductPage(params: Record<string, unknown>): Promise<PageResult>
  getIotProduct(id: EntityId): Promise<EntityRecord>
  getIotProductSimpleList(params?: Record<string, unknown>): Promise<EntityRecord[]>
  listIotProductByCondition(data?: EntityInput): Promise<EntityRecord[]>
  createIotProduct(data: EntityInput): Promise<EntityRecord>
  upsertIotProduct(data: EntityInput): Promise<EntityRecord>
  updateIotProduct(data: EntityInput): Promise<number>
  deleteIotProduct(id: EntityId): Promise<boolean>
  deleteIotProductList(ids: EntityId[]): Promise<boolean>

  getIotDevicePage(params: Record<string, unknown>): Promise<PageResult>
  getIotDevice(id: EntityId): Promise<EntityRecord>
  getIotDeviceSimpleList(params?: Record<string, unknown>): Promise<EntityRecord[]>
  listIotDeviceByCondition(data?: EntityInput): Promise<EntityRecord[]>
  createIotDevice(data: EntityInput): Promise<EntityRecord>
  upsertIotDevice(data: EntityInput): Promise<EntityRecord>
  updateIotDevice(data: EntityInput): Promise<number>
  deleteIotDevice(id: EntityId): Promise<boolean>
  deleteIotDeviceList(ids: EntityId[]): Promise<boolean>

  getIotProductCategoryPage(params: Record<string, unknown>): Promise<PageResult>
  getIotProductCategory(id: EntityId): Promise<EntityRecord>
  getIotProductCategorySimpleList(params?: Record<string, unknown>): Promise<EntityRecord[]>
  listIotProductCategoryByCondition(data?: EntityInput): Promise<EntityRecord[]>
  createIotProductCategory(data: EntityInput): Promise<EntityRecord>
  upsertIotProductCategory(data: EntityInput): Promise<EntityRecord>
  updateIotProductCategory(data: EntityInput): Promise<number>
  deleteIotProductCategory(id: EntityId): Promise<boolean>
  deleteIotProductCategoryList(ids: EntityId[]): Promise<boolean>
  getIotProductCategoryTree(params?: { keyword?: string }): Promise<TreeNode[]>
  moveIotProductCategory(data: TreeMoveInput): Promise<boolean>
  changeParentIotProductCategory(data: TreeParentInput): Promise<boolean>

  getIotDeviceCategoryPage(params: Record<string, unknown>): Promise<PageResult>
  getIotDeviceCategory(id: EntityId): Promise<EntityRecord>
  getIotDeviceCategorySimpleList(params?: Record<string, unknown>): Promise<EntityRecord[]>
  listIotDeviceCategoryByCondition(data?: EntityInput): Promise<EntityRecord[]>
  createIotDeviceCategory(data: EntityInput): Promise<EntityRecord>
  upsertIotDeviceCategory(data: EntityInput): Promise<EntityRecord>
  updateIotDeviceCategory(data: EntityInput): Promise<number>
  deleteIotDeviceCategory(id: EntityId): Promise<boolean>
  deleteIotDeviceCategoryList(ids: EntityId[]): Promise<boolean>
  getIotDeviceCategoryTree(params?: { keyword?: string }): Promise<TreeNode[]>
  moveIotDeviceCategory(data: TreeMoveInput): Promise<boolean>
  changeParentIotDeviceCategory(data: TreeParentInput): Promise<boolean>

  getIotDeviceAssembly(id: EntityId): Promise<IotDeviceAssemblyView>
  applyIotDeviceProduct(data: IotDeviceProductAssignment): Promise<unknown>
}

export const IOT_DEVICE_SERVICE = "iot.device.service" as const

/** 产品与设备服务的运行时 token。 */
export const IOT_DEVICE_SERVICE_TOKEN = Symbol.for(
  IOT_DEVICE_SERVICE,
) as ServiceToken<IotDeviceService>

/** 采集服务的运行时 token。 */
export const ACQUISITION_TOKEN = Symbol.for(
  ACQUISITION,
) as ServiceToken<AcquisitionService>
