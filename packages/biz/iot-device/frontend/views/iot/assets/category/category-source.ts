// 产品分类 / 设备分类共用一套维护界面：两者的数据形状、树接口与动作完全对应，
// 差别只有接口前缀、文案、以及产品分类多一个排序字段。
// 这里把差异收成一份描述，界面组件按 kind 取用，不再各写一份页面与表单。
import type {
  CategoryKind,
  CategorySource,
  EntityId,
  IotDeviceService,
  TreeNode,
} from '../../../../../shared/index.ts'

export type { CategoryKind, CategorySource, EntityId }
export type CategoryNode = TreeNode

function createProductCategorySource(service: IotDeviceService): CategorySource {
  return {
  kind: 'product',
  label: '产品分类',
  hasSort: true,
    tree: () => service.getIotProductCategoryTree(),
    load: (id) => service.getIotProductCategory(id),
    create: (input) => service.createIotProductCategory(input),
    update: (input) => service.updateIotProductCategory(input),
    remove: (id) => service.deleteIotProductCategory(id),
    removeMany: (ids) => service.deleteIotProductCategoryList(ids),
    move: (input) => service.moveIotProductCategory(input),
    changeParent: (input) => service.changeParentIotProductCategory(input)
  }
}

function createDeviceCategorySource(service: IotDeviceService): CategorySource {
  return {
  kind: 'device',
  label: '设备分类',
  hasSort: false,
    tree: () => service.getIotDeviceCategoryTree(),
    load: (id) => service.getIotDeviceCategory(id),
    create: (input) => service.createIotDeviceCategory(input),
    update: (input) => service.updateIotDeviceCategory(input),
    remove: (id) => service.deleteIotDeviceCategory(id),
    removeMany: (ids) => service.deleteIotDeviceCategoryList(ids),
    move: (input) => service.moveIotDeviceCategory(input),
    changeParent: (input) => service.changeParentIotDeviceCategory(input)
  }
}

/** 按分类种类取接口与文案；未登记的种类直接报错，避免静默用错接口。 */
export function categorySource(service: IotDeviceService, kind: CategoryKind): CategorySource {
  const sources: Record<CategoryKind, CategorySource> = {
    product: createProductCategorySource(service),
    device: createDeviceCategorySource(service)
  }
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
