<!--
  工作台左侧的双栏导航：第一栏是根（画面 / 图元工坊 / 接口库），第二栏起是 Finder 分栏。

  为什么不再用卡片矩阵：图元、画面一多，矩阵只能靠滚动和搜索找东西，层级关系完全消失。
  分栏把「我在哪一层、旁边还有什么」一直摆在屏幕上，目录又允许用户自己建任意多层，
  所以目录结构跟着租户布局落库，而不是写死几个固定分类。

  这里只做「把数据摆成树 + 把操作翻译成事件」：读写资产、切工具、存布局都在宿主侧，
  组件本身不碰 HTTP。

  进入画面（工具为 `drawing`）时第二级分栏折起、只留图标栏：画布才是这一屏的主角。
-->
<script setup lang="ts">
import {
    Box,
    DArrowLeft,
    DArrowRight,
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
import { Finder, type FinderNode } from '@zjarlin/finder'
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
    itemPath,
    normalizeFolderName,
    placeItem,
    removeFolder,
    renameFolder,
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

// 没有选中画面时（`tool=drawing` 却一张图都没有）不算「在画布里」：空画布旁边更需要目录栏。
const inCanvas = () => props.tool === 'drawing' && Boolean(props.selectedViewId)

/**
 * 目录栏是否折起。
 *
 * 画布是「画面」这一屏的主角：最宽 460px 的双栏摆在旁边，1440 宽的图纸要缩到六七成才能整张看完。
 * 所以进入画面时收起第二级分栏，只留图标栏——根级导航仍是一下点得到，想找别的画面再展开一次即可；
 * 回到集合页（矩阵 / 工坊 / 变量…）自动展开。
 *
 * 状态由工具与选中画面驱动而不是存偏好：深链接直接进画布，首帧就该是收起的；换浏览器也不残留上一种状态。
 */
const collapsed = ref(inCanvas())
watch(
    () => props.tool,
    () => {
        collapsed.value = inCanvas()
    }
)

/**
 * 模型素材没有目录树：素材是随包发布的静态文件，不归属于任何租户目录。
 * 这一根下只保留图标栏，切换过去时直接收起（并且不允许再展开——展开会是一个空分栏）。
 */
const treesless = computed(() => shownRoot.value === 'models')
watch(
    treesless,
    (value) => {
        // 进模型素材：收起分栏；离开它：按「是否在画布」恢复，不能把上一根的折叠状态带过去。
        collapsed.value = value ? true : inCanvas()
    },
    { immediate: true }
)
const showPanel = computed(() => !collapsed.value && !treesless.value)
// 已在画布里再从分栏换一张画面：选中真的变了才收（草稿确认被取消时 `changeEditor` 不改选中，
// 这时收起目录栏只会让人以为切换成功了）。收起后想换下一张，再点一次折叠按钮即可。
watch(
    () => props.selectedViewId,
    () => {
        if (inCanvas()) collapsed.value = true
    }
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
    // 模型素材来自素材包，不在租户资产里：这一根没有条目（分栏本来就收起）。
    if (shownRoot.value === 'models') return []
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

/** 外部选中（打开某张画面、切根）时把分栏展开到它那一层；用户自己点目录不改这条路径。 */
function selectionPath(): string[] {
    if (shownRoot.value === 'views') {
        return props.selectedViewId ? itemPath(props.tree, 'views', props.selectedViewId) : []
    }
    return props.selectedAssetCode
        ? itemPath(props.tree, shownRoot.value, props.selectedAssetCode)
        : []
}
watch(
    [shownRoot, () => props.selectedViewId, () => props.selectedAssetCode],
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
    if (!data || data.kind === 'item') onSelect(node)
}

function iconOf(node: FinderNode) {
    const data = dataOf(node)
    if (!data) return Folder
    if (data.kind === 'folder' || data.kind === 'category') return Folder
    if (data.root === 'views') return Picture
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
    if (data.kind === 'folder') {
        return [
            {
                command: 'folder-create',
                label: t('scada.explorerNewSubfolder'),
                disabled: !manage
            },
            { command: 'folder-rename', label: t('scada.explorerRename'), disabled: !manage },
            {
                command: 'folder-delete',
                label: t('scada.explorerDelete'),
                disabled: !manage,
                danger: true,
                divided: true
            }
        ]
    }
    if (data.kind === 'category') {
        return [
            // 分类来自资产元数据，改名要在图元编辑器里改；这里只提供「在这里新建目录」。
            {
                command: 'folder-create',
                label: t('scada.explorerNewSubfolder'),
                disabled: !manage
            },
            { command: 'category-hint', label: t('scada.explorerCategoryReadonly'), disabled: true }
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
        openNameDialog('create', data?.kind === 'folder' ? data.folderId ?? '' : '')
        return
    }
    if (command === 'folder-rename' && data?.kind === 'folder') {
        const folder = findFolderName(data.folderId ?? '')
        openNameDialog('rename', '', data.folderId, folder)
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

/** 空白处右键：定位到根栏对应的容器（事件来自分栏外层，没有具体节点）。 */
function onBlankContextMenu(event: MouseEvent) {
    if (props.disabled) return
    openMenu(event, null)
}

/* ── 目录的新建 / 重命名 / 删除 ─────────────────────────────────────────── */

const nameDialog = ref({
    open: false,
    mode: 'create' as 'create' | 'rename',
    parentId: '',
    folderId: '',
    name: '',
    error: ''
})

function findFolderName(folderId: string): string {
    const walk = (folders: ExplorerTree['folders']['views']): string =>
        folders.reduce((found, folder) => {
            if (found) return found
            if (folder.id === folderId) return folder.name
            return walk(folder.children)
        }, '')
    return walk(props.tree.folders[shownRoot.value] ?? [])
}

function openNameDialog(mode: 'create' | 'rename', parentId = '', folderId = '', name = '') {
    if (props.disabled || !props.canManage) return
    nameDialog.value = { open: true, mode, parentId, folderId, name, error: '' }
}

async function submitName() {
    const dialog = nameDialog.value
    const name = normalizeFolderName(dialog.name)
    if (!name) {
        dialog.error = t('scada.explorerNameRequired')
        return
    }
    try {
        if (dialog.mode === 'create') {
            const result = createFolder(props.tree, shownRoot.value, { name, parentId: dialog.parentId })
            emit('update:tree', result.tree)
            // 新目录就在刚展开的那一栏里，选中它让用户可以继续往下建。
            // 等父级把新树传回来再改 path：watch 会先按旧选中重算，同步写会被它覆盖。
            await nextTick()
            path.value = [
                ...folderChain(props.tree, shownRoot.value, dialog.parentId).map((id) => `folder:${id}`),
                `folder:${result.folder.id}`
            ]
        } else {
            emit('update:tree', renameFolder(props.tree, shownRoot.value, dialog.folderId, name))
        }
        dialog.open = false
    } catch (cause) {
        const code = cause instanceof Error ? cause.message : ''
        dialog.error =
            code === 'duplicate-folder' ? t('scada.explorerDuplicate') : t('scada.explorerNameRequired')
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
</script>

<template>
    <aside class="workspace-explorer" :class="{ 'is-collapsed': collapsed || treesless }"
        :aria-label="t('scada.explorerLabel')">
        <div class="workspace-explorer__rail">
            <!-- 折叠是纯布局动作：workspace 忙/只读时（disabled）也照样能用，所以不跟 disabled 联动。 -->
            <button v-if="!treesless" type="button" class="workspace-explorer__collapse"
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
                <ElButton text size="small" :icon="FolderAdd" :title="t('scada.explorerNewFolder')"
                    :aria-label="t('scada.explorerNewFolder')" :disabled="disabled || !canManage"
                    data-explorer-new-folder @click="openNameDialog('create')" />
            </header>
            <div class="workspace-explorer__columns" @contextmenu.self.prevent="onBlankContextMenu">
                <Finder :items="nodes" :path="path" :label="rootLabel" :empty-text="t('scada.explorerEmpty')"
                    :disabled="disabled" data-explorer-columns @update:path="path = $event" @select="onSelect"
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
            <footer class="workspace-explorer__footer">
                <ElButton text size="small" :icon="FolderAdd" :disabled="disabled || !canManage"
                    data-explorer-new-folder @click="openNameDialog('create')">{{ t('scada.explorerNewFolder') }}
                </ElButton>
                <span class="workspace-explorer__hint">{{ t('scada.explorerMenuHint') }}</span>
            </footer>
        </div>

        <WorkspaceContextMenu v-if="menu.open" :x="menu.x" :y="menu.y" :items="menuItems"
            :label="t('scada.explorerActions')" @command="handleCommand" @close="closeMenu" />

        <ElDialog v-model="nameDialog.open" :title="nameDialog.mode === 'create' ? t('scada.explorerNewFolder') : t('scada.explorerRename')
            " width="min(360px, 92vw)" append-to="body" @closed="nameDialog.error = ''">
            <ElInput v-model="nameDialog.name" :placeholder="t('scada.explorerFolderName')" maxlength="40" clearable
                autofocus aria-label="目录名称" @keyup.enter="submitName" />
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
            <ElSelect v-model="moveDialog.folderId" style="width: 100%">
                <ElOption v-for="option in moveOptions" :key="option.id || 'root'" :value="option.id"
                    :label="`${'　'.repeat(option.depth)}${option.label}`" :disabled="option.disabled" />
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
