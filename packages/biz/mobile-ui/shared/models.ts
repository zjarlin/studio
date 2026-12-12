/**
 * 移动端「我的」页菜单项。
 *
 * `route` 声明落地页（有则点击跳转）；`trailing` 决定右侧是箭头还是未绑定标记。
 */
export interface MenuItem {
  icon: string
  label: string
  trailing: 'arrow' | 'unbound' | ''
  route?: string
}
