import { computed, ref } from 'vue'
import { checkPermi } from '@ui-kit/host'
import { createTranslator } from '@zjarlin/i18n/host'
import type { NavigationItem } from '@ui-kit/components/navigation-menu'
import { sidebarMenuAdminMessages } from './messages'
import type { SidebarContextMenuItem, SidebarMenuRef, SidebarMenuTarget } from './types'

export interface SidebarMenuAdminOptions {
  /** 编辑与新建都复用视图管理的同一个表单，宿主只负责打开它。 */
  onEditMenu?: (menuId: number) => void
  onCreateMenu?: (parentId: number) => void
  /** 「移入分组 / 新建分组并移入」：宿主打开分组弹窗，命令本身在那边发。 */
  onGroupMenu?: (target: SidebarMenuTarget) => void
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
 * 只做「菜单域」的判定与命令映射，定位与关闭在 `@ui-kit/components/context-menu`：
 * 那一层不认识菜单，也不该为了复用被拖进系统权限。这里持有的是
 * 「哪条菜单被右键、当前用户能不能改它、点的是哪个命令」。
 *
 * 不维护第二份菜单编辑器：所有字段都在视图管理同一张表单里，提交走同一组接口。
 * 权限判定走 `@ui-kit/host` 的权限端口，数据与路由刷新由宿主回调注入，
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
  // 运行期资源的写权限是它自己登记的那一位（`runtime_resource:update`），
  // 与 `system:menu:*` 是两套：把它们混成一个判据，管理员会被要求「有菜单权限」
  // 才能给资源分组，而两者在后台是分开授的。
  const canWriteRuntimeResource = () => checkPermi(['runtime_resource:update'])

  /**
   * 这条节点能不能用「菜单域」的写命令。
   *
   * 系统菜单看 `menuId`（数字主键），运行期资源看 `runtimeResource`（字符串身份）——
   * 后者在 `system_menu` 里没有行，`update` / `change-parent` 会回 400「树节点不存在」，
   * 所以它的编辑/分组走资源登记自己的写通道（`runtime_resource` 的 update）。
   */
  const isSystemMenu = (node: SidebarMenuTarget) => Number.isSafeInteger(node.menuId)
  const isRuntimeResource = (node: SidebarMenuTarget) => Boolean(node.runtimeResource)

  const items = computed<SidebarContextMenuItem[]>(() => {
    const entries: SidebarContextMenuItem[] = []
    const node = target.value
    const editAllowed = canUpdate() && node !== undefined && isSystemMenu(node)
    if (editAllowed) {
      entries.push({
        key: 'edit',
        label: tr('sidebarMenuAdmin.edit'),
        icon: 'ep:edit-pen'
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
    // 分组对两类节点都成立，但走的是两条不同的写通道（见 `useSidebarMenuGroup`）。
    const groupAllowed = node !== undefined
      && (isRuntimeResource(node) ? canWriteRuntimeResource() : canUpdate())
    if (groupAllowed) {
      entries.push({
        key: 'move-to-group',
        label: tr('sidebarMenuAdmin.moveToGroup'),
        icon: 'ep:folder-opened',
        divided: entries.length > 0
      })
    }
    return entries
  })

  const close = () => {
    visible.value = false
  }

  /** 右键命中：`item.data` 由宿主导航树塞入菜单身份，静态路由没有身份就不弹。 */
  const open = (item: NavigationItem, event: MouseEvent) => {
    const source = item.data as SidebarMenuRef | undefined
    // 运行期资源没有数字 `menuId`，它的身份是 `runtimeResource`；两者都没有就是静态路由。
    if (!source || (!source.menuId && !source.runtimeResource)) return
    // 先落身份再算命令：`items` 是按「这条节点能做什么」算的，
    // 权限不足时它是空数组，右键就不会弹一个空菜单。
    target.value = { ...source, label: item.label }
    if (items.value.length === 0) {
      target.value = undefined
      return
    }
    x.value = event.clientX
    y.value = event.clientY
    visible.value = true
  }

  const handleSelect = (key: string) => {
    const node = target.value
    close()
    if (!node) return
    if (key === 'edit') {
      if (node.menuId) options.onEditMenu?.(node.menuId)
    } else if (key === 'create-sibling') {
      if (node.menuId) options.onCreateMenu?.(node.menuParentId ?? 0)
    } else if (key === 'create-child') {
      if (node.menuId) options.onCreateMenu?.(node.menuId)
    } else if (key === 'move-to-group') {
      options.onGroupMenu?.(node)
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
