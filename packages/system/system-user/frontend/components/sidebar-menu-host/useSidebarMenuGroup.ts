import { defaultTreeProps, withoutSubtree } from '@zjarlin/tree-kit/shared'
import { checkPermi, message } from '@ui-kit/host'
import { resolveSystemServices } from '@ui-kit/system-services/services'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { createTranslator } from '@zjarlin/i18n/host'
import { RuntimeCrudService } from '@zjarlin/runtime-crud-ui/shared'
import { ref } from 'vue'
import {
    ROOT_GROUP_ID,
    applyGroupToDefinition,
    directoryTreeOf,
    groupPathError,
    toRootPath,
    type MenuGroupNode
} from './menu-group.mjs'
import { sidebarMenuAdminMessages } from './messages'
import type { SidebarMenuTarget } from './types'

export interface SidebarMenuGroupOptions {
    /** 保存成功后刷新宿主侧栏（与编辑/新建/排序同一条通道）。 */
    onSaved?: () => void | Promise<void>
}

/** `GET /system/menu/list` 的一行（只用分组需要的几位）。 */
interface MenuRow {
    id: number | string
    name?: string
    type?: number
    path?: string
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
 * | 运行期资源（`runtime-resource:<code>`） | `runtime_resource.definition` 里的 `menu.parentPath`（**目录绝对路径**，不是 id） | `runtime_resource` 自己的 update |
 *
 * 只做前者的话，「基础设施」下那一串（工单、保养计划、巡检…）永远分不了组 ——
 * 而它们恰好是最需要分组的一批。后者不能走 `change-parent`：那些节点在
 * `system_menu` 里没有行，`change-parent` 会回 400「树节点不存在」。
 *
 * ## 为什么对话框里认「路径」而不是「名字」
 *
 * 运行期资源的上级存的是目录**绝对路径**（`/infra`），而候选树里每一行也都能算出
 * 自己的绝对路径（`absoluteMenuPath()`）。于是「当前挂在哪」与「要挂到哪」是同一个
 * 坐标系，不需要靠中文名反查 —— 名字一改、或者库里存在同名目录，名字匹配就会
 * 静默指错（旧的 `findParent()` 取数组第一个）。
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

    /**
     * 运行期资源此刻挂在哪个目录下。
     *
     * 定义里存的是目录**绝对路径**（`/infra`），候选树里每行也带自己的绝对路径，
     * 所以这里是同坐标系比对。路径存在但目录行不在候选里（例如目录被删了、
     * 或只是一个占位目录）时返回 `ROOT_GROUP_ID`：对话框里显示「不分组」，
     * 比显示一个点不动的 id 诚实。
     */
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
            const menu = (document as { menu?: { parentPath?: unknown } })?.menu
            const path = typeof menu?.parentPath === 'string' ? menu.parentPath.trim() : ''
            if (path === '') return ROOT_GROUP_ID
            return flatten(tree).find((entry) => entry.path === path)?.id ?? ROOT_GROUP_ID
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
            // `GET /system/menu/list` 一份就够：它给的是纯标量全量行（含 `type` /
            // `path` / `parentId`），既有「这条是不是目录」，也能算出每行的**绝对路径**
            // —— 运行期资源的 `menu.parentPath` 要与后者比对。以前的 `simple-list`
            // 只有 id/name/parentId，为了判定目录还得再拉一次，两份形状还得对齐。
            //
            // 候选**不按 `visible` 过滤**：详情页目录（`visible = false`）照样可以当分组容器
            // ——「移入分组」改的是 `parent_id`，与侧栏显隐无关；在这里按 `visible` 剪枝
            // 会让人没法把页面挂到详情页目录下，而那种目录点不开却是合法的父级。
            const rows = await (menu.getMenuList({}) as Promise<MenuRow[]>)
            const typed: MenuRow[] = Array.isArray(rows) ? rows : []
            // 类型不靠断言：`MenuGroupNode` 声明在 `menu-group.d.mts`，`withoutSubtree`
            // 只要求 `{ id, children }`，多带的一位 `path` 原样透传。
            const tree = withoutSubtree(directoryTreeOf(typed), node.menuId)
            // 根节点也要满足 `MenuGroupNode`：它对**每个**节点都要求 `path`
            // （`groupPathOf()` 就靠这个字段拼绝对路径）。根是「不分组」的哨兵，
            // 路径给空串，含义与 `groupPathOf(ROOT_GROUP_ID) === ''` 逐字一致。
            groups.value = [{ id: ROOT_GROUP_ID, name: tr('sidebarMenuAdmin.groupRoot'), path: '', children: tree }]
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
        const rootPath = toRootPath(groupPath.value)
        // 同名或同路径的目录已经存在就直接用它：`createMenu` 允许同名重复行，
        // 静默建第二份会让「移入分组」之后的侧栏出现两个一样的入口。
        const existing = flatten(groups.value).find(
            (entry) => entry.name === name || entry.path === rootPath
        )
        if (existing) return existing
        const siblings = flatten(groups.value).filter((entry) => entry.id !== ROOT_GROUP_ID)
        const created = (await menu.createMenu({
            name,
            path: rootPath,
            type: 1,
            parentId: 0,
            sort: (siblings.length + 1) * 10,
            visible: true,
            keepAlive: true
        })) as { id?: number | string } | boolean
        const id = typeof created === 'object' && created !== null ? created.id : undefined
        if (id === undefined || id === null) throw new Error(tr('sidebarMenuAdmin.groupFailed'))
        // 新目录是根节点，它的绝对路径就是刚提交的那一段。
        const node: MenuGroupNode = { id: Number(id), name, path: rootPath }
        // 立刻并入候选树：紧接着的「取分组名」与「移到这笔新目录下」都要读它。
        const root = groups.value.find((entry) => String(entry.id) === ROOT_GROUP_ID)
        if (root) root.children = [...(root.children ?? []), node]
        else groups.value = [...groups.value, node]
        return node
    }

    /**
     * 目标目录的**绝对路径**（运行期资源写的就是这个值）。
     *
     * 空串 = 顶层：`applyGroupToDefinition()` 收到空串会摘掉 `menu.parentPath`。
     */
    const groupPathOf = (id: number | string) => {
        if (String(id) === ROOT_GROUP_ID) return ''
        const found = flatten(groups.value).find((entry) => String(entry.id) === String(id))
        if (!found) throw new Error(tr('sidebarMenuAdmin.groupMissing'))
        if (typeof found.path !== 'string' || found.path === '') {
            // 目录行没有可拼的路径（`path` 为空）时不能猜一个：猜出来的值写进
            // `menu.parentPath` 之后，装配侧会按它建一个空占位目录 —— 比报错更难查。
            throw new Error(tr('sidebarMenuAdmin.groupMissing'))
        }
        return found.path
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
                const next = applyGroupToDefinition(String(row.definition ?? ''), groupPathOf(parentId))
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
