/** 后端同步默认落在宿主通道（这些端点是本应用自己的接口）。 */
export const SYNC_TRANSPORT: 'host'

/**
 * 后端文档里的一条接口声明。
 *
 * `params` / `data` 是宿主通道的模板形状（`{{name}}` 占位符），`headers` / `body`
 * 只可能来自外部通道的导入路径，同步不会产出它们。
 */
export interface ApiSyncDraft {
  code: string
  name: string
  method: string
  url: string
  description?: string
  params?: Record<string, unknown>
  data?: unknown
}

/** 库里的接口资产在同步计划里被读到的部分。 */
export interface ApiSyncAsset {
  code: string
  name?: string
  content?: Record<string, unknown>
}

export interface ApiSyncPlan {
  /** 后端有、库里没有（标识与地址都没命中）：本轮要新建的（受 `limit` 约束）。 */
  create: ApiSyncDraft[]
  /** 两边都有且指纹一致：不写库。 */
  unchanged: ApiSyncDraft[]
  /** 两边都有但声明不一致：默认不覆盖，交给人决定。 */
  conflict: { draft: ApiSyncDraft; asset: ApiSyncAsset }[]
  /**
   * 标识不同但**地址相同**：库里已经有这个端点（内置九条就是手写标识），不重复建。
   *
   * 判据是 `method + url`：只按 `code` 比对时，同一个地址会被建两份，
   * 而内置那条还会被误报成「后端已无」。
   */
  alias: { draft: ApiSyncDraft; asset: ApiSyncAsset }[]
  /** 库里有、后端没有（标识与地址都没命中）：不自动删除。 */
  stale: ApiSyncAsset[]
  /** 因配额上限被推迟到下一次的新建项。 */
  skipped: ApiSyncDraft[]
  /** 后端文档里一共多少条接口声明。 */
  total: number
  limit: number
}

/** 一致性指纹：只比能决定一次请求的字段，键序无关，不含 logic / testVariables。 */
export function apiContentFingerprint(content: unknown): string

/** 后端 OpenAPI 文档 → 宿主通道的接口草稿（URL 只留路径，查询参数进 params，请求体进 data）。 */
export function hostDraftsOf(
  document: unknown,
  options?: { maxOperations?: number }
): ApiSyncDraft[]

/** 草稿 → 资产 content（宿主通道的协议字段）。 */
export function hostContentOf(draft: ApiSyncDraft): Record<string, unknown>

/** 文档草稿与库里资产比对，产出可执行的同步计划。 */
export function openApiSyncPlan(
  drafts: readonly ApiSyncDraft[] | undefined,
  assets: readonly ApiSyncAsset[] | undefined,
  options?: { limit?: number }
): ApiSyncPlan
