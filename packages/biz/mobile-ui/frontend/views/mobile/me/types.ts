/** 菜单项：`route` 声明落地页（有则点击跳转），无落地页的项省略。 */
export type MenuItem = {
  icon: string
  label: string
  trailing: 'arrow' | 'unbound' | ''
  route?: string
}
