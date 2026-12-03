/** 分类键 → 中文名（`canvas-kernel` 的 `SYMBOL_CATEGORIES` 外加 `page` / `fbd`）。 */
export const SYMBOL_CATEGORY_LABELS: Record<string, string>
/** 分类的固定展示顺序：工艺设备 → 机电 → 管路仪表 → 页面。 */
export const SYMBOL_CATEGORY_ORDER: string[]
/** 设备族（`equipmentType`）→ 中文名。 */
export const EQUIPMENT_TYPE_LABELS: Record<string, string>
/** 「分类/设备族」的组合名，键形如 `treatment/tank`。 */
export const EQUIPMENT_GROUP_LABELS: Record<string, string>

/** 分类中文名；未收录的键原样返回，空串退回 `fallback`。 */
export function categoryLabel(key: unknown, fallback?: string): string
/** 设备族中文名；`category` 给定时优先取组合名。 */
export function equipmentLabel(equipment: unknown, category?: string, fallback?: string): string

/** 分组条目：`count` 是该层条目数，`items` 原样带回输入的条目。 */
export interface SymbolGroupEntry<T> {
  key: string
  label: string
  count: number
  items: T[]
  /** 默认只保留有多组的分类；选择器可保留只有一个设备族的分类。 */
  groups: SymbolGroupEntry<T>[]
}

/** 图元清单 → 两级分组；只需 `category` 与 `equipmentType` 两个字段。 */
export function groupSymbols<T extends { category?: string; equipmentType?: string; equipment?: string }>(
  items: readonly T[],
  options?: {
    categoryLabel?: (key: string, fallback: string) => string
    equipmentLabel?: (equipment: string, category: string, fallback: string) => string
    /** 分类选择器也能选中只有一个设备族的路径。 */
    includeSingleFamily?: boolean
    /** 没有设备族的条目那一格的标题，默认「其他」。 */
    otherLabel?: string
  }
): SymbolGroupEntry<T>[]

/** 拍平成一层，并补上 `categoryLabel` / `group` / `groupLabel`（供分栏树这种单层列表用）。 */
export function flattenGroups<T>(
  groups: readonly SymbolGroupEntry<T>[]
): (T & { categoryLabel: string; group: string; groupLabel: string })[]

/** 分组里是否存在第二层。 */
export const hasSubgroups: (groups: readonly SymbolGroupEntry<unknown>[]) => boolean
