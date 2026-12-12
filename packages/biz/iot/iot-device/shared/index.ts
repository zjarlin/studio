import type { EntityId, EntityInput, PageResult as CorePageResult } from '@zjarlin/grm-db-core'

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

export type { EntityId, EntityInput }

/** 设备分类表单 = 契约里可写的列（名称 / 命名空间 / 排序值）。 */
export interface CategoryFormModel {
  id?: EntityId
  name: string
  namespace?: string
  sort?: number
}

export interface EntityRecord extends EntityInput {
  id: EntityId
}

/** 分页响应：形状与平台契约同一份，默认泛型收窄成「任意记录」。 */
export type PageResult<T extends EntityRecord = EntityRecord> = CorePageResult<T>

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

/**
 * 树形侧栏的一行：产品 / 设备分类树在前端只用到 id、name 与子节点。
 *
 * 与后端 `TreeNode` 的区别是「可选 children」：前端把叶子节点的 `children` 当作
 * 未加载而不是空数组，避免树组件画出一个空展开箭头。
 */
export interface AssetTreeRow {
  id: string
  name: string
  children?: AssetTreeRow[]
}

/** 资产工作台的三种形态：只读、新建、编辑。 */
export type WorkspaceMode = 'view' | 'create' | 'update'

/** 关联选择器里的候选（分类 / 分组等）：只要 id 与展示名。 */
export interface RelationOption {
  id: EntityId
  name?: string
}

/** 设备表单的分类关联：提交 `categoryIds`，回显 `categories` 对象列表。 */
export interface DeviceRelationFormValues {
  categoryIds?: EntityId[]
  categories?: RelationOption[]
}

/**
 * 设备表单模型。
 *
 * 设备字段本身是开放的（后端按元数据校验），表单额外携带的是「分类关联」这两种表达：
 * 平铺 ID 用于提交，对象列表用于回显。
 *
 * 开放字段写 `Record<string, any>` 而不是 `EntityInput`（`Record<string, unknown>`）：
 * 这些字段直接绑在 `v-model` 上，`unknown` 会让模板里每个静态字段都要求一次收窄，
 * 而表单本来就不知道后端会给哪些字段。`EntityInput` 是平台契约，表单模型不是它。
 */
export type IotDeviceFormData = Record<string, any> & DeviceRelationFormValues

/** 产品表单的分类关联：产品只有一个所属分类，提交 `categoryId`。 */
export interface ProductRelationFormValues {
  categoryId?: EntityId
  category?: RelationOption
}

export type IotProductFormData = Record<string, any> & ProductRelationFormValues

export const IOT_DEVICE_SERVICE = "iot.device.service" as const

/** 产品与设备服务的运行时 token。 */
export const IOT_DEVICE_SERVICE_TOKEN = Symbol.for(
  IOT_DEVICE_SERVICE,
) as ServiceToken<IotDeviceService>

/** 采集服务的运行时 token。 */
export const ACQUISITION_TOKEN = Symbol.for(
  ACQUISITION,
) as ServiceToken<AcquisitionService>

export * from './assembly.ts'
