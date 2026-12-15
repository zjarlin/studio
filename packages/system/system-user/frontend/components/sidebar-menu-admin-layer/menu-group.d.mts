/**
 * 把运行期资源的 `definition` 文本改成挂在 `parentPath`（绝对路径）目录下。
 * 传空值等于摘掉 `menu.parentPath`。旧键 `menu.parent` 会被清掉。
 * 非法 JSON / 非对象定义会抛错。
 */
export declare function applyGroupToDefinition(
  definitionText: string,
  parentPath: string | null | undefined
): string

/** 菜单行的绝对路径（目录用）；父级缺失或成环时按顶层处理。 */
export declare function absoluteMenuPath(
  rowsById: ReadonlyMap<string, { id: unknown; path?: unknown; parentId?: unknown }>,
  row: { id: unknown; path?: unknown; parentId?: unknown }
): string

/** 候选树的一个节点：`id` 是菜单主键，`path` 是它的绝对路径。 */
export interface MenuGroupNode {
  id: number | string
  name: string
  path: string
  children?: MenuGroupNode[]
}

/** 目录编号 → 目录行的绝对路径；行不存在时返回空串。 */
export declare function groupPathOf(
  rows: readonly { id: number | string; path?: unknown; parentId?: unknown }[],
  groupId: unknown
): string

/**
 * 扁平菜单行 → 目录候选树（只收 `type = 1`）。
 *
 * 父级不是目录（例如挂在页面下）时**提升为根**：否则这一支在候选树里彻底消失，
 * 而它仍然是一个可以挂东西的目录行。`path` 始终按完整父链拼（与导航一致）。
 */
export declare function directoryTreeOf(
  rows: readonly { id: number | string; name?: unknown; type?: unknown; path?: unknown; parentId?: unknown }[]
): MenuGroupNode[]
