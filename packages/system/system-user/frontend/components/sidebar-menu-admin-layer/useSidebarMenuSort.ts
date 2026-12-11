import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { MenuService } from '@zjarlin/system-user-ui/shared'
import type { NavigationItem, NavigationMove } from '@zjarlin/navigation/menu'
import { checkPermi, message } from '@zjarlin/ui-ports/host'
import { createTranslator } from '@zjarlin/i18n/host'
import { toIntText } from '@zjarlin/ui-foundation/value/id'
import { ref } from 'vue'
import { sidebarMenuAdminMessages } from './messages'
import type { SidebarMenuRef } from './types'

/** 保存成功才重取导航；失败保持原顺序，不留下仅浏览器可见的排序。 */
export function useSidebarMenuSort(onSaved: () => void | Promise<void>) {
    // 菜单排序走注入的 service：`ui-kit` 只提供展示组件，接口实现始终在宿主系统服务。
    const menu = useService(MenuService)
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
        toIntText(dataOf(item)?.menuId) !== undefined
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
        // 命令 DTO 上的 `sourceId` / `targetId` 是非空 `Long`：这一层只保留字符串，
        // 后端 `legacyBodyLong` 收十进制文本，前端不做任何数值转换。
        const sourceId = toIntText(dataOf(change.source)?.menuId)
        const targetId = toIntText(dataOf(change.target)?.menuId)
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

