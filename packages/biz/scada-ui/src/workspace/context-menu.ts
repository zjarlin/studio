/** 右键菜单项：命令由调用方解释，组件只负责展示、定位和键盘导航。 */
export interface ContextMenuItem {
  command: string
  label: string
  disabled?: boolean
  danger?: boolean
  /** 在前一项之后画分隔线，用于「删除」这类危险动作。 */
  divided?: boolean
}
