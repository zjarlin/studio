// 产品分类 / 设备分类共用一套维护界面：两者的数据形状、树接口与动作完全对应，
// 差别只有接口前缀、文案、以及产品分类多一个排序字段。
// 这里把差异收成一份描述，界面组件按 kind 取用，不再各写一份页面与表单。
import { findParentId, removeNode } from '@studio/common/infra/tree-kit/shared/index.ts'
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

/**
 * 在分类树里找某个节点的上级编号：编辑时用它回填「上级分类」。
 *
 * 实现在 tree-kit（`findParentId`），这层只做类型收窄——分类节点是 `TreeNode`，
 * 而 tree-kit 的 id 是 `unknown`（它不绑定业务主键类型）。根节点与「找不到」都得到
 * `undefined`，调用方对两者的处理相同（不回填）。
 */
export function parentIdOf(nodes: CategoryNode[], childId: EntityId): EntityId | undefined {
    const parent = findParentId(nodes, String(childId))
    return parent === undefined ? undefined : (parent as EntityId)
}

/**
 * 上级选择器要剔除自己与整棵子树，否则可以把节点挂到自己下面。
 *
 * `removeNode` 比原来的「filter + 递归 map」多做一件对的事：没被摘到的兄弟节点
 * 保持原引用，所以选择器的 `computed` 不会因为每次敲字都重算整棵树。
 */
export function excludeSubtree(nodes: CategoryNode[], excludedId: EntityId): CategoryNode[] {
    return removeNode(nodes, String(excludedId))
}

export function filterCategoryNode(value: string, data: CategoryNode) {
    return !value || String(data.name ?? '').includes(value)
}
