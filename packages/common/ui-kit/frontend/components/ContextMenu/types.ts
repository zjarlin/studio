/**
 * 右键菜单的一项：只描述展示（文案 / 图标 / 分隔 / 危险色）与命令键。
 *
 * 组件不认识命令的含义——点选后只把 `key` 回传，由调用方决定打开什么。
 */
export interface ContextMenuItem {
  key: string
  label: string
  icon?: string
  /** 与上一项之间画一条分隔线：用于「编辑 / 新建」这类分组。 */
  divided?: boolean
  /** 危险动作（删除一类），文字用 danger 色。 */
  danger?: boolean
}
