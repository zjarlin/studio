import { shallowRef } from 'vue'
import type { NavigationItem, NavigationMove } from './types'

/** 原生拖放只负责前后插入；节点身份、权限与保存由宿主决定。 */
export function useMenuDrag(options: {
  canDrag: (item: NavigationItem) => boolean
  canDrop: (move: NavigationMove) => boolean
  onMove: (move: NavigationMove) => void
}) {
  const source = shallowRef<NavigationItem>()
  const destination = shallowRef<NavigationMove>()
  const clear = () => {
    source.value = undefined
    destination.value = undefined
  }
  const resolveDrop = (item: NavigationItem, event: DragEvent): NavigationMove | undefined => {
    if (!source.value || source.value.id === item.id || !options.canDrag(source.value)) return
    const element = event.currentTarget as HTMLElement
    // 展开的目录要按标题行定位，不能拿整棵子树的高度计算上下半区。
    const row = element.querySelector(':scope > .el-sub-menu__title') ?? element
    const bounds = row.getBoundingClientRect()
    const move: NavigationMove = {
      source: source.value,
      target: item,
      position: event.clientY < bounds.top + bounds.height / 2 ? 'before' : 'after'
    }
    return options.canDrop(move) ? move : undefined
  }
  const bindings = (item: NavigationItem) => ({
    draggable: options.canDrag(item),
    'data-navigation-id': item.id,
    class: {
      'navigation-menu__dragging': source.value?.id === item.id,
      'navigation-menu__drop-before':
        destination.value?.target.id === item.id && destination.value.position === 'before',
      'navigation-menu__drop-after':
        destination.value?.target.id === item.id && destination.value.position === 'after'
    },
    onDragstart: (event: DragEvent) => {
      event.stopPropagation()
      if (!options.canDrag(item) || !event.dataTransfer) {
        event.preventDefault()
        return
      }
      source.value = item
      event.dataTransfer.effectAllowed = 'move'
      event.dataTransfer.setData('text/plain', item.id)
    },
    onDragover: (event: DragEvent) => {
      event.stopPropagation()
      destination.value = resolveDrop(item, event)
      if (destination.value) {
        event.preventDefault()
        if (event.dataTransfer) event.dataTransfer.dropEffect = 'move'
      }
    },
    onDragleave: (event: DragEvent) => {
      event.stopPropagation()
      if (!(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) {
        destination.value = undefined
      }
    },
    onDrop: (event: DragEvent) => {
      event.stopPropagation()
      const move = resolveDrop(item, event)
      clear()
      if (move) {
        event.preventDefault()
        options.onMove(move)
      }
    },
    onDragend: (event: DragEvent) => {
      event.stopPropagation()
      clear()
    }
  })
  return { bindings }
}
