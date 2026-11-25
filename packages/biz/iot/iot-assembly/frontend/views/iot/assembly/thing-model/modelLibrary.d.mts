/** modelLibrary.mjs 的类型声明：页面只从这里消费共享模型库规则。 */

/** 按模型版本 id 合并，后到的内容覆盖先到的；没有 id 的脏数据被忽略。 */
export function mergeModels<T extends Record<string, any>>(
  base: T[] | undefined,
  incoming: T[] | undefined
): T[]

/** 每个模型键对应的最新版本号。 */
export function latestVersions(models: Array<Record<string, any>> | undefined): Map<string, number>

/** 该版本是否已被同一模型键的更新版本取代。 */
export function isOutdated(
  model: Record<string, any> | undefined,
  latest: Map<string, number>
): boolean

/** 下拉选项文案；非最新版本带「旧版」。 */
export function modelOptionLabel(
  model: Record<string, any> | undefined,
  latest: Map<string, number>
): string

/** 远程搜索参数：空白关键词不发送过滤条件。 */
export function modelSearchParams(
  keyword: string,
  limit?: number
): { keyword?: string; limit: number; latestOnly: boolean }

/** 把已选模型并回搜索结果，避免选中的版本不在选项里。 */
export function withSelectedModels<T extends Record<string, any>>(
  found: T[] | undefined,
  selected: T[] | undefined
): T[]

/** 搜索后的选项池：搜索结果 + 当前已选模型，不合并回全库。 */
export function modelOptionsAfterSearch<T extends Record<string, any>>(
  found: T[] | undefined,
  selected: T[] | undefined
): T[]
