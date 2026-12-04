<!--
  工作台左侧的双栏导航：第一栏是根（画面 / 图元工坊 / 接口库），第二栏起是 Finder 分栏。

  为什么不再用卡片矩阵：图元、画面一多，矩阵只能靠滚动和搜索找东西，层级关系完全消失。
  分栏把「我在哪一层、旁边还有什么」一直摆在屏幕上，目录又允许用户自己建任意多层，
  所以目录结构跟着租户布局落库，而不是写死几个固定分类。

  这里只做「把数据摆成树 + 把操作翻译成事件」：读写资产、切工具、存布局都在宿主侧，
  组件本身不碰 HTTP。

  进入画面、在画面之间切换都不改折叠状态：折起与否只由用户点图标栏顶部的折叠按钮决定，
  目录不会因为「点了一下画面」自己消失（找下一张图时最烦的就是它刚收起来又要再点开）。

  单击一条条目就是「打开它」：画面直接进画布，图元弹图元编辑器（与画布上点节点同一语义）。
  选中态只负责高亮；「打开」另发一条事件，因为选中没变化时 `Finder` 不再发 `select`，
  用户关掉编辑器再点同一条会静默无反应。
-->
<script setup lang="ts">
import {
    Box,
    DArrowLeft,
    DArrowRight,
    EditPen,
    Folder,
    FolderAdd,
    Grid,
    Link,
    Monitor,
    Picture,
    StarFilled
} from '@element-plus/icons-vue'
import { useI18n } from '@scada-host/host/i18n.ts'
import type { WorkshopTab, WorkspaceTool } from '@scada-host/workspace/contracts.ts'
import type { ScadaResource, ScadaView } from '@scada-host/workspace/view-store.ts'
import { buildColumns, Finder, selectedNodes, type FinderNode } from '@zjarlin/finder'
import { IconRail, type IconRailEntry } from '@zjarlin/icon-rail'
import { flattenGroups, groupSymbols } from '@scada-kernel/graphics/symbol-taxonomy.mjs'
import { ElIcon, ElMessageBox } from 'element-plus'
import { computed, nextTick, ref, watch } from 'vue'
import WorkspaceContextMenu from './WorkspaceContextMenu.vue'
import type { ContextMenuItem } from './context-menu.ts'
import {
    buildExplorerNodes,
    createFolder,
    folderChain,
    folderOptions,
    nodeChain,
    normalizeFolderName,
    placeItem,
    removeFolder,
    renameFolder,
    renameSymbolCategory,
    type ExplorerItem,
    type ExplorerRoot,
    type ExplorerTree
} from './explorer-tree.mjs'
import type { NodeData } from './types.ts'

const props = defineProps<{
    views: ScadaView[]
    /** 当前打开的图纸；分栏据此展开到它所在的那一栏。 */
    selectedViewId: string
    startViewId: string
    tool: WorkspaceTool
    workshopTab: WorkshopTab
    /** 宿主实际提供的工具；没提供的根不渲染，避免点了必失败。 */
    tools: WorkspaceTool[]
    tree: ExplorerTree
    disabled: boolean
    canManage: boolean
    /** 宿主没有画面回收站时不显示入口。 */
    canRecycle?: boolean
    symbolLibrary?: boolean
    apiLibrary?: boolean
    /** 租户资产清单（与工坊共用同一份缓存）：树里只取图元与接口两个分区。 */
    assets?: ScadaResource[]
    /** 右侧工坊当前选中的图元/接口标识；从那边点进来时把分栏也展开到同一条。 */
    selectedAssetCode?: string
}>()
const emit = defineEmits<{
    'update:tree': [tree: ExplorerTree]
    selectView: [id: string]
    selectAsset: [code: string]
    /** 打开一条图元：宿主据此弹出图元编辑器（与画布上点节点同一动作）。 */
    openSymbol: [code: string]
    selectTool: [tool: WorkspaceTool, tab?: WorkshopTab]
    viewCommand: [command: 'rename' | 'duplicate' | 'delete', view: ScadaView]
    create: []
    recycle: []
}>()

const { t } = useI18n()

const ROOT_ICONS = { views: Monitor, symbols: Grid, apis: Link, models: Box } as const

const railItems = computed<IconRailEntry[]>(() => {
    const items: IconRailEntry[] = []
    if (props.tools.includes('drawing') || props.tools.includes('views')) {
        items.push({ id: 'views', label: t('scada.views') })
    }
    if (props.tools.includes('workshop')) {
        items.push({
            id: 'symbols',
            label: t('scada.workshopSymbols'),
            disabled: props.symbolLibrary === false
        })
        items.push({ id: 'apis', label: t('scada.workshopApis'), disabled: props.apiLibrary === false })
        items.push({ id: 'models', label: t('scada.workshopModels') })
    }
    return items
})

/** 当前工具对应的根；工坊靠页签区分两个根，其余工具都落回「画面」。 */
const activeRoot = computed<string>(() => {
    if (props.tool === 'workshop') return props.workshopTab
    if (props.tool === 'drawing' || props.tool === 'views') return 'views'
    return ''
})

// 打开变量/设备等工具时没有高亮根，但分栏继续显示上一次的根：清空会让侧栏突然空掉。
const shownRoot = ref<ExplorerRoot>('views')
watch(
    activeRoot,
    (value) => {
        if (value === 'views' || value === 'symbols' || value === 'apis' || value === 'models') shownRoot.value = value
    },
    { immediate: true }
)

/**
 * 目录栏是否折起：**只**由用户点折叠按钮决定。
 *
 * 早先的做法是「进入画布 / 画布内换画面就自动收起」，理由是画布该占满这一屏。实际用起来
 * 恰恰相反：用户正在按目录一张张看画面，每次点完画面目录就自己合上，得再点一次展开才能
 * 挑下一张，来回两步都花在同一个按钮上。所以自动收起整条去掉，工具、选中画面、深链接
 * 都不再改动折叠状态（换浏览器也不残留：状态本来就不落库，只是组件内的一次点击）。
 */
const collapsed = ref(false)

const showPanel = computed(() => !collapsed.value)
const modelRoot = computed(() => shownRoot.value === 'models')
const modelEntries = ref<ExplorerItem[]>([])
const modelLoadError = ref('')
watch(
    modelRoot,
    async (active) => {
        if (!active || modelEntries.value.length) {
            return
        }
        try {
            const { modelCatalog } = await import('@scada-3d/graphics/model-library/models.catalog.mjs')
            modelEntries.value = modelCatalog.map((model) => ({
                code: model.id,
                label: model.name,
                category: model.cat,
                categoryLabel: model.category
            }))
            modelLoadError.value = ''
        } catch (cause) {
            modelLoadError.value = cause instanceof Error ? cause.message : String(cause)
        }
    },
    { immediate: true }
)

/** 折叠按钮：图标栏顶部常驻，展开与收起是同一个位置，不另造第二个入口。 */
function toggleCollapsed() {
    collapsed.value = !collapsed.value
}

function contentOf(asset: ScadaResource): Record<string, unknown> {
    return (asset.content ?? {}) as Record<string, unknown>
}

/** 分栏条目：画面取视图列表，图元/接口取共享资产缓存（只取各自分区）。 */
const entries = computed<ExplorerItem[]>(() => {
    if (shownRoot.value === 'views') {
        return props.views.map((view) => ({
            code: view.id,
            label: view.name,
            // 历史只读画面不能进编辑器，和旧导航一样置灰但仍可见。
            disabled: view.editor !== 'drawing'
        }))
    }
    if (modelRoot.value) return modelEntries.value
    const kind = shownRoot.value === 'symbols' ? 'SYMBOL' : 'API'
    const list = (props.assets ?? []).filter((asset) => asset.kind === kind)
    // 资产种类是 `API`；`HTTP_REQUEST` 是事件动作类型，拿它过滤只会得到空列表。
    // 接口没有分类，也不做二层分组：直接按资产顺序铺开。
    if (kind !== 'SYMBOL') return list.map((asset) => ({ code: asset.code, label: asset.name }))

    // 图元的分类与设备族是资产自带的元数据，中文名与分组顺序来自 kernel 的同一份词典
    // （画布调色板、图元工坊与这里共用，不在本组件里再维护第二套映射）。
    // 先分组再拍平：这样条目顺序就是「分类顺序 → 设备族条数」的顺序，
    // `buildExplorerNodes` 只需按出现顺序归堆，不用自己会排序。
    const symbols = list.map((asset) => ({
        code: asset.code,
        label: asset.name,
        category: String(contentOf(asset).category ?? ''),
        equipmentType: String(contentOf(asset).equipmentType ?? '')
    }))
    return flattenGroups(groupSymbols(symbols, { otherLabel: t('scada.symbolsNoFamily') }))
})

const nodes = computed<FinderNode[]>(() =>
    buildExplorerNodes({
        root: shownRoot.value,
        items: entries.value,
        tree: props.tree,
        uncategorizedLabel: t('scada.explorerUncategorized')
    })
)

const path = ref<string[]>([])

/**
 * 外部选中（打开某张画面、切根）时把分栏展开到它那一层；用户自己点目录不改这条路径。
 *
 * 按**已渲染的树**反查祖先链，而不是按 `tree.placement`（它只知道目录）：
 * 图元条目的上一层是分类、再上一层可能是设备族，那两层来自资产元数据、不落库。
 * 用目录链拼出来的路径会缺这两级，`resolvePath` 在根层就断掉 —— 症状是
 * 点一个图元后左侧分栏从三栏塌回一栏，而右侧列表仍高亮着同一条。
 */
function selectionPath(): string[] {
    const root = shownRoot.value
    if (root === 'views' && !props.selectedViewId) return []
    const code = root === 'views' ? props.selectedViewId : props.selectedAssetCode
    return code ? nodeChain(nodes.value, `${root}:${code}`) : []
}
watch(
    [shownRoot, () => props.selectedViewId, () => props.selectedAssetCode, modelEntries],
    () => {
        path.value = selectionPath()
    },
    { immediate: true, deep: true }
)

// 树本身变了（布局首次到达、删目录）只在「当前路径已经走不通」时重算：
// 改名与移动都保留目录 id，用户正站在那一栏时不该被弹回已打开的画面。
watch(
    () => props.tree,
    () => {
        const broken = path.value.some(
            (segment) =>
                segment.startsWith('folder:') &&
                folderChain(props.tree, shownRoot.value, segment.slice('folder:'.length)).length === 0
        )
        if (!path.value.length || broken) path.value = selectionPath()
    },
    { deep: true }
)

const rootLabel = computed(() => {
    const item = railItems.value.find((entry) => entry.id === shownRoot.value)
    return item?.label ?? ''
})

function onRootSelect(item: IconRailEntry) {
    // 收起状态下点图标栏：先展开再切根，否则「点了没变化」（同根同页签时工具根本不变）。
    collapsed.value = false
    if (item.id === 'views') {
        emit('selectTool', 'views')
        return
    }
    emit('selectTool', 'workshop', item.id as WorkshopTab)
}

const dataOf = (node: FinderNode): NodeData | null =>
    node.data && typeof node.data === 'object' ? (node.data as NodeData) : null

function isDirectory(node: FinderNode): boolean {
    const kind = dataOf(node)?.kind
    return kind === 'folder' || kind === 'category'
}

const selectedDirectory = computed(() => {
    const node = selectedNodes(nodes.value, path.value).at(-1)
    return node && isDirectory(node) ? node : null
})

function onSelect(node: FinderNode) {
    const data = dataOf(node)
    if (!data || data.kind !== 'item' || !data.code) return
    if (data.root === 'views') {
        emit('selectView', data.code)
        return
    }
    // 三个根共用「工作台」这一个工具：页签由分栏的根决定，条目另发一条给右侧列表高亮。
    emit('selectAsset', data.code)
    emit('selectTool', 'workshop', data.root === 'symbols' ? 'symbols' : data.root === 'apis' ? 'apis' : 'models')
}

function onOpen(node: FinderNode) {
    const data = dataOf(node)
    // 目录双击不展开第二层，选中已经足够（分栏本来就会展开下一栏）。
    if (!data) return
    onSelect(node)
    // 双击 / Enter 与单击同义：图元直接弹编辑器。单击那条走 `rowBindings`，
    // 因为「已经选中后再点同一行」不会产生 `select` 事件。
    if (data.kind === 'item' && data.root === 'symbols' && data.code) emit('openSymbol', data.code)
}

function iconOf(node: FinderNode) {
    const data = dataOf(node)
    if (!data) return Folder
    if (data.kind === 'folder' || data.kind === 'category') return Folder
    if (data.root === 'views') return Picture
    if (data.root === 'models') return Box
    return data.root === 'symbols' ? Grid : Link
}

const isStartup = (node: FinderNode) =>
    dataOf(node)?.root === 'views' && dataOf(node)?.code === props.startViewId

/* ── 右键菜单 ─────────────────────────────────────────────────────────── */

const menu = ref<{ open: boolean; x: number; y: number; node: FinderNode | null }>({
    open: false,
    x: 0,
    y: 0,
    node: null
})

const menuData = computed(() => (menu.value.node ? dataOf(menu.value.node) : null))

function openMenu(event: MouseEvent | Event, node: FinderNode | null) {
    if (modelRoot.value) {
        return
    }
    const pointer = event as MouseEvent
    menu.value = { open: true, x: pointer.clientX ?? 0, y: pointer.clientY ?? 0, node }
}

function closeMenu() {
    if (!menu.value.open) return
    menu.value = { ...menu.value, open: false, node: null }
}

const menuItems = computed<ContextMenuItem[]>(() => {
    if (!menu.value.open) return []
    const data = menuData.value
    const manage = props.canManage && !props.disabled
    if (!data) {
        return [
            { command: 'folder-create', label: t('scada.explorerNewFolder'), disabled: !manage },
            ...(shownRoot.value === 'views'
                ? [
                    { command: 'view-create', label: t('scada.viewCreate'), disabled: !manage },
                    ...(props.canRecycle === false
                        ? []
                        : [
                            {
                                command: 'view-recycle' as const,
                                label: t('scada.viewRecycleShort'),
                                disabled: !manage
                            }
                        ])
                ]
                : [])
        ]
    }
    if (data.kind === 'folder' || data.kind === 'category') {
        return [
            {
                command: 'folder-create',
                label: t('scada.explorerNewSubfolder'),
                disabled: !manage
            },
            { command: 'folder-rename', label: t('scada.explorerRename'), disabled: !manage },
            ...(data.kind === 'folder'
                ? [{
                    command: 'folder-delete',
                    label: t('scada.explorerDelete'),
                    disabled: !manage,
                    danger: true,
                    divided: true
                }]
                : [])
        ]
    }
    const view = data.root === 'views' ? props.views.find((item) => item.id === data.code) : null
    return [
        ...(view
            ? [
                { command: 'view-rename', label: t('scada.viewRename'), disabled: !manage },
                {
                    command: 'view-duplicate',
                    label: t('scada.viewDuplicate'),
                    disabled: !manage || view.editor !== 'drawing'
                }
            ]
            : []),
        {
            command: 'item-move',
            label: t('scada.explorerMoveTo'),
            disabled: !manage,
            divided: Boolean(view)
        },
        ...(view
            ? [
                {
                    command: 'view-delete' as const,
                    label: t('scada.viewDelete'),
                    disabled: !manage,
                    danger: true,
                    divided: true
                }
            ]
            : [])
    ]
})

function handleCommand(command: string) {
    const data = menuData.value
    const node = menu.value.node
    closeMenu()
    if (command === 'view-create') {
        emit('create')
        return
    }
    if (command === 'view-recycle') {
        emit('recycle')
        return
    }
    if (command === 'folder-create') {
        openNameDialog(data?.kind === 'folder' ? data.folderId ?? '' : '')
        return
    }
    if (command === 'folder-rename' && node && isDirectory(node)) {
        openNameDialog('', node)
        return
    }
    if (command === 'folder-delete' && data?.kind === 'folder') {
        deleteFolder(data.folderId ?? '')
        return
    }
    if (!node || !data || data.kind !== 'item' || !data.code) return
    const view = data.root === 'views' ? props.views.find((item) => item.id === data.code) : null
    if (command === 'item-move') {
        openMoveDialog(data.code)
        return
    }
    if (!view) return
    if (command === 'view-rename' || command === 'view-duplicate' || command === 'view-delete') {
        emit('viewCommand', command.slice(5) as 'rename' | 'duplicate' | 'delete', view)
    }
}

/** 以点击的分栏为准；左栏即使已有选中项，其空白处仍属于根目录。 */
function onBlankContextMenu(event: MouseEvent) {
    if (props.disabled) return
    const column = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-depth]') : null
    const depth = Number(column?.dataset.depth ?? 0)
    const parent = depth > 0 ? selectedNodes(nodes.value, path.value)[depth - 1] : null
    openMenu(event, parent ?? null)
}

/* ── 目录的新建 / 重命名 / 删除 ─────────────────────────────────────────── */

const nameDialog = ref({
    open: false,
    root: shownRoot.value,
    parentId: '',
    target: null as FinderNode | null,
    name: '',
    error: ''
})

function openNameDialog(parentId = '', target: FinderNode | null = null) {
    if (props.disabled || !props.canManage) {
        return
    }
    nameDialog.value = { open: true, root: shownRoot.value, parentId, target, name: target?.label ?? '', error: '' }
}

async function submitName() {
    const dialog = nameDialog.value
    if (props.disabled || !props.canManage || !dialog.open) {
        return
    }
    const name = normalizeFolderName(dialog.name)
    if (!name) {
        dialog.error = t('scada.explorerNameRequired')
        return
    }
    const targetId = dialog.target?.id
    const parentPath = dialog.parentId ? nodeChain(nodes.value, `folder:${dialog.parentId}`) : []
    const targetPath = targetId ? nodeChain(nodes.value, targetId) : []
    const missingTarget = targetId && !targetPath.length
    const missingParent = dialog.parentId && !parentPath.length
    if (dialog.root !== shownRoot.value || missingTarget || missingParent) {
        dialog.error = t('scada.explorerDirectoryUnavailable')
        return
    }
    if (name === dialog.target?.label) {
        dialog.open = false
        return
    }
    const siblingPath = targetId ? targetPath.slice(0, -1) : parentPath
    const siblings = buildColumns(nodes.value, siblingPath).at(-1)?.items ?? []
    const lowerName = name.toLowerCase()
    const duplicate = siblings.some((node) =>
        node.id !== targetId && isDirectory(node) && normalizeFolderName(node.label).toLowerCase() === lowerName
    )
    if (duplicate) {
        dialog.error = t('scada.explorerDuplicate')
        return
    }
    if (dialog.target) {
        const data = dataOf(dialog.target)
        const tree = data?.folderId
            ? renameFolder(props.tree, dialog.root, data.folderId, name)
            : renameSymbolCategory(props.tree, dialog.target.id, name)
        emit('update:tree', tree)
        dialog.open = false
        return
    }
    const result = createFolder(props.tree, dialog.root, { name, parentId: dialog.parentId })
    emit('update:tree', result.tree)
    dialog.open = false
    // 等父级传回新树后再展开，避免被目录检查重置选中项。
    await nextTick()
    if (shownRoot.value === dialog.root) {
        path.value = [...parentPath, `folder:${result.folder.id}`]
    }
}

/**
 * 删目录不删条目：子目录与条目一起提升到上一级。
 *
 * 这是刻意的：目录是用户整理出来的视图，删掉一层组织不代表要删内容；
 * 真正的删除都在条目自己的右键菜单里。
 */
async function deleteFolder(folderId: string) {
    if (props.disabled || !props.canManage) return
    try {
        await ElMessageBox.confirm(t('scada.explorerDeleteHint'), t('scada.explorerDelete'), {
            type: 'warning',
            appendTo: 'body',
            confirmButtonText: t('scada.explorerDelete'),
            cancelButtonText: t('scada.cancel')
        })
    } catch {
        // 取消不是错误：目录保持原样。
        return
    }
    emit('update:tree', removeFolder(props.tree, shownRoot.value, folderId))
}

/* ── 条目移动 ─────────────────────────────────────────────────────────── */

const moveDialog = ref({ open: false, code: '', label: '', folderId: '' })

const moveOptions = computed(() => {
    const current = moveDialog.value.code
        ? props.tree.placement[shownRoot.value]?.[moveDialog.value.code]
        : ''
    return folderOptions(props.tree, shownRoot.value, t('scada.explorerRootLevel')).map((option) => ({
        ...option,
        // 已经在这个目录里就没有「移动」这一步可做。
        disabled: option.id === (current ?? '')
    }))
})

function openMoveDialog(code: string) {
    if (props.disabled || !props.canManage) return
    const item = entries.value.find((entry) => entry.code === code)
    moveDialog.value = {
        open: true,
        code,
        label: item?.label ?? code,
        folderId: props.tree.placement[shownRoot.value]?.[code] ?? ''
    }
}

function submitMove() {
    const dialog = moveDialog.value
    emit('update:tree', placeItem(props.tree, shownRoot.value, dialog.code, dialog.folderId))
    dialog.open = false
}

const dragged = ref<NodeData | null>(null)
const dropTarget = ref('')

function clearDrag() {
    dragged.value = null
    dropTarget.value = ''
}

function rowBindings(node: FinderNode) {
    const data = dataOf(node)
    if (!data || modelRoot.value || props.disabled) return {}
    if (data.kind === 'item' && data.code) {
        // 图元的「单击即打开」挂在这一行上，而不是依赖 `select`：`Finder` 在选中
        // 没有变化时不发事件，用户关掉编辑器再点同一条会以为坏了。拖拽是按下+移动，
        // 不产生 click，所以与整理目录的拖放不冲突。
        const code = data.code
        const open = data.root === 'symbols' ? () => emit('openSymbol', code) : undefined
        if (!props.canManage) return open ? { onClick: open } : {}
        return {
            draggable: true,
            onDragstart(event: DragEvent) {
                if (!event.dataTransfer) return
                dragged.value = data
                event.dataTransfer.effectAllowed = 'move'
                event.dataTransfer.setData('application/x-workspace-item', node.id)
            },
            onDragend: clearDrag,
            ...(open ? { onClick: open } : {})
        }
    }
    // 目录的拖放是整理动作：没有管理权限时整条都不要（图元条目那条已在上面的分支返回）。
    if (!props.canManage) return {}
    const folderId = data.folderId
    if (data.kind !== 'folder' || !folderId) return {}
    function movable() {
        const source = dragged.value
        return source?.root === shownRoot.value && source.root === data?.root && source.code &&
            props.tree.placement[source.root]?.[source.code] !== folderId ? source.code : ''
    }
    return {
        class: { 'workspace-folder-target': dropTarget.value === node.id },
        onDragover(event: DragEvent) {
            if (!movable() || !event.dataTransfer) return
            event.preventDefault()
            event.dataTransfer.dropEffect = 'move'
            dropTarget.value = node.id
        },
        onDragleave() { dropTarget.value = '' },
        onDrop(event: DragEvent) {
            const code = movable()
            clearDrag()
            if (!code) return
            event.preventDefault()
            emit('update:tree', placeItem(props.tree, shownRoot.value, code, folderId))
        }
    }
}
</script>

<template>
    <aside class="workspace-explorer" :class="{ 'is-collapsed': collapsed }"
        :aria-label="t('scada.explorerLabel')">
        <div class="workspace-explorer__rail">
            <!-- 折叠是纯布局动作：workspace 忙/只读时（disabled）也照样能用，所以不跟 disabled 联动。 -->
            <button type="button" class="workspace-explorer__collapse"
                :title="t(collapsed ? 'scada.explorerExpand' : 'scada.explorerCollapse')"
                :aria-label="t(collapsed ? 'scada.explorerExpand' : 'scada.explorerCollapse')"
                :aria-expanded="!collapsed" data-explorer-collapse @click="toggleCollapsed">
                <ElIcon>
                    <DArrowRight v-if="collapsed" />
                    <DArrowLeft v-else />
                </ElIcon>
            </button>
            <IconRail :items="railItems" :active-id="shownRoot" :label="t('scada.workspaceTools')"
                :disabled="disabled" @select="onRootSelect">
                <template #icon="{ item }">
                    <ElIcon>
                        <component :is="ROOT_ICONS[item.id as keyof typeof ROOT_ICONS] ?? Folder" />
                    </ElIcon>
                </template>
            </IconRail>
        </div>

        <div v-if="showPanel" class="workspace-explorer__panel">
            <header class="workspace-explorer__header">
                <span class="workspace-explorer__title">{{ rootLabel }}</span>
                <div v-if="!modelRoot" class="shrink-0 whitespace-nowrap">
                    <ElButton v-if="selectedDirectory" text size="small" :icon="EditPen"
                        :title="t('scada.explorerRename')" :aria-label="t('scada.explorerRename')"
                        :disabled="disabled || !canManage" @click="openNameDialog('', selectedDirectory)" />
                    <ElButton text size="small" :icon="FolderAdd" :title="t('scada.explorerNewFolder')"
                        :aria-label="t('scada.explorerNewFolder')" :disabled="disabled || !canManage"
                        data-explorer-new-folder @click="openNameDialog()" />
                </div>
            </header>
            <div class="workspace-explorer__columns" @contextmenu.prevent="onBlankContextMenu">
                <ElAlert v-if="modelRoot && modelLoadError" :title="modelLoadError" type="error" :closable="false" />
                <Finder v-else :items="nodes" :path="path" :label="rootLabel" :empty-text="t('scada.explorerEmpty')"
                    :pager-prev-label="t('scada.explorerPagerPrev')" :pager-next-label="t('scada.explorerPagerNext')"
                    :disabled="disabled" :row-bindings="rowBindings" data-explorer-columns @update:path="path = $event" @select="onSelect"
                    @open="onOpen" @contextmenu="(node, event) => openMenu(event, node)">
                    <template #icon="{ node }">
                        <ElIcon>
                            <component :is="iconOf(node)" />
                        </ElIcon>
                    </template>
                    <template #badge="{ node }">
                        <ElIcon v-if="isStartup(node)" class="workspace-explorer__startup">
                            <StarFilled />
                        </ElIcon>
                    </template>
                </Finder>
            </div>
            <footer v-if="!modelRoot" class="workspace-explorer__footer">
                <ElButton text size="small" :icon="FolderAdd" :disabled="disabled || !canManage"
                    data-explorer-new-folder @click="openNameDialog()">{{ t('scada.explorerNewFolder') }}
                </ElButton>
                <span class="workspace-explorer__hint">{{ t('scada.explorerMenuHint') }}</span>
            </footer>
        </div>

        <WorkspaceContextMenu v-if="menu.open" :x="menu.x" :y="menu.y" :items="menuItems"
            :label="t('scada.explorerActions')" @command="handleCommand" @close="closeMenu" />

        <ElDialog v-model="nameDialog.open" :title="t(nameDialog.target ? 'scada.explorerRename' : 'scada.explorerNewFolder')"
            width="min(360px, 92vw)" append-to="body" @closed="nameDialog.error = ''">
            <ElInput v-model="nameDialog.name" :placeholder="t('scada.explorerFolderName')" maxlength="40" clearable
                autofocus :aria-label="t('scada.explorerFolderName')" @keyup.enter="submitName" />
            <p v-if="nameDialog.error" class="workspace-explorer__error" role="alert">
                {{ nameDialog.error }}
            </p>
            <template #footer>
                <ElButton @click="nameDialog.open = false">{{ t('scada.cancel') }}</ElButton>
                <ElButton type="primary" @click="submitName">{{ t('scada.save') }}</ElButton>
            </template>
        </ElDialog>

        <ElDialog v-model="moveDialog.open" :title="t('scada.explorerMoveTo')" width="min(380px, 92vw)"
            append-to="body">
            <p class="workspace-explorer__move-target">{{ moveDialog.label }}</p>
            <ElSelect v-model="moveDialog.folderId" class="w-full" filterable
                :placeholder="t('scada.explorerSearchFolders')" :aria-label="t('scada.explorerSearchFolders')"
                :no-match-text="t('scada.explorerNoMatchingFolders')">
                <ElOption v-for="option in moveOptions" :key="option.id || 'root'" :value="option.id"
                    :label="option.label" :disabled="option.disabled" />
            </ElSelect>
            <template #footer>
                <ElButton @click="moveDialog.open = false">{{ t('scada.cancel') }}</ElButton>
                <ElButton type="primary" :disabled="!moveDialog.code" @click="submitMove">{{
                    t('scada.save')
                    }}</ElButton>
            </template>
        </ElDialog>
    </aside>
</template>

<style scoped>
.workspace-explorer__columns :deep(.workspace-folder-target) {
    outline: 2px solid var(--el-color-primary);
    outline-offset: -2px;
}
.workspace-explorer {
    display: flex;
    min-width: 0;
    min-height: 0;
    height: 100%;
    border-right: 1px solid var(--el-border-color-lighter);
    background: var(--el-bg-color);
}

.workspace-explorer__panel {
    display: flex;
    flex-direction: column;
    flex: 1;
    min-width: 0;
    min-height: 0;
}

/* 图标栏与折叠按钮同住一列：按钮常驻在顶部，展开/收起都在同一个位置。 */
.workspace-explorer__rail {
    display: flex;
    flex-direction: column;
    flex: 0 0 auto;
    min-height: 0;
    /* 与 IconRail 同底色：折叠按钮坐在图标栏头上，不留下一条白色横条。 */
    background: var(--el-fill-color-light);
}

/* 分隔线只画在「图标栏与分栏之间」；收起时整列只剩外壳那条右边线，不会出现双线。 */
.workspace-explorer:not(.is-collapsed) .workspace-explorer__rail {
    border-right: 1px solid var(--el-border-color-lighter);
}

.workspace-explorer__rail :deep(.icon-rail) {
    flex: 1 1 auto;
    min-height: 0;
    border-right: 0;
}

.workspace-explorer__collapse {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    justify-content: center;
    height: 28px;
    margin: 6px 6px 0;
    padding: 0;
    border: 0;
    border-radius: 8px;
    background: transparent;
    color: var(--el-text-color-secondary);
    font-size: 15px;
    cursor: pointer;
}

.workspace-explorer__collapse:hover {
    background: var(--el-fill-color);
    color: var(--el-color-primary);
}

.workspace-explorer__collapse:focus-visible {
    outline: 2px solid var(--el-color-primary);
    outline-offset: 1px;
}

/* 收起后宽度交给内容（只剩图标栏），不再占 clamp 的 240–460px。 */
.workspace-explorer.is-collapsed {
    width: auto;
}

.workspace-explorer__header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 6px 8px 6px 12px;
    border-bottom: 1px solid var(--el-border-color-lighter);
    font-size: 13px;
    font-weight: 600;
}

.workspace-explorer__title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 分栏自己横向滚动；外层只负责占满剩余高度。 */
.workspace-explorer__columns {
    display: flex;
    flex: 1;
    min-height: 0;
    min-width: 0;
}

.workspace-explorer__columns :deep(.finder) {
    flex: 1;
}

.workspace-explorer__footer {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 8px;
    border-top: 1px solid var(--el-border-color-lighter);
    color: var(--el-text-color-secondary);
    font-size: 12px;
}

.workspace-explorer__hint {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.workspace-explorer__startup {
    flex: 0 0 auto;
    color: var(--el-color-warning);
}

.workspace-explorer__error {
    margin: 8px 0 0;
    color: var(--el-color-danger);
    font-size: 12px;
}

.workspace-explorer__move-target {
    margin: 0 0 8px;
    color: var(--el-text-color-secondary);
    font-size: 13px;
}
</style>
