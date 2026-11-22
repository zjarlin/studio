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

/** 表格列：`effectiveColumns` 的输出。 */
export interface ColumnMeta {
  key: string
  label: string
  width?: number
  options?: ColumnOption[]
  emptyText?: string
}

/** 查询区域字段：`effectiveQueryFields` 的输出。 */
export interface QueryFieldMeta {
  key: string
  label: string
  placeholder?: string
  type?: string
  options?: ColumnOption[]
}
