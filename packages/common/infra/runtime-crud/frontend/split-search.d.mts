import type { Row } from './controller.d.mts'
import type { RuntimeCrudService } from '../shared/index.ts'

/** 左树搜索声明（`option.split.search`）解析后的形状。 */
export interface SplitSearch {
  /** 父表要搜的字段（拼成 `field__like`）。 */
  parent: string[]
  /** 子表要搜的字段。 */
  child: string[]
  /** 少于这么多个字符就回到整表、不发请求。 */
  minLength: number
  /** 每侧每个字段最多取多少行。 */
  limit: number
  placeholder: string
}

/** 左树节点：父表那一行原样保留，另加渲染与点击需要的键。 */
export interface TreeNode extends Row {
  value: string
  /** 子节点自己的主键（`value` 用作 el-tree 的 node-key，不反解析）。 */
  itemKey?: string
  item?: boolean
  parentValue?: string
  matchedProp?: string
  orphan?: boolean
  children?: TreeNode[]
}

export function splitSearchOf(split: unknown): SplitSearch | null
export function isSearchKeyword(search: SplitSearch | null, keyword: unknown): boolean
export function searchTree(service: RuntimeCrudService, options: {
  resource: string
  /** `option.split` 原样（含 `resource`/`labelProp`/`valueProp`/`filterProp`/`query`/`search`）。 */
  split: Record<string, unknown>
  /** 右表的静态过滤（`option.base`），子表搜索要跟着它。 */
  base?: Row
  keyword: unknown
  rowKey?: string
}): Promise<TreeNode[]>
export function expandedKeysOf(nodes: TreeNode[]): string[]
export function childLabelOf(node: TreeNode): string
