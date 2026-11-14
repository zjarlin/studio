/**
 * 分栏浏览的节点。
 *
 * 组件只认 `id`（同级唯一）、`label`（宿主已翻译）与 `children`（有没有下一栏）；
 * 其余字段一律不读，只在事件与插槽里原样交还宿主，避免通用层被业务字段绑住。
 */
export interface ColumnNode {
  id: string
  label: string
  /** 下一层的节点；缺省或空数组默认算叶子（见 `expandable`）。 */
  children?: ColumnNode[]
  /**
   * 显式声明「有没有下一栏」，优先于 `children`。
   *
   * 缺省时按 `children.length > 0` 推断。用户新建的空目录必须传 `true`，
   * 否则它一建出来就是叶子，点不进去、也就没法继续往下建。
   */
  expandable?: boolean
  /** 置灰：仍会显示，但不可选中，方向键会跳过。 */
  disabled?: boolean
  /** 宿主身份（实体、权限标记、图标名等），组件不解释。 */
  data?: unknown
}

/** 一栏的渲染数据：由 `buildColumns(items, path)` 推导，组件不自己算。 */
export interface ColumnSlice {
  /** 0 是根栏，之后每 +1 深一层。 */
  depth: number
  /** 本栏的父节点 id；根栏为 null。 */
  parentId: string | null
  /** 本栏里当前选中的 id；没选中为 null。 */
  selectedId: string | null
  items: ColumnNode[]
}
