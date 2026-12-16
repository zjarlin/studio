/** 右键事件只需要这两个动作即可测试。 */
export interface ContextMenuEventPort {
  preventDefault(): void
}

/**
 * 把右键交给菜单管理扩展；只有扩展明确返回 `true`（确实弹出了菜单）才接管默认行为。
 *
 * 返回 false 可能代表没有扩展、节点没有菜单身份或当前用户无命令权限。这三种情况下
 * 浏览器原生菜单都应继续出现，不能让一次右键看起来毫无反应。
 */
export function delegateContextMenu(
  event: ContextMenuEventPort,
  open: () => boolean | undefined
): boolean {
  const handled = open() === true
  if (handled) event.preventDefault()
  return handled
}
