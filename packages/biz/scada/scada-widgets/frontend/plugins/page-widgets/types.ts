/**
 * 页面控件的派生类型。
 *
 * 这些形状是 `page-widgets.mjs` 那组纯函数的输出：契约本身在 `page-widgets.mjs`
 * （与 sidecar、桌面共用一份），这里只是给控件的渲染层补静态形状。
 * 放在同一切片的 `types.ts` 而不是 `shared/`——它们是「控件怎么渲染配置」的私有知识，
 * 提到 `shared/` 会让 shared 反向耦合到前端实现。
 */

/** 枚举列的取值：机器值 + 人话标签。 */
export interface ColumnOption {
  value: string
  label: string
}

/**
 * 表格列：`effectiveColumns` 的输出。
 *
 * `type` 只有 `selection` / `expand` 两个功能值；缺省（`text`）才是「取行字段」的数据列。
 * `switch*` 是内联开关列的声明：没有 `switchAction` 的列即使写了别的开关键也不会渲染开关
 * —— 开关无处提交就不是开关。
 */
export interface ColumnMeta {
  key: string
  label: string
  width?: number
  options?: ColumnOption[]
  emptyText?: string
  type?: 'text' | 'selection' | 'expand'
  sortable?: boolean
  switchAction?: string
  switchOn?: string
  switchOff?: string
  switchDisabledFrom?: string
}

/** 行内动作：`resolveRowActions` 的输出，`permission` 由渲染层用宿主判定过滤。 */
export interface RowAction {
  action: string
  label?: string
  permission?: string
  confirm?: string
  navigate?: { path: string; query: Record<string, string> }
}

/** 查询区域字段：`effectiveQueryFields` 的输出。 */
export interface QueryFieldMeta {
  key: string
  label: string
  placeholder?: string
  type?: string
  options?: ColumnOption[]
}

/**
 * 资产表单字段：`assetFormFields` / `assetFormFieldGroups` 的输出。
 *
 * `required` 来自资源登记的 `rules[].required`，渲染层据此标红星。
 * `requiredOnly` 只影响「主字段 / 更多字段」的分组，不改变字段集合。
 */
export interface AssetFieldMeta {
  key: string
  label: string
  type: 'text' | 'password' | 'number' | 'boolean' | 'select' | 'date' | 'datetime'
  required?: boolean
  readonly?: boolean
  maxLength?: number
  options?: ColumnOption[]
}
