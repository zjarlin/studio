import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'

// 图元元数据表单：分类与设备族组成同一条选择路径。
export interface SymbolDraftForm {
  id: string
  revision: string
  code: string
  name: string
  category: string
  equipmentType: string
}

export interface SymbolCategoryChoice {
  value: string
  label: string
  children?: SymbolCategoryChoice[]
}

export type SymbolCategoryDisplayName = (category: string, equipmentType?: string) => string | undefined

/**
 * 图元清单的一行（`useSymbolLibrary()` 的 `items`）。
 *
 * `category` / `equipmentType` 是**原始键**（分组与排序用），`categoryLabel` /
 * `groupLabel` 是**展示名**（卡片副标题用）；两侧都带是因为换语言时标题与卡片必须
 * 来自同一份 `taxonomy` 结果 —— 只存键会让每个渲染点自己再翻一次，迟早出现
 * 「小节头是中文、卡片是英文」。
 *
 * 落在同切片 `types.ts` 而不是 `shared/`：它依赖 `ScadaResource`（画布资源形状）
 * 与分组的派生字段，是图元库这一层的私有知识；`shared/` 是跨页面契约的位置，
 * 把这些派生字段放进去会把实现细节固化成对外 API。
 */
export interface SymbolListItem {
    asset: ScadaResource
    /** 原始分类键；分组用，不直接显示。 */
    category: string
    /** 分类的展示名；缺省时退回原始键（未收录的自定义分类）。 */
    categoryLabel?: string
    /** 设备族原始键（分组用）与展示名；没有声明设备族的图元为空串。 */
    equipmentType?: string
    group?: string
    groupLabel?: string
    runtime?: boolean
    html?: boolean
}

/**
 * 一级小节（分类），`groups` 是二级小节（设备族）。
 *
 * 形状与 `@scada-kernel/graphics/symbol-taxonomy.mjs` 的 `SymbolGroupEntry` 逐字段
 * 一致，所以 `useSymbolLibrary()` 的 `groupSymbols()` 结果可以直接传进来；在这里
 * 再声明一次是因为列表组件要对模板里用到的字段做窄化，而 kernel 那份是泛型。
 */
export interface SymbolListSection {
    key: string
    label: string
    count: number
    items: SymbolListItem[]
    /** 只有真的能分（≥2 个设备族）的分类才非空；空数组表示这一分类平铺。 */
    groups: SymbolListSection[]
}
