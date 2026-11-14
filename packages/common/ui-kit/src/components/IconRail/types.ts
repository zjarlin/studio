/** 图标栏条目：组件只读 id / label / disabled，`data` 原样交还宿主。 */
export interface IconRailEntry {
  id: string
  /** 已翻译的显示名；同时作为 title 与（收起文字时的）aria-label。 */
  label: string
  disabled?: boolean
  /** 宿主身份，组件不解释。 */
  data?: unknown
}
