/**
 * runtime-crud 的表格、查询栏与编辑表单：全部基于 `@zjarlin/ui-overlay` 的无头组件
 * （`UiTable` / `UiForm` / `UiInput` …），元数据仍是后端登记的 Avue option 形状。
 *
 * 这一层只做「option → 无头组件」的翻译，不含数据请求与权限判断：
 * 列怎么显示、查询栏有哪些列、表单有哪些字段与控件，都由这里算出来。
 * 纯函数，不 import Vue：`bun test` 可直接回放。
 */

type Column = Record<string, unknown>
type Option = Record<string, unknown> | undefined | null

const columnsOf = (option: Option): Column[] => {
  const columns = (option as Record<string, unknown> | undefined)?.column
  return Array.isArray(columns) ? (columns as Column[]).filter((column) => column && typeof column === 'object') : []
}

/** 列是否进表格：`hide: true` 的列不渲染。 */
export function tableColumnsOf(option: Option): Column[] {
  return columnsOf(option).filter((column) => column.prop !== undefined && column.hide !== true)
}

/** 查询栏的列：`search: true`（含 `searchType` 的列也按可查处理）。 */
export function searchColumnsOf(option: Option): Column[] {
  return columnsOf(option).filter((column) => column.search === true || typeof column.searchType === 'string')
}

/** 查询控件类型：只收无头组件支持的几种；未知类型一律文本输入。 */
function searchControlOf(rawType: unknown): 'input' | 'select' | 'date' | 'number' {
  switch (rawType) {
    case 'select':
    case 'radio':
    case 'radio-group':
      return 'select'
    case 'date':
    case 'datetime':
    case 'daterange':
    case 'monthrange':
      return 'date'
    case 'number':
      return 'number'
    default:
      return 'input'
  }
}

/** 查询栏的列：按声明顺序取 `search` 列，控件类型由 `searchType`（缺省回落列 `type`）收窄。 */
export function searchFieldsOf(option: Option) {
  return searchColumnsOf(option).map((column) => ({
    prop: String(column.prop),
    label: typeof column.label === 'string' ? column.label : String(column.prop),
    type: searchControlOf(column.searchType ?? column.type ?? 'input'),
    placeholder: typeof column.placeholder === 'string' ? column.placeholder : undefined,
    clearable: column.clearable !== false,
    dicData: Array.isArray(column.dicData) ? column.dicData : [],
    range: column.searchRange === true,
    operator: typeof column.searchOperator === 'string' ? column.searchOperator : undefined,
  }))
}

/** 页面级动作开关：`option.actions` 里显式写 `false` 的才关掉。 */
export function actionEnabledOf(option: Option, action: string): boolean {
  const actions = (option as Record<string, unknown> | undefined)?.actions
  if (!actions || typeof actions !== 'object' || Array.isArray(actions)) return true
  return (actions as Record<string, unknown>)[action] !== false
}

/**
 * 表单里的字段：按 `addDisplay` / `editDisplay` / `viewDisplay`（缺省显示）筛出当前
 * 模式要渲染的列。顺序保持元数据声明顺序。
 */
export function formColumnsOf(option: Option, mode: 'create' | 'update' | 'view'): Column[] {
  const displayKey = mode === 'view' ? 'viewDisplay' : mode === 'create' ? 'addDisplay' : 'editDisplay'
  return columnsOf(option).filter((column) => column.prop !== undefined && column[displayKey] !== false)
}

/** 列的表单控件类型：select / radio / switch / number / textarea / date，其余当文本输入。 */
export function fieldControlOf(column: Column | undefined): 'input' | 'select' | 'radio' | 'switch' | 'number' | 'textarea' | 'date' {
  switch (column?.type) {
    case 'select':
    case 'cascader':
    case 'tree':
      return 'select'
    case 'radio':
    case 'radio-group':
      return 'radio'
    case 'switch':
      return 'switch'
    case 'number':
    case 'input-number':
      return 'number'
    case 'textarea':
      return 'textarea'
    case 'date':
    case 'datetime':
    case 'daterange':
    case 'monthrange':
      return 'date'
    default:
      return 'input'
  }
}

/** 列表单元格要显示的文本：字典列按 `dicData` 转标签，布尔值显示是/否。 */
export function cellTextOf(column: Column | undefined, value: unknown): string {
  if (value === undefined || value === null) return ''
  const dic = Array.isArray(column?.dicData) ? (column.dicData as Column[]) : []
  if (dic.length > 0) {
    const hit = dic.find((item) => item && String(item.value) === String(value))
    if (hit && hit.label !== undefined) return String(hit.label)
  }
  if (typeof value === 'boolean') return value ? '是' : '否'
  return String(value)
}

/**
 * 列表单元格的文本：有 `dictType` 时优先取数据字典标签（与 tag 展示同口径），
 * 其次才是列自己的静态 `dicData`。
 */
export function cellLabelOf(
  column: Column | undefined,
  value: unknown,
  dictLabelOf: (dictType: string, value: unknown) => string | undefined = () => undefined,
): string {
  if (value === undefined || value === null) return ''
  const dictType = column?.dictType
  if (typeof dictType === 'string' && dictType !== '') {
    const label = dictLabelOf(dictType, value)
    if (label !== undefined) return label
  }
  return cellTextOf(column, value)
}

/** 列宽 / 对齐等表格属性，原样交给皮肤；不认识的键不传。 */
export function columnAttrsOf(column: Column) {
  const attrs: Record<string, unknown> = {}
  if (column.width !== undefined && column.width !== null) attrs.width = column.width
  if (column.minWidth !== undefined && column.minWidth !== null) attrs.minWidth = column.minWidth
  if (column.align) attrs.align = column.align
  if (column.headerAlign) attrs.headerAlign = column.headerAlign
  if (column.fixed !== undefined && column.fixed !== null && column.fixed !== false) attrs.fixed = column.fixed
  if (column.sortable === true || column.sortable === 'custom') attrs.sortable = 'custom'
  if (column.overHidden === true) attrs.showOverflowTooltip = true
  return attrs
}

/** 表单值归一：`''` 视为未填；多选给数组；数字列给 number。 */
export function fieldValueOf(column: Column, value: unknown): unknown {
  const control = fieldControlOf(column)
  if (control === 'switch') return value === true || value === 'true' || value === 1 || value === '1'
  if (column.multiple === true) return Array.isArray(value) ? value : value === undefined || value === null || value === '' ? [] : [value]
  if (control === 'number') {
    if (value === '' || value === null || value === undefined) return undefined
    const n = Number(value)
    return Number.isFinite(n) ? n : undefined
  }
  return value ?? ''
}

/** 空表单初始值：每个可编辑字段给一份空值（文本空串、开关 false、多选空数组）。 */
export function emptyFormRow(option: Option): Record<string, unknown> {
  const row: Record<string, unknown> = {}
  for (const column of columnsOf(option)) {
    const control = fieldControlOf(column)
    if (control === 'switch') row[column.prop as string] = column.value ?? false
    else if (column.multiple === true) row[column.prop as string] = []
    else row[column.prop as string] = column.value ?? ''
  }
  return row
}

/**
 * 表单提交前的值：只读字段（`disabled` / 编辑态 `editDisabled`）不提交，避免把
 * 用户改不动的值一起发出去；其余原样保留。
 */
export function formSubmitRow(option: Option, mode: 'create' | 'update', row: Record<string, unknown>): Record<string, unknown> {
  const disabled = new Set<string>()
  for (const column of formColumnsOf(option, mode)) {
    if (column.disabled === true || (mode === 'update' && column.editDisabled === true)) {
      disabled.add(String(column.prop))
    }
  }
  const result: Record<string, unknown> = {}
  for (const [key, value] of Object.entries(row ?? {})) {
    if (disabled.has(key)) continue
    result[key] = value
  }
  return result
}

/** 字段是否必填：`required: true` 或 `rules` 里有 `required: true`。 */
export function requiredOf(column: Column | undefined): boolean {
  if (column?.required === true) return true
  const rules = column?.rules
  if (!Array.isArray(rules)) return false
  return rules.some((rule) => rule && rule.required === true)
}

/** 必填提示语：列上的 `requiredMessage`，没有就用规则里的 `message`。 */
export function requiredMessageOf(column: Column | undefined): string | undefined {
  if (typeof column?.requiredMessage === 'string' && column.requiredMessage !== '') return column.requiredMessage
  const rules = Array.isArray(column?.rules) ? (column.rules as Column[]) : []
  const hit = rules.find((rule) => rule && rule.required === true && typeof rule.message === 'string')
  return hit ? String(hit.message) : undefined
}
