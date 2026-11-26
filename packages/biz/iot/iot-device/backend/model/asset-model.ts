/**
 * 「产品与设备」的响应模型。
 *
 * 这里只描述「数据长什么样」，不含任何库访问 —— 与 Kotlin 的
 * `generated/entity` + `generated/dto` 同一职责。前端真正读的字段见
 * `frontend/views/iot/assets/**`：产品页读 `id/name/categoryId(s)/deviceCount`，
 * 设备页读 `id/name/serialNumber/status`，两棵树读 `id/name/children`（产品分类还读 `sort`）。
 *
 * 编号在协议里是字符串（雪花号超 2^53，JSON 里用 string 才不丢精度）；
 * `status` / `sort` 是数字；时间由 service 统一成 `yyyy-MM-dd HH:mm:ss`。
 */
import type { EntityInput } from '../../shared/index.ts'

/** 条件集合：参数名 → 原始字符串值。解析在 service 里做。 */
export type AssetConditions = Readonly<Record<string, readonly string[]>>

/** 产品行（`page` / `get` / `simple-list` 共用）。 */
export interface ProductView extends EntityInput {
  readonly id: string
  readonly name?: string
  readonly productKey?: string
  readonly categoryId?: string
  readonly categoryIds?: readonly string[]
  readonly manufacturer?: string
  readonly model?: string
  readonly icon?: string
  readonly description?: string
  readonly remark?: string
  readonly image?: string
  readonly state?: number
  readonly status?: number
  readonly sort?: number
  readonly nodeType?: string
  readonly namespace?: string
  readonly createTime?: string
  readonly updateTime?: string
  /** `@Formula` 计算属性：产品下挂的设备台数（前端徽标）。 */
  readonly deviceCount?: number
}

/** 设备行（`page` / `get` 共用）。 */
export interface DeviceView extends EntityInput {
  readonly id: string
  readonly name?: string
  readonly deviceKey?: string
  readonly serialNumber?: string
  readonly industryType?: string
  readonly address?: string
  readonly image?: string
  readonly videoUrl?: string
  readonly status?: number
  readonly deviceStatus?: string
  readonly keepaliveTime?: number
  readonly latitude?: number
  readonly longitude?: number
  readonly installDate?: string
  readonly productId?: string
  readonly nodeType?: string
  readonly namespace?: string
  readonly createTime?: string
  readonly updateTime?: string
  /** 关联对象列表（表单回显用）；平铺的 `categoryIds` 用于提交。 */
  readonly categories?: readonly { readonly id: string; readonly name?: string }[]
  readonly categoryIds?: readonly string[]
  /** 产品关联（`get` 详情里读 `product.name`）。 */
  readonly product?: { readonly id: string; readonly name?: string }
}

/** 分类行。产品分类多一个 `sort`（设备分类没有）。 */
export interface CategoryView extends EntityInput {
  readonly id: string
  readonly name?: string
  readonly namespace?: string
  readonly nodeType?: string
  readonly sort?: number
}

/** 树节点：`children` 恒在（空数组），与 `CategorySource` 的 el-tree 对接。 */
export interface CategoryTreeNode extends CategoryView {
  readonly children: CategoryTreeNode[]
}

/** 分页响应。`total` 是字符串（Kotlin `PageResult.total: Long`）。 */
export interface AssetPage<T> {
  readonly list: readonly T[]
  readonly total: string
}

/** 装配视图：前端只读 `revision`，用于 `apply-product` 的乐观锁。 */
export interface DeviceAssemblyView {
  readonly revision: string
}

/** 树移动入参。 */
export interface TreeMoveInput {
  readonly sourceId: string
  readonly targetId: string
  readonly dropType: 'before' | 'after' | 'inner'
}

/** 改父级入参。`parentId: null` 表示挂到根。 */
export interface TreeParentInput {
  readonly nodeId: string
  readonly parentId?: string | null
}

/** 设备归入产品的入参。 */
export interface DeviceProductAssignment {
  readonly deviceId: string
  readonly productId: string
  readonly expectedRevision: string
}
