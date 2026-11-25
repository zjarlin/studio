import { ref } from 'vue'
import { checkPermi, message } from '@ui-kit/host'
import { createTranslator } from '@zjarlin/i18n/host'
import type { NavigationItem, NavigationMove } from '@ui-kit/components/navigation-menu'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { sidebarMenuAdminMessages } from './messages'
import type { SidebarMenuRef } from './types'

/** 保存成功才重取导航；失败保持原顺序，不留下仅浏览器可见的排序。 */
export function useSidebarMenuSort(onSaved: () => void | Promise<void>) {
  // 菜单排序走注入的 service：`ui-kit` 只提供展示组件，接口实现始终在宿主系统服务。
  const { menu } = resolveSystemServices()
  const saving = ref(false)
  // 与 `useSidebarMenuAdmin` 同一份词条来源：宿主词表优先，缺失时用模块自带文案。
  const translate = createTranslator()
  const zh = sidebarMenuAdminMessages['zh-CN'] as Record<string, string>
  const tr = (key: keyof (typeof sidebarMenuAdminMessages)['zh-CN']): string =>
    translate(key, zh[key])
  const dataOf = (item: NavigationItem) => item.data as SidebarMenuRef | undefined
  const canDrag = (item: NavigationItem) =>
    !saving.value &&
    checkPermi(['system:menu:update']) &&
    Number.isSafeInteger(dataOf(item)?.menuId)
  const canDrop = ({ source, target }: NavigationMove) => {
    const from = dataOf(source)
    const to = dataOf(target)
    return (
      canDrag(source) &&
      canDrag(target) &&
      from?.menuId !== to?.menuId &&
      from?.menuParentId !== undefined &&
      from.menuParentId === to?.menuParentId
    )
  }
  const move = async (change: NavigationMove) => {
    const sourceId = dataOf(change.source)?.menuId
    const targetId = dataOf(change.target)?.menuId
    if (!canDrop(change) || sourceId === undefined || targetId === undefined) return
    saving.value = true
    try {
      const saved = await menu.moveMenu({
        sourceId,
        targetId,
        dropType: change.position
      })
      if (!saved) throw new Error(tr('sidebarMenuAdmin.sortFailed'))
      await onSaved()
      message.success(tr('sidebarMenuAdmin.sorted'))
    } catch (error) {
      console.error('菜单排序失败', error)
      message.error(tr('sidebarMenuAdmin.sortFailed'))
    } finally {
      saving.value = false
    }
  }
  return { saving, canDrag, canDrop, move }
}
