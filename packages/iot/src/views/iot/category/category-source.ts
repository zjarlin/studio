// 产品分类 / 设备分类共用一套维护界面：两者的数据形状、树接口与动作完全对应，
// 差别只有接口前缀、文案、以及产品分类多一个排序字段。
// 这里把差异收成一份描述，界面组件按 kind 取用，不再各写一份页面与表单。
import * as IotProductCategoryApi from '@iot/views/generated/IotProductCategory/IotProductCategoryApi'
import * as IotDeviceCategoryApi from '@iot/views/generated/IotDeviceCategory/IotDeviceCategoryApi'

export type CategoryKind = 'product' | 'device'
export type EntityId = string | number

export interface CategoryNode {
  id: EntityId
  name?: string
  sort?: number | null
  children?: CategoryNode[]
}

export interface CategorySource {
  kind: CategoryKind
  /** 「产品分类」/「设备分类」：标题、按钮、校验提示都由它拼，避免三处文案各写一遍。 */
  label: string
  /** 产品分类有排序值；设备分类的元数据里 sortProperty=null，界面不给这个字段。 */
  hasSort: boolean
  tree: () => Promise<CategoryNode[]>
  load: (id: EntityId) => Promise<Record<string, any>>
  create: (input: Record<string, any>) => Promise<Record<string, any>>
  update: (input: Record<string, any>) => Promise<unknown>
  remove: (id: EntityId) => Promise<unknown>
  removeMany: (ids: EntityId[]) => Promise<unknown>
  move: (input: { sourceId: EntityId; targetId: EntityId; dropType: string }) => Promise<unknown>
  changeParent: (input: { nodeId: EntityId; parentId?: EntityId | null }) => Promise<unknown>
}

const productCategory: CategorySource = {
  kind: 'product',
  label: '产品分类',
  hasSort: true,
  tree: () => IotProductCategoryApi.getIotProductCategoryTree(),
  load: (id) => IotProductCategoryApi.getIotProductCategory(id),
  create: (input) => IotProductCategoryApi.createIotProductCategory(input),
  update: (input) => IotProductCategoryApi.updateIotProductCategory(input),
  remove: (id) => IotProductCategoryApi.deleteIotProductCategory(id),
  removeMany: (ids) => IotProductCategoryApi.deleteIotProductCategoryList(ids),
  move: (input) => IotProductCategoryApi.moveIotProductCategory(input as any),
  changeParent: (input) => IotProductCategoryApi.changeParentIotProductCategory(input)
}

const deviceCategory: CategorySource = {
  kind: 'device',
  label: '设备分类',
  hasSort: false,
  tree: () => IotDeviceCategoryApi.getIotDeviceCategoryTree(),
  load: (id) => IotDeviceCategoryApi.getIotDeviceCategory(id),
  create: (input) => IotDeviceCategoryApi.createIotDeviceCategory(input),
  update: (input) => IotDeviceCategoryApi.updateIotDeviceCategory(input),
  remove: (id) => IotDeviceCategoryApi.deleteIotDeviceCategory(id),
  removeMany: (ids) => IotDeviceCategoryApi.deleteIotDeviceCategoryList(ids),
  move: (input) => IotDeviceCategoryApi.moveIotDeviceCategory(input as any),
  changeParent: (input) => IotDeviceCategoryApi.changeParentIotDeviceCategory(input)
}

const sources: Record<CategoryKind, CategorySource> = {
  product: productCategory,
  device: deviceCategory
}

/** 按分类种类取接口与文案；未登记的种类直接报错，避免静默用错接口。 */
export function categorySource(kind: CategoryKind): CategorySource {
  const source = sources[kind]
  if (!source) throw new Error(`未登记的分类种类：${kind}`)
  return source
}

/** 在分类树里找某个节点的上级编号：编辑时用它回填「上级分类」。 */
export function findParentId(
  nodes: CategoryNode[],
  childId: EntityId,
  parent?: EntityId
): EntityId | undefined {
  for (const node of nodes) {
    if (String(node.id) === String(childId)) return parent
    const found = findParentId(node.children ?? [], childId, node.id)
    if (found !== undefined) return found
  }
  return undefined
}

/** 上级选择器要剔除自己与整棵子树，否则可以把节点挂到自己下面。 */
export function excludeSubtree(nodes: CategoryNode[], excludedId: EntityId): CategoryNode[] {
  return nodes
    .filter((node) => String(node.id) !== String(excludedId))
    .map((node) => ({
      ...node,
      children: excludeSubtree(node.children ?? [], excludedId)
    }))
}

export function filterCategoryNode(value: string, data: CategoryNode) {
  return !value || String(data.name ?? '').includes(value)
}
