import type { MenuRecord } from './catalog.mjs'

/** 运行期资源条目（`/runtime-crud/resources` 的元素）；只列本模块读的字段。 */
export interface RuntimeResourceEntry {
  code: string
  label?: string
  metadataEditable?: boolean
  menu?: {
    name?: string
    path?: string
    /** 上级目录的**绝对路径**（`/infra`）；缺省表示顶层。名字匹配已退役。 */
    parentPath?: string
    /**
     * 退役键：目录**中文名**。仍会出现在库里的旧登记上，本模块只据此告警并按顶层处理，
     * 绝不按它匹配目录。迁移把存量改成 `parentPath` 之后它就不再出现。
     */
    parent?: string
    icon?: string
    sort?: number
    visible?: boolean
  }
}

/**
 * 归一 `menu.parentPath`：可用返回 `/a/b`，不可用返回 `null`。
 *
 * 不可用的形状：不以 `/` 开头、含 `//`、`?`、`#`、`\`、空白，或段里出现
 * 非 `[A-Za-z0-9_-]` 字符。
 */
export function normalizeParentPath(value: unknown): string | null

/** 菜单树摊平：`{ row, parentId }`，`parentId` 由树上下文补，同 id 只认第一次出现。 */
export function flattenMenuRows(
  menus: readonly MenuRecord[] | null | undefined
): { row: MenuRecord; parentId: number | string }[]

/** 「绝对路径 → 目录行」索引；只收目录行，同一路径保留先到的那一条。 */
export function indexDirectoryPaths(
  menus: readonly MenuRecord[] | null | undefined
): Map<string, MenuRecord>

/**
 * 运行期资源 → 菜单行。
 *
 * 父级只按 `menu.parentPath` 解析（中文名匹配已删除）；路径不存在时按路径逐段补占位目录，
 * 并把「请去建真目录」写进 `warnings`。`menu.path` 与已有菜单撞名时改写成
 * `resource-<code>`（与旧实现同一判据）。
 */
export function runtimeResourceMenusOf(
  menus: readonly MenuRecord[] | null | undefined,
  resources: readonly RuntimeResourceEntry[] | null | undefined
): { menus: MenuRecord[]; warnings: string[] }
