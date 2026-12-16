/**
 * 把一次右键命中交给宿主，同时挡住父级子菜单的重复响应。
 *
 * 这里**只**阻止冒泡，不阻止浏览器默认行为：是否接管右键由真正提供右键功能的
 * 消费方决定。没有消费者或消费者没有命令时，浏览器原生菜单必须继续可用。
 */
export function offerContextMenu(
  event: Pick<MouseEvent, 'stopPropagation'>,
  deliver: () => void
): void {
  event.stopPropagation()
  deliver()
}
