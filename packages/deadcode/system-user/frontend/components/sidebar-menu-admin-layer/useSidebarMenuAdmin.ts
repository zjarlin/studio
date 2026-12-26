import type { NavigationItem } from '@zjarlin/navigation/menu'
import { checkPermi } from '@zjarlin/ui-ports/host'
import { createTranslator } from '@zjarlin/i18n/host'
import { toIntText } from '@zjarlin/ui-foundation/value/id'
import { computed, ref } from 'vue'
import { sidebarMenuAdminMessages } from './messages'
import type { SidebarContextMenuItem, SidebarMenuRef, SidebarMenuTarget } from './types'

export interface SidebarMenuAdminOptions {
    /** 编辑与新建都复用视图管理的同一个表单，宿主只负责打开它。 */
    onEditMenu?: (target: SidebarMenuTarget) => void
    /** 打开「移入分组」弹窗；系统菜单与运行期资源由弹窗按身份选择写通道。 */
    onGroupMenu?: (target: SidebarMenuTarget) => void
    /** 目标上级的编号（字符串形态；`'0'` = 主类目）。 */
    onCreateMenu?: (parentId: string) => void
    /**
     * 新建/编辑成功后刷新宿主侧栏。
     *
     * 侧栏数据来源各宿主不同（重新取权限快照并重建动态路由 / 重新拉导航树），
     * 这一层不猜数据通道，只在这里等宿主刷完再收尾。
     */
    onSaved?: () => void | Promise<void>
}

/**
 * 侧栏菜单快捷管理：编辑（名称、图标、路由、排序、上级一次改完）、新建同级/子级。
 *
 * 只做「菜单域」的判定与命令映射，定位与关闭在 `@zjarlin/ui-overlay/context-menu`：
 * 那一层不认识菜单，也不该为了复用被拖进系统权限。这里持有的是
 * 「哪条菜单被右键、当前用户能不能改它、点的是哪个命令」。
 *
 * 不维护第二份菜单编辑器：所有字段都在视图管理同一张表单里，提交走同一组接口。
 * 权限判定走 `@zjarlin/ui-ports/host` 的权限端口，数据与路由刷新由宿主回调注入，
 * 因此不同壳可以共用同一份实现。
 */
export function useSidebarMenuAdmin(options: SidebarMenuAdminOptions = {}) {
    // 词条先查宿主，查不到回落到本模块自带的文案；不往 `@ui-kit` 的公共词表里塞系统域键。
    const translate = createTranslator()
    const zh = sidebarMenuAdminMessages['zh-CN'] as Record<string, string>
    const tr = (key: keyof (typeof sidebarMenuAdminMessages)['zh-CN']): string =>
        translate(key, zh[key])

    const visible = ref(false)
    const x = ref(0)
    const y = ref(0)
    const target = ref<SidebarMenuTarget>()

    const canUpdate = () => checkPermi(['system:menu:update'])
    const canCreate = () => checkPermi(['system:menu:create'])
    const canWriteRuntimeResource = () => checkPermi(['runtime_resource:update'])
    // 编号是字符串（`BIGINT` 的读接口形态）；`toIdText` 同时挡住运行期资源的
    // `runtime-resource:<code>` 身份与空值，不再用 `Number.isSafeInteger` 判数字。
    const isSystemMenu = (node: SidebarMenuTarget) =>
        !node.runtimeResource && toIntText(node.menuId) !== undefined

    const items = computed<SidebarContextMenuItem[]>(() => {
        const entries: SidebarContextMenuItem[] = []
        const node = target.value
        const editAllowed = node !== undefined && (node.runtimeResource
            ? canWriteRuntimeResource()
            : isSystemMenu(node) && canUpdate())
        // 「移入分组」对两类节点都成立：系统菜单改 `parent_id`，
        // 运行期资源改 `definition.menu.parentPath`。权限也按类型分流。
        const groupAllowed = node !== undefined && (node.runtimeResource
            ? canWriteRuntimeResource()
            : isSystemMenu(node) && canUpdate())
        if (editAllowed) {
            entries.push({
                key: 'edit',
                label: tr('sidebarMenuAdmin.edit'),
                icon: 'ep:edit-pen'
            })
        }
        if (groupAllowed) {
            entries.push({
                key: 'move-to-group',
                label: tr('sidebarMenuAdmin.moveToGroup'),
                icon: 'ep:folder-opened',
                divided: entries.length > 0
            })
        }
        if (canCreate() && node !== undefined && isSystemMenu(node)) {
            entries.push({
                key: 'create-sibling',
                label: tr('sidebarMenuAdmin.createSibling'),
                icon: 'ep:plus',
                divided: entries.length > 0
            })
            entries.push({
                key: 'create-child',
                label: tr('sidebarMenuAdmin.createChild'),
                icon: 'ep:folder-add'
            })
        }
        return entries
    })

    const close = () => {
        visible.value = false
    }

    /** 右键命中：`item.data` 由宿主导航树塞入菜单身份，静态路由没有身份就不弹。 */
    const open = (item: NavigationItem, event: MouseEvent): boolean => {
        const source = item.data as SidebarMenuRef | undefined
        // 运行期资源没有菜单编号，它的身份是 `runtimeResource`；两者都没有就是静态路由。
        if (!source || (!source.menuId && !source.runtimeResource)) return false
        // 先落身份再算命令：`items` 是按「这条节点能做什么」算的，
        // 权限不足时它是空数组，右键就不会弹一个空菜单。
        target.value = { ...source, label: item.label }
        if (items.value.length === 0) {
            target.value = undefined
            return false
        }
        x.value = event.clientX
        y.value = event.clientY
        visible.value = true
        return true
    }

    const handleSelect = (key: string) => {
        const node = target.value
        close()
        if (!node) return
        const menuId = toIntText(node.menuId)
        if (key === 'edit') {
            options.onEditMenu?.(node)
        } else if (key === 'move-to-group') {
            options.onGroupMenu?.(node)
        } else if (key === 'create-sibling') {
            // 根的 `menuParentId` 由 `catalog.mjs` 写成 `'0'`（与表单的「主类目」同形），
            // 不再补数字 0：两个形状混用会让选择器回填空白。
            if (menuId !== undefined) options.onCreateMenu?.(toIntText(node.menuParentId) ?? '0')
        } else if (key === 'create-child') {
            if (menuId !== undefined) options.onCreateMenu?.(menuId)
        }
    }

    /** 新建/编辑成功后由宿主表单回调；侧栏刷新交给宿主，这一层不碰接口与路由。 */
    const handleSaved = async () => {
        await options.onSaved?.()
    }

    return {
        visible,
        x,
        y,
        items,
        target,
        open,
        close,
        handleSelect,
        handleSaved
    }
}
