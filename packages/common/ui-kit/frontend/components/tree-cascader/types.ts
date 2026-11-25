/** 级联选项：编号统一按字符串给出，只有存在子节点时才带 `children`。 */
export interface TreeCascaderOption {
  value: string
  label: string
  children?: TreeCascaderOption[]
}
