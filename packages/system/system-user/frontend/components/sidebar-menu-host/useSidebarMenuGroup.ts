import { defaultTreeProps, listToTree, withoutSubtree } from '@studio/common/infra/tree-kit/shared'
import { checkPermi, message } from '@ui-kit/host'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { createTranslator } from '@zjarlin/i18n/host'
import { RuntimeCrudService } from '@zjarlin/runtime-crud-ui/shared'
import { ref } from 'vue'
import {
    ROOT_GROUP_ID,
    applyGroupToDefinition,
    groupPathError,
    toRootPath
} from './menu-group.mjs'
import { sidebarMenuAdminMessages } from './messages'
import type { SidebarMenuTarget } from './types'

export interface SidebarMenuGroupOptions {
    /** 保存成功后刷新宿主侧栏（与编辑/新建/排序同一条通道）。 */
    onSaved?: () => void | Promise<void>
}

interface MenuGroupNode {
    id: number | string
    name: string
    children?: MenuGroupNode[]
}

interface SimpleMenu {
    id: number | string
    name: string
    parentId?: number | string | null
}

/**
 * 侧栏「分组」：把一条菜单挂到某个目录下，或者先建目录再挂进去。
 *
 * ## 为什么不是改 `parentId` 就完事
 *
 * 侧栏里有两类节点，它们的「上级」存在**两个不同的地方**：
 *
 * | 节点 | 上级在哪 | 改它的端点 |
 * | --- | --- | --- |
 * | 系统菜单（`system_menu` 的行） | `system_menu.parent_id` | `PUT /system/menu/change-parent` |
 * | 运行期资源（`runtime-resource:<code>`） | `runtime_resource.definition` 里的 `menu.parent`（**名字**，不是 id） | `runtime_resource` 自己的 update |
 *
 * 只做前者的话，「基础设施」下那一串（工单、保养计划、巡检…）永远分不了组 ——
 * 而它们恰好是最需要分组的一批。后者不能走 `change-parent`：那些节点在
 * `system_menu` 里没有行，`change-parent` 会回 400「树节点不存在」。
 *
 * ## 为什么「新建分组」也在这里
 *
 * 管理员想分组时，多数情况是「先有个组，再往里放」。让他在两处（视图管理建目录、
 * 右键移入）来回跳，等于把一次操作拆成两次上下文切换。这里建的是普通目录行
 * （`type: 1`），建完立刻把目标挂进去；失败时任一步都不留半成品 —— 顺序是先建组、
 * 再挂靠，挂靠失败会把刚建的组删掉。
 */
export function useSidebarMenuGroup(options: SidebarMenuGroupOptions = {}) {
    const { menu } = resolveSystemServices()
    // 运行期资源的登记读写走它自己的契约；没装这个包时 `undefined`，
    // 只有真正对运行期资源分组时才会用到，因此不做启动期强校验。
    const runtimeCrud = useService<RuntimeCrudService>(RuntimeCrudService, { optional: true })
    const translate = createTranslator()
    const zh = sidebarMenuAdminMessages['zh-CN'] as Record<string, string>
    const tr = (key: keyof (typeof sidebarMenuAdminMessages)['zh-CN']): string =>
        translate(key, zh[key])

    const visible = ref(false)
    const loading = ref(false)
    const saving = ref(false)
    const error = ref('')
    const target = ref<SidebarMenuTarget>()
    const groups = ref<MenuGroupNode[]>([])
    const selected = ref<number | string>(ROOT_GROUP_ID)
    /** 新建分组时才用到的两个字段。 */
    const creating = ref(false)
    const groupName = ref('')
    const groupPath = ref('')

    /** 运行期资源改的是 `runtime_resource.definition`，权限也是它自己的那一位。 */
    const isRuntimeResource = () => Boolean(target.value?.runtimeResource)

    const runtimeAdapter = (): RuntimeCrudService => {
        if (!runtimeCrud) throw new Error(tr('sidebarMenuAdmin.groupFailed'))
        return runtimeCrud
    }

    /**
     * 这条节点能不能分组。
     *
     * 系统菜单要 `system:menu:update`；运行期资源要 `runtime_resource:update`
     * —— 后端对这两类节点用的就是这两套权限，前端提前判一次只是不让用户点了才吃 403。
     */
    const canGroup = (item: SidebarMenuTarget | undefined) => {
        if (!item) return false
        if (item.runtimeResource) return checkPermi(['runtime_resource:update'])
        return Number.isSafeInteger(item.menuId) && checkPermi(['system:menu:update'])
    }

    const reset = () => {
        error.value = ''
        creating.value = false
        groupName.value = ''
        groupPath.value = ''
        groups.value = []
        selected.value = ROOT_GROUP_ID
    }

    const close = () => {
        visible.value = false
    }

    /** 运行期资源此刻挂在哪个目录下：定义里存的是名字，这里换回目录 id。 */
    const currentParentIdOf = async (node: SidebarMenuTarget, tree: MenuGroupNode[]) => {
        // `0` / `null` / 缺省都是「主类目」：主键里没有 0 这一行，所以必须换成 sentinel。
        if (!node.runtimeResource) {
            const parent = node.menuParentId
            return parent === undefined || parent === null || Number(parent) === 0
                ? ROOT_GROUP_ID
                : parent
        }
        try {
            const runtime = runtimeAdapter()
            const row = await runtime.definition(node.runtimeResource)
            const document: unknown = JSON.parse(String(row.definition ?? '{}'))
            const parent = (document as { menu?: { parent?: unknown } })?.menu?.parent
            const name = typeof parent === 'string' ? parent.trim() : ''
            if (name === '') return ROOT_GROUP_ID
            const flat = flatten(tree)
            return flat.find((entry) => entry.name === name)?.id ?? ROOT_GROUP_ID
        } catch {
            // 取不到定义不该挡住对话框：默认落在「不分组」，用户自己再挑一个。
            return ROOT_GROUP_ID
        }
    }

    const flatten = (nodes: readonly MenuGroupNode[]): MenuGroupNode[] =>
        nodes.flatMap((node) => [node, ...flatten(node.children ?? [])])

    /** 打开对话框：先拉一份「可作为分组的目录」清单，再定位当前归属。 */
    const open = async (node: SidebarMenuTarget) => {
        target.value = node
        reset()
        visible.value = true
        loading.value = true
        try {
            // `simple-list` 只有 id/name/parentId，判不出「这条是不是目录」；
            // `GET /system/menu/list` 是纯标量的全量行（含 `type` / `visible`），
            // 用它一次拿到树形所需的三个字段 + 类型位。两次请求都只在打开对话框时发。
            //
            // 候选**不按 `visible` 过滤**：详情页目录（`visible = false`）照样可以当分组容器
            // ——「移入分组」改的是 `parent_id`，与侧栏显隐无关；在这里按 `visible` 剪枝
            // 会让人没法把页面挂到详情页目录下，而那种目录点不开却是合法的父级。
            const [simple, rows] = await Promise.all([
                menu.getSimpleMenusList() as Promise<SimpleMenu[]>,
                menu.getMenuList({}) as Promise<Array<{ id: number | string; type?: number }>>
            ])
            const typed = Array.isArray(rows) ? rows : []
            const groupIds = new Set(
                typed.filter((row) => Number(row.type) === 1).map((row) => String(row.id))
            )
            const candidates = (Array.isArray(simple) ? simple : []).filter((row) =>
                groupIds.has(String(row.id))
            )
            // 正在分组的目录不能在候选里出现：挂到自己或自己子树下后端会 400，
            // 但那时用户已经填完整个对话框了 —— 提前摘掉更省事。
            const tree = withoutSubtree(listToTree(candidates), node.menuId) as MenuGroupNode[]
            groups.value = [{ id: ROOT_GROUP_ID, name: tr('sidebarMenuAdmin.groupRoot'), children: tree }]
            selected.value = await currentParentIdOf(node, tree)
        } catch (failure) {
            error.value = `${tr('sidebarMenuAdmin.groupLoadFailed')} ${failure instanceof Error ? failure.message : ''}`.trim()
        } finally {
            loading.value = false
        }
    }

    /** 新建分组：目录行，根节点，path 以 `/` 开头（后端对根节点的硬要求）。 */
    const createGroup = async (): Promise<MenuGroupNode> => {
        const name = groupName.value.trim()
        if (name === '') throw new Error(tr('sidebarMenuAdmin.groupNameRequired'))
        const pathError = groupPathError(groupPath.value)
        if (pathError !== null) throw new Error(pathError)
        const existing = flatten(groups.value).find((entry) => entry.name === name)
        if (existing) return existing
        const siblings = flatten(groups.value).filter((entry) => entry.id !== ROOT_GROUP_ID)
        const created = (await menu.createMenu({
            name,
            path: toRootPath(groupPath.value),
            type: 1,
            parentId: 0,
            sort: (siblings.length + 1) * 10,
            visible: true,
            keepAlive: true,
            alwaysShow: true
        })) as { id?: number | string } | boolean
        const id = typeof created === 'object' && created !== null ? created.id : undefined
        if (id === undefined || id === null) throw new Error(tr('sidebarMenuAdmin.groupFailed'))
        const node: MenuGroupNode = { id: Number(id), name }
        // 立刻并入候选树：紧接着的「取分组名」与「移到这笔新目录下」都要读它。
        const root = groups.value.find((entry) => String(entry.id) === ROOT_GROUP_ID)
        if (root) root.children = [...(root.children ?? []), node]
        else groups.value = [...groups.value, node]
        return node
    }

    const groupNameOf = (id: number | string) => {
        if (String(id) === ROOT_GROUP_ID) return ''
        const found = flatten(groups.value).find((entry) => String(entry.id) === String(id))
        if (!found) throw new Error(tr('sidebarMenuAdmin.groupMissing'))
        return found.name
    }

    const submit = async () => {
        const node = target.value
        if (!node || !canGroup(node)) return
        saving.value = true
        error.value = ''
        let createdGroup: MenuGroupNode | undefined
        try {
            const parentId = creating.value ? (createdGroup = await createGroup()).id : selected.value
            if (node.runtimeResource) {
                const runtime = runtimeAdapter()
                const row = await runtime.definition(node.runtimeResource)
                const next = applyGroupToDefinition(String(row.definition ?? ''), groupNameOf(parentId))
                await runtime.saveDefinition(
                    node.runtimeResource,
                    JSON.parse(next) as Record<string, unknown>
                )
                message.success(tr(creating.value ? 'sidebarMenuAdmin.groupCreated' : 'sidebarMenuAdmin.groupMoved'))
            } else {
                const nodeId = Number(node.menuId)
                const target0 = String(parentId) === ROOT_GROUP_ID ? 0 : Number(parentId)
                const saved = await menu.changeParent({ nodeId, parentId: target0 })
                if (!saved) throw new Error(tr('sidebarMenuAdmin.groupFailed'))
                message.success(tr(creating.value ? 'sidebarMenuAdmin.groupCreated' : 'sidebarMenuAdmin.groupMoved'))
            }
            visible.value = false
            await options.onSaved?.()
        } catch (failure) {
            // 新建的组没挂上就删掉：留一个空目录等于给侧栏塞一条点不动的入口。
            if (createdGroup && createdGroup.id !== ROOT_GROUP_ID) {
                try {
                    await menu.deleteMenu(Number(createdGroup.id))
                } catch {
                    // 回滚失败不掩盖原始错误：真正的失败原因在下面这条提示里。
                }
            }
            error.value = failure instanceof Error ? failure.message : tr('sidebarMenuAdmin.groupFailed')
        } finally {
            saving.value = false
        }
    }

    return {
        visible,
        loading,
        saving,
        error,
        target,
        groups,
        selected,
        creating,
        groupName,
        groupPath,
        defaultTreeProps,
        isRuntimeResource,
        open,
        close,
        submit
    }
}
