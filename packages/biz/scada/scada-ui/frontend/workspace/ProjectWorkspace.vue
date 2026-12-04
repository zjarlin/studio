<script setup lang="ts">
import {
    Box,
    Collection,
    Download,
    Folder,
    FullScreen,
    Grid,
    Link,
    Loading,
    Monitor,
    MoreFilled,
    Refresh,
    StarFilled,
    Upload,
    WarningFilled
} from '@element-plus/icons-vue'
import FlowEditor from '@scada-flow/flow/FlowEditor.vue'
import ProjectDrawing from '@scada-runtime/project-assets/ProjectDrawing.vue'
import ProjectResources from '@scada-runtime/project-assets/ProjectResources.vue'
import { useI18n } from '@scada-host/host/i18n.ts'
import type { WorkshopTab, WorkspaceTool } from '@scada-host/workspace/contracts.ts'
import { desktopState } from '@scada-host/workspace/desktop.ts'
import { dispatchFormSubmit, formSubmitPayload } from '@scada-host/workspace/form-submit.ts'
import { loadScadaAssets, scadaAssetsState } from '@scada-host/workspace/scada-asset-cache.ts'
import { SCADA_SYMBOL_PLUGINS } from '@scada-widgets/workspace/symbol-plugins.ts'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { CockpitSelectionPort } from '@zjarlin/large-screen-cockpit'
import { ElDrawer, ElMessage } from 'element-plus'
import { computed, onMounted, ref, watch } from 'vue'
import {
    ScadaFlowService,
    ScadaWorkspaceService,
    type BundleDocument,
    type BundlePlanView
} from '../../shared/index.ts'
import PublishPageDialog from '../published-pages/PublishPageDialog.vue'
import DeviceWorkspace from './DeviceWorkspace.vue'
import RuntimeControls from './RuntimeControls.vue'
import RuntimeEntryPanel from './RuntimeEntryPanel.vue'
import { openDrawingScreen as navigateDrawingScreen } from './screen-navigation.mjs'
import { useProjectWorkspace } from './useProjectWorkspace.ts'
import { symbolCategoryNodeId } from './explorer-tree.mjs'
import ViewMatrix from './ViewMatrix.vue'
import WorkshopPanel from './WorkshopPanel.vue'
import WorkspaceExplorer from './WorkspaceExplorer.vue'

const { t } = useI18n()
// 工程包与流程端口都由装配壳服务给：页面只说「导入/导出」，端点归 backend。
const workspaceService = useService(ScadaWorkspaceService)
const flowApi = useService(ScadaFlowService).api()
// 宽屏用左侧双栏（IconRail + 分栏）；窄屏放不下两栏，退回顶部的紧凑页签。
// 两套入口操作的是同一份 tool/workshopTab 状态，不存在第二个导航来源。
// 所有集合入口共用现有工具状态与 URL，画面卡片进入同一编辑器。
const workspaceOptions = computed(() => [
    ...(capabilities.tools.includes('drawing')
        ? [{ label: t('scada.views'), value: 'views', icon: Monitor }]
        : []),
    ...(capabilities.tools.includes('workshop')
        ? [
            { label: t('scada.workshopSymbols'), value: 'symbols', icon: Grid },
            { label: t('scada.workshopApis'), value: 'apis', icon: Link },
            { label: t('scada.workshopModels'), value: 'models', icon: Box }
        ]
        : [])
])
const activeTab = computed(() =>
    tool.value === 'workshop'
        ? workshopTab.value
        : ['drawing', 'views'].includes(tool.value)
            ? 'views'
            : ''
)
function switchWorkspaceTab(value: string | number | boolean) {
    if (value === 'views') {
        void changeTool('views')
        return
    }
    // 三个页签各自映射到自己的名字；未知值退回图元工坊而不是猜一个近似项。
    const tab = value === 'apis' ? 'apis' : value === 'models' ? 'models' : 'symbols'
    void changeTool('workshop', tab)
}

// 由页面设计器入口传入的分类即「设计器模式」：隐藏工程包导入之类的维护项。
const designerMode = computed(() => Boolean(props.initialCategory))
const toolLabels = {
    views: 'scada.views',
    drawing: 'scada.toolDrawing',
    workshop: 'scada.toolWorkshop',
    variables: 'scada.variables',
    functions: 'scada.functions',
    devices: 'scada.toolDevices',
    flows: 'scada.toolFlows',
    'run-link': 'scada.toolRunLink'
}
const props = defineProps<{
    initialMode?: 'edit' | 'run'
    initialTool?: WorkspaceTool
    /** 工作台页签初始值（`?tool=workshop&workshopTab=symbols|apis|models` 深链接落到对应页签）。 */
    initialWorkshopTab?: WorkshopTab
    initialDeviceTab?: string
    /** 调色板初始分类：需要直接聚焦某个控件分类时传入（如「页面」）。 */
    initialCategory?: string
}>()

const drawingRef = ref<InstanceType<typeof ProjectDrawing>>()
/**
 * 当前图纸的实际画布尺寸（来自编辑器草稿，未保存时也准）。
 *
 * 顶栏标签原先读 `selectedView.width/height`，那是**资产 profile**，只在保存图纸时
 * 由 `withDrawingContent` 同步。往页面里放一颗 1400×840 的图元会把画布撑到 1580×1662，
 * 而保存之前标签一直写着 1440×900 —— 看上去像「画布变了但尺寸没变」。
 * 切换画面时清空，让标签先回到该画面的 profile，再由编辑器上报真实尺寸。
 */
const canvasSize = ref<{ width: number; height: number }>()
// `ProjectDrawing` 暴露的是 getter `savedRevision`（返回 `Ref<string>`），而
// `defineExpose` 的公开形状会把 ref **解包成裸值**，所以这里拿到的是 `string`。
// 再加一个 `.value` 就是「在 string 上读 value」（TS2551，也是运行期 undefined）。
const drawingSavedRevision = computed(() => drawingRef.value?.savedRevision ?? "")
const {
    workspace,
    views,
    archivedViews,
    archivedViewsTotal,
    archivedViewsPage,
    archivedViewsLoading,
    archivedViewsError,
    archivedViewsVisible,
    openArchivedViews,
    loadArchivedViews,
    restoreArchivedView,
    selectedViewId,
    startViewId,
    startupView,
    selectedView,
    mode,
    tool,
    workshopTab,
    deviceId,
    deviceTab,
    drawingSaving,
    editorDirty,
    changeTool,
    highlightNode,
    inspectDevice,
    unavailableViewId,
    dismissUnavailableView,
    updateDeviceContext,
    busy,
    operationError,
    explorerTree,
    setExplorerTree,
    generation,
    capabilities,
    fullscreen,
    runtimePresentation,
    enterRuntime,
    exitRuntime,
    dialogVisible,
    screenPresets,
    nameError,
    form,
    controlsDisabled,
    editorVisible,
    dialogTitle,
    reloadWorkspace,
    changeEditor,
    changeMode,
    openDialog,
    confirmDialog,
    viewCommand,
    toggleFullscreen,
    dialogBusy
} = useProjectWorkspace(
    props.initialMode,
    props.initialTool ?? (props.initialCategory ? 'drawing' : undefined),
    props.initialDeviceTab,
    props.initialWorkshopTab,
    async () => (await drawingRef.value?.save()) ?? false
)

// 切画面时先清空：新画面的 profile 才是它的初始尺寸，不能让上一张的草稿尺寸留着。
watch(selectedViewId, () => {
    canvasSize.value = undefined
})

/** 分栏里选中的图元/接口标识；右侧工坊据此高亮同一条，两边不会各指一个。 */
const explorerAsset = ref('')
function symbolCategoryDisplayName(category: string, equipmentType?: string) {
    return explorerTree.value.symbolCategoryNames[symbolCategoryNodeId(category, equipmentType)]
}

/** 正在进行的「切到工作台」：同一次点击的两条路径共用它，未保存确认只弹一次。 */
let workshopSwitch: Promise<boolean> | null = null

function switchWorkshop(target: WorkshopTab): Promise<boolean> {
    const pending = changeTool('workshop', target)
        .then(() => tool.value === 'workshop' && workshopTab.value === target)
        .finally(() => {
            if (workshopSwitch === pending) workshopSwitch = null
        })
    workshopSwitch = pending
    return pending
}

/**
 * 切到「图元工坊」的某个页签，并发的两次入口共用同一个切换过程。
 *
 * 同一次点击既会发 `select-tool`（分栏的选中语义）又会发 `open-symbol`（打开编辑器），
 * 两条都要落到这里。各自调一次 `changeTool` 会让未保存确认弹两次：`confirmReload()`
 * 有「已有一个确认框在等」的互斥，第二次直接返回 false，于是后一条路径静默什么都不做。
 * 共用同一个 Promise 之后，确认框只有一个，结论也只有一个。
 *
 * 返回是否真的停在目标页签：用户在未保存确认里点「取消」时是 false，调用方据此
 * 放弃「打开图元」这个后续动作，而不是攒着等下一次进工作台再弹。
 */
function ensureWorkshop(tab?: WorkshopTab): Promise<boolean> {
    const target = tab ?? workshopTab.value
    // 图元/接口的条目来自租户资产库；只在真的要显示它们时才拉。
    // 两个根共用同一份清单，任一能力可用都要拉：只开接口库的宿主也该看到条目。
    // 放在「已经在目标页签」之前：上一次拉取失败时（`loaded` 仍是 false），
    // 再点一次图标栏/条目就是用户的重试动作，不能因为页签没变就跳过。
    if ((capabilities.symbolLibrary || capabilities.apiLibrary) && !scadaAssetsState.loaded)
        void loadScadaAssets().catch(() => undefined)
    if (tool.value === 'workshop' && workshopTab.value === target) return Promise.resolve(true)
    const current = workshopSwitch
    if (!current) return switchWorkshop(target)
    // 已经有一次切换在跑（同一次点击的另一条路径）：等它结束。落到本页签就算成功；
    // 落到别的页签就再切一次 —— 用户点的是图元，不能停在「接口库」上。
    // 它被取消（未保存确认里点了「取消」）就直接放弃：再切一次会把同一个确认框
    // 又弹一遍，用户会觉得点了取消没生效。
    return current.then((accepted) => {
        if (!accepted) return false
        return tool.value === 'workshop' && workshopTab.value === target ? true : switchWorkshop(target)
    })
}

/** 分栏的根切换：把「画面 / 图元工坊 / 接口库」翻译成既有的工具与页签状态。 */
function handleExplorerTool(value: WorkspaceTool, tab?: WorkshopTab) {
    if (value === 'workshop') {
        void ensureWorkshop(tab)
        return
    }
    void changeTool(value)
}

/**
 * 分栏里点了图元：切到图元工坊并打开它的编辑器。
 *
 * 与「画布上点节点弹属性面板」同一语义 —— 单击就是动作，不是先选中再双击。
 * 请求带一个自增序号：同一条图元再点一次（编辑器已关掉）也必须能再打开，
 * 而只比 `code` 的话第二次点击看不出差别。
 */
const explorerOpen = ref<{ code: string; seq: number }>({ code: '', seq: 0 })
let explorerOpenSeq = 0
/**
 * 双击会在两次 `click` 之后再补一条 `dblclick`，于是同一个标识连发三条请求。
 * 这里不去重：三条都带新序号，而工坊那边「编辑器已经开在同一条上」时会跳过，
 * 所以只会真的打开一次，既不会并排两个对话框，也不会把刚打开、正在改的草稿重置。
 */
async function openExplorerSymbol(code: string) {
    explorerAsset.value = code
    if (!(await ensureWorkshop('symbols'))) return
    explorerOpen.value = { code, seq: ++explorerOpenSeq }
}
/** 工坊处理完一条打开请求就把它清掉：换工具再回来时组件会重挂载，留着会凭空再弹一次。 */
function symbolOpened(seq: number) {
    if (explorerOpen.value.seq === seq) explorerOpen.value = { code: '', seq: 0 }
}

/** 打开画面时清掉资产选中：分栏高亮跟着当前编辑对象走，不留下上一次点过的图元。 */
function openExplorerView(id: string) {
    explorerAsset.value = ''
    void changeEditor(id)
}

// 「把这张画面设为首屏」改的是**当前用户**的偏好，不是工程配置：可选读取端口，
// 没装配置中心时按钮直接不出现（而不是点了报错）。与发布对话框里的同名按钮共用同一个端口。
const cockpit = useService(CockpitSelectionPort, { optional: true })

const startupDialogVisible = ref(false)
const startupTargetId = ref('')
const bundleFileName = ref('')
const drawingViews = computed(() => views.value.filter((view) => view.editor === 'drawing'))

function saveDrawing() {
    drawingRef.value?.save()
}

async function handleToolbarCommand(command: string) {
    if (command === 'export-bundle') {
        await exportBundle()
    } else if (command === 'bundle-import') {
        bundleInput.value?.click()
    } else if (command === 'open-drawing') {
        drawingRef.value?.openDrawingFile()
    } else if (command === 'download-drawing') {
        drawingRef.value?.downloadDrawing()
    } else if (command === 'export-svg') {
        drawingRef.value?.exportDrawingSvg()
    } else if (command === 'reload') {
        await reloadWorkspace()
    }
}

/**
 * 把当前正在编辑的画面设为首屏驾驶舱。
 *
 * 用的是「画面工作台画面」呈现器（`scada/live-screen`）—— 它读的就是编辑中的图纸，
 * 所以刚调好的分区不用先发布就能上首屏。该呈现器是可装卸的市场条目：
 * 没装它时这里仍会写入偏好，首屏会按 `resolveCockpitView` 回落到默认画面并提示缺哪一个。
 */
function setAsCockpit() {
    const view = selectedView.value
    if (!view || !cockpit) return
    cockpit.select({ kind: 'scada/live-screen', code: view.id, title: view.name })
    ElMessage.success(t('scada.viewCockpitSet').replace('{name}', view.name))
}

function openStartupSettings() {
    startupTargetId.value = startupView.value?.id ?? selectedViewId.value
    startupDialogVisible.value = true
}

async function applyStartupView() {
    const view = views.value.find(
        (item) => item.id === startupTargetId.value && item.editor === 'drawing'
    )
    if (!view) return
    await viewCommand('startup', view)
    startupDialogVisible.value = false
}

// 独立运行态：mode=run 时隐藏工作台与外壳；画面页签还要确认是当前可运行的图纸，
// 历史只读画面没有运行内容，不进入独立运行态。
const runPresentation = computed(() => {
    if (!runtimePresentation.value) {
        return false
    }
    return tool.value === 'drawing' && selectedView.value?.editor === 'drawing'
})

// 运行态的根类名不能只靠模板绑定：实测这个 <section> 挂载之后就再没被 patch 过 class
// （vnode.props.class 已经是本次渲染的正确值，DOM 上却停在旧值），于是 --runtime 既加不上
// 也摘不掉 —— 运行画面拿不到 100dvh，退出运行后工作台又比外壳高出一截。
// 这里用同一个 runPresentation 把类名直接同步到 DOM；模板绑定保留，正常运行时是幂等的。
// 另一半（顶栏 / 标题行）不靠类名隐藏，见模板里的 v-if。
function syncRuntimeClass() {
    workspace.value?.classList.toggle('project-workspace--runtime', runPresentation.value)
}
watch(runPresentation, syncRuntimeClass, { flush: 'post' })
// 深链接直接进运行态时，runPresentation 在挂载前就已为 true，watch 不会补跑那一次。
onMounted(syncRuntimeClass)

async function openDrawingScreen(screenKey: string) {
    await navigateDrawingScreen(views.value, screenKey, changeEditor, (key) => {
        ElMessage.error(t('scada.drawingScreenMissing', { key }))
    })
}

/**
 * 分类维护抽屉（筛选栏右端的齿轮）。
 *
 * 分类维护属于宿主能力：画布只上抛「打开哪一类分类」的意图，真正写接口的组件
 * 由宿主通过 `capabilities.categoryManager` 注入。没有注入时静默忽略——
 * 齿轮还在，但不会弹出一个空抽屉。
 */
const categoryDrawer = ref<{ visible: boolean; kind: 'product' | 'device' }>({
    visible: false,
    kind: 'product'
})

async function handleDrawingRequest(payload: unknown) {
    // 运行态表单提交：画布只把「谁提交了什么」送出来，接口由宿主注入。
    // 没注入时明确提示，不静默丢弃——否则用户会以为已经提交成功。
    const form = formSubmitPayload(payload, selectedViewId.value)
    if (form) {
        try {
            if (!(await dispatchFormSubmit(form))) ElMessage.warning(t('scada.formSubmitUnavailable'))
        } catch (cause) {
            ElMessage.error(cause instanceof Error ? cause.message : String(cause))
        }
        return
    }
    const request = payload as { action?: unknown; request?: { params?: Record<string, unknown> } } | undefined
    const action = String(request?.action ?? '')
    if (action !== 'category-manage') return
    // 没有注入维护组件：这是宿主的能力缺口，不是用户操作错误，不弹提示。
    if (!capabilities.categoryManager) return
    const kind = String((request?.request?.params?.payload as Record<string, unknown> | undefined)?.kind ?? '')
    categoryDrawer.value = { visible: true, kind: kind === 'device' ? 'device' : 'product' }
}

/** 抽屉关闭后只重取分类下拉：不动查询条件，也不重建画布。 */
async function afterCategoryClosed() {
    await drawingRef.value?.refreshFilterCategories?.()
}

// 组态工程包：导出为可离线保存的文件，导入时按位号标识重建画面与大屏绑定。
const bundleInput = ref<HTMLInputElement>()
const bundleBusy = ref(false)
// 导入前先出差异计划：看清将新建/更新/跳过/冲突什么，再决定是否提交。
const bundlePlanVisible = ref(false)
const bundlePlan = ref<BundlePlanView>()
const bundleOverwrite = ref(false)
let pendingBundle: BundleDocument | null = null

async function previewBundle() {
    if (!pendingBundle) return
    bundleBusy.value = true
    try {
        bundlePlan.value = await workspaceService.previewBundle(pendingBundle, bundleOverwrite.value)
        bundlePlanVisible.value = true
    } catch (cause) {
        operationError.value = String((cause as Error).message ?? cause)
    } finally {
        bundleBusy.value = false
    }
}

async function applyBundle() {
    if (!pendingBundle) return
    bundleBusy.value = true
    try {
        const result = await workspaceService.importBundle(pendingBundle, bundleOverwrite.value)
        ElMessage.success(
            t('scada.bundleImported', {
                created: result.created,
                skipped: result.skipped
            })
        )
        bundlePlanVisible.value = false
        pendingBundle = null
        await reloadWorkspace(true)
    } catch (cause) {
        operationError.value = String((cause as Error).message ?? cause)
    } finally {
        bundleBusy.value = false
    }
}

// 关闭导入预览即丢弃临时工程包，下次打开不会残留上个文件名与差异计划。
function resetBundlePlan() {
    pendingBundle = null
    bundlePlan.value = undefined
    bundleFileName.value = ''
    bundleOverwrite.value = false
}

function bundleActionLabel(action: string) {
    return t('scada.bundleAction' + action)
}

async function exportBundle() {
    if (bundleBusy.value) return
    bundleBusy.value = true
    try {
        const bundle = await workspaceService.exportBundle()
        const blob = new Blob([JSON.stringify(bundle, null, 2)], {
            type: 'application/json'
        })
        const url = URL.createObjectURL(blob)
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = 'scada-bundle.json'
        anchor.click()
        URL.revokeObjectURL(url)
        ElMessage.success(t('scada.bundleExported'))
    } catch (cause) {
        operationError.value = String((cause as Error).message ?? cause)
    } finally {
        bundleBusy.value = false
    }
}

// 选择文件后先出计划，不直接写库；格式错误用消息提示，不占工具栏常驻区域。
async function importBundle(event: Event) {
    const input = event.target as HTMLInputElement
    const file = input.files?.[0]
    input.value = ''
    if (!file || bundleBusy.value) return
    if (!/\.json$/i.test(file.name)) {
        ElMessage.error(t('scada.bundleFileInvalid'))
        return
    }
    try {
        pendingBundle = JSON.parse(await file.text()) as BundleDocument
    } catch {
        ElMessage.error(t('scada.bundleFileInvalidContent'))
        return
    }
    bundleFileName.value = file.name
    bundleOverwrite.value = false
    await previewBundle()
}
</script>

<template>
    <section ref="workspace" class="project-workspace" :class="{
        'project-workspace--runtime': runPresentation,
        'project-workspace--designer': designerMode
    }" :aria-label="t('scada.engineering')">
        <RuntimeControls v-if="runPresentation" :fullscreen="fullscreen" @fullscreen="toggleFullscreen"
            @exit="exitRuntime" />
        <!-- 独立运行态直接不渲染顶栏：运行浮条与「保存 / 全屏 / 编辑-运行」同处右上角，
         靠 `.project-workspace--runtime` 的 display:none 兜底不够稳 —— 根节点 class 一旦没落到
         DOM 上（实测 hash 直跳进入运行态时会丢），两排按钮就叠在同一位置。 -->
        <header v-if="!runPresentation" class="workspace-toolbar">
            <div class="project-tools">
                <!-- 工程包导入属于低频维护动作，和导出成对收在「更多操作」里，不占常驻工具栏。 -->
                <input v-if="!designerMode && capabilities.bundles" ref="bundleInput" type="file"
                    accept="application/json,.json" class="bundle-input" hidden @change="importBundle" />
                <nav class="workspace-tabs workspace-tabs--compact" :aria-label="t('scada.workspaceTools')">
                    <button v-for="item in workspaceOptions" :key="item.value" type="button" class="workspace-tab"
                        :class="{ 'is-active': activeTab === item.value }"
                        :aria-current="activeTab === item.value ? 'page' : undefined" :disabled="controlsDisabled"
                        @click="switchWorkspaceTab(item.value)">
                        <ElIcon>
                            <component :is="item.icon" />
                        </ElIcon>
                        <span>{{ item.label }}</span>
                    </button>
                </nav>
            </div>
            <div class="editor-tools">
                <slot name="toolbar-extra" />
                <PublishPageDialog v-if="tool === 'drawing' && selectedView && mode === 'edit'"
                    :screen-code="selectedViewId" :screen-name="selectedView.name"
:state-revision="drawingSavedRevision"
                    :disabled="editorDirty || drawingSaving || busy" />
                <!--
                    「设为驾驶舱」与「发布」是两件事：发布产出可回滚的线上版本，这条只改当前用户的
                    首屏偏好。放在发布按钮旁边是因为用户的意图就在这里 —— 刚调完一张大屏。
                    没有驾驶舱端口（没装配置中心）时整颗按钮不出现。
                -->
                <ElButton v-if="cockpit && tool === 'drawing' && selectedView && mode === 'edit'" size="small"
                    :title="t('scada.viewSetCockpit')" :disabled="controlsDisabled" @click="setAsCockpit">
                    {{ t('scada.viewSetCockpit') }}
                </ElButton>
                <span v-if="editorDirty" class="unsaved-indicator">{{ t('scada.unsavedDrawing') }}</span>
                <ElButton v-if="tool === 'drawing'" size="small" :type="editorDirty ? 'primary' : 'default'"
                    :disabled="!editorDirty || drawingSaving" :loading="drawingSaving" @click="saveDrawing">{{
                        t('scada.save') }}</ElButton>
                <ElButton :icon="FullScreen" :title="t(fullscreen ? 'scada.exitFullscreen' : 'scada.fullscreen')"
                    :aria-label="t(fullscreen ? 'scada.exitFullscreen' : 'scada.fullscreen')" class="tool-button"
                    @click="toggleFullscreen" />
                <ElRadioGroup v-if="tool === 'drawing'" :model-value="mode" :aria-label="t('scada.editorMode')"
                    :disabled="controlsDisabled || selectedView?.editor !== 'drawing'" size="small"
                    @change="changeMode">
                    <ElRadioButton value="edit">{{ t('scada.editMode') }}</ElRadioButton>
                    <ElRadioButton value="run">{{ t('scada.runMode') }}</ElRadioButton>
                </ElRadioGroup>
                <ElDropdown :append-to="workspace" trigger="click" @command="handleToolbarCommand">
                    <ElButton :icon="MoreFilled" :aria-label="t('scada.moreActions')" class="tool-button" />
                    <template #dropdown>
                        <ElDropdownMenu>
                            <ElDropdownItem v-if="capabilities.bundles" command="export-bundle" :icon="Download"
                                :disabled="bundleBusy">{{ t('scada.bundleExport') }}</ElDropdownItem>
                            <ElDropdownItem v-if="capabilities.bundles" command="bundle-import" :icon="Upload"
                                :title="t('scada.bundleFileFormat')" :disabled="bundleBusy">{{ t('scada.bundleImport')
                                }}</ElDropdownItem>
                            <ElDropdownItem command="open-drawing" :icon="Folder" :disabled="tool !== 'drawing'">{{
                                t('scada.drawingOpen') }}</ElDropdownItem>
                            <ElDropdownItem command="download-drawing" :icon="Download" :disabled="tool !== 'drawing'">
                                {{ t('scada.drawingDownload') }}</ElDropdownItem>
                            <ElDropdownItem command="export-svg" :icon="Download" :disabled="tool !== 'drawing'">{{
                                t('scada.drawingExportSvg') }}</ElDropdownItem>
                            <ElDropdownItem command="reload" :icon="Refresh" :disabled="busy">{{
                                t('scada.reload')
                            }}</ElDropdownItem>
                        </ElDropdownMenu>
                    </template>
                </ElDropdown>
            </div>
        </header>

        <div class="workspace-body">
            <!-- 运行态不渲染导航：独立运行画面只有画布与浮条。 -->
            <WorkspaceExplorer v-if="!runPresentation" class="workspace-explorer" :views="views"
                :selected-view-id="selectedViewId" :start-view-id="startViewId" :tool="tool" :workshop-tab="workshopTab"
                :tools="capabilities.tools" :tree="explorerTree" :disabled="controlsDisabled"
                :can-manage="!runPresentation" :can-recycle="capabilities.archivedViews"
                :symbol-library="capabilities.symbolLibrary" :api-library="capabilities.apiLibrary"
                :selected-asset-code="explorerAsset" :assets="scadaAssetsState.assets" @update:tree="setExplorerTree"
                @select-asset="explorerAsset = $event" @select-view="openExplorerView" @select-tool="handleExplorerTool"
                @open-symbol="openExplorerSymbol"
                @view-command="viewCommand" @create="openDialog('viewCreate')" @recycle="openArchivedViews" />
            <div class="editor-surface">
                <!-- 集合页的标题由顶栏切换与页签正文各自呈现，标题行不再重复一遍。 -->
                <header v-if="!runPresentation && tool !== 'workshop' && tool !== 'views'" class="editor-heading">
                    <div class="editor-path">
                        <strong class="view-title">{{
                            tool === 'drawing' ? selectedView?.name ?? t('scada.views') : t(toolLabels[tool])
                        }}</strong>
                    </div>
                    <!-- 优先读草稿里的真实画布尺寸：资产 profile 只在保存时同步，
                         画布被撑开（放了大图元）到保存之前，标签会一直停在旧尺寸。 -->
                    <span v-if="selectedView && tool === 'drawing'" class="view-dimensions"
                        :title="selectedView.assetId ? t('scada.assetId') + ': ' + selectedView.assetId : ''">{{
                            canvasSize?.width ?? selectedView.width }} × {{ canvasSize?.height ?? selectedView.height
                        }}</span>
                </header>
                <!-- 地址栏里的画面不在当前租户：已退回本租户默认画面，这里只说清发生了什么，
                     正文照常渲染（切租户后原来的实现会整块变成红色错误页，工坊也一起打不开）。
                     只在看画面/画面矩阵时提示——当时人在图元工坊或接口库，那条失效的画面参数
                     与他此刻要做的事无关，静默修正即可；独立运行态是给别人看的画面，也不挂提示。 -->
                <ElAlert v-if="unavailableViewId && !runPresentation && (tool === 'drawing' || tool === 'views')"
                    class="view-fallback-hint" type="warning" :closable="true" show-icon
                    :title="t('scada.viewFallback')" @close="dismissUnavailableView" />
                <div class="editor-content" :aria-busy="busy">
                    <div v-if="desktopState.error || operationError" class="workspace-state" role="alert">
                        <ElIcon class="state-icon error-icon">
                            <WarningFilled />
                        </ElIcon>
                        <p>{{ desktopState.error || operationError }}</p>
                        <ElButton :icon="Refresh" :disabled="busy" @click="reloadWorkspace(false)">{{
                            t('scada.retry')
                        }}</ElButton>
                    </div>
                    <div v-else-if="busy || (!desktopState.connected && mode === 'run')" class="workspace-state"
                        role="status">
                        <ElIcon class="state-icon is-loading">
                            <Loading />
                        </ElIcon>
                        <p>{{ t(busy ? 'scada.loadingWorkspace' : 'scada.connecting') }}</p>
                    </div>
                    <div v-else-if="!desktopState.connected && mode === 'edit'" class="workspace-connection-hint"
                        role="status">
                        <ElIcon>
                            <WarningFilled />
                        </ElIcon>
                        <span>{{ t('scada.connecting') }}</span>
                        <ElButton link type="primary" :disabled="busy" @click="reloadWorkspace(false)">{{
                            t('scada.retry')
                        }}</ElButton>
                    </div>
                    <ViewMatrix v-else-if="tool === 'views'" :views="views" :start-view-id="startViewId"
                        :plugins="SCADA_SYMBOL_PLUGINS" :disabled="controlsDisabled"
                        :can-recycle="capabilities.archivedViews" @open="changeEditor"
                        @create="openDialog('viewCreate')" @recycle="openArchivedViews" @command="viewCommand" />
                    <ProjectResources v-else-if="tool === 'variables' || tool === 'functions'"
                        :key="tool + ':' + generation" :kind="tool === 'variables' ? 'VARIABLE' : 'FUNCTION'"
                        @dirty="editorDirty = $event" @saving="drawingSaving = $event" />
                    <DeviceWorkspace v-else-if="tool === 'devices'" :key="'devices:' + generation"
                        :initial-device-id="deviceId" :initial-tab="deviceTab" @context="updateDeviceContext" />
                    <div v-else-if="tool === 'flows'" class="workspace-tool-content workspace-tool-content--flows">
                        <ElAlert :title="t('scada.flowScope')" type="info" :closable="false" />
                        <FlowEditor :key="'flows:' + generation" :flow-api="flowApi" @dirty="editorDirty = $event"
                            @saving="drawingSaving = $event" />
                    </div>
                    <div v-else-if="tool === 'drawing' && selectedView?.editor === 'unsupported'"
                        class="workspace-state" role="status">
                        <ElIcon class="state-icon">
                            <Collection />
                        </ElIcon>
                        <h2>{{ t('scada.legacyView') }}</h2>
                        <p>{{ t('scada.legacyViewHint') }}</p>
                        <p>{{ t('scada.createViewHint') }}</p>
                    </div>
                    <WorkshopPanel v-else-if="tool === 'workshop'" :key="'workshop:' + generation" :tab="workshopTab"
                        :disabled="controlsDisabled" :symbol-library="capabilities.symbolLibrary"
                        :api-library="capabilities.apiLibrary" :selected-code="explorerAsset"
                        :open-symbol="explorerOpen" :category-display-name="symbolCategoryDisplayName"
                        @opened="symbolOpened" @dirty="editorDirty = $event" @saving="drawingSaving = $event" />
                    <RuntimeEntryPanel v-else-if="tool === 'run-link'" :view-id="selectedViewId"
                        :view-name="selectedView?.name ?? ''" @open="enterRuntime" />
                    <ElEmpty v-else-if="!selectedView" :description="t('scada.createViewHint')" />
                    <ProjectDrawing v-else-if="selectedView.editor === 'drawing' && editorVisible" ref="drawingRef"
                        :key="selectedViewId + ':' + generation" :view-id="selectedViewId"
                        :plugins="SCADA_SYMBOL_PLUGINS" :symbol-library="capabilities.symbolLibrary"
                        :asset-history="capabilities.assetHistory" :device-binding="capabilities.deviceBindings"
                        :initial-category="props.initialCategory ?? ''" :highlight-node="highlightNode" :mode="mode"
                        :connected="desktopState.connected" :startup-view-name="startupView?.name ?? ''"
                        @dirty="editorDirty = $event" @saving="drawingSaving = $event"
                        @restored="reloadWorkspace(false)" @mode="changeMode" @device="inspectDevice"
                        @size="canvasSize = $event"
                        @screen="openDrawingScreen" @startup="openStartupSettings" @request="handleDrawingRequest" />
                </div>
                <footer v-if="tool !== 'drawing'" class="editor-status">
                    <span>{{ t(desktopState.connected ? 'scada.ready' : 'scada.connecting') }}</span>
                    <span v-if="startupView">
                        <ElIcon class="startup-icon">
                            <StarFilled />
                        </ElIcon>{{ t('scada.startupView') }}:
                        {{ startupView.name }}
                    </span>
                </footer>
            </div>
        </div>

        <ElDrawer v-model="categoryDrawer.visible" :append-to="workspace ?? 'body'"
            :title="categoryDrawer.kind === 'product' ? '管理产品分类' : '管理设备分类'" size="720px" destroy-on-close
            @closed="afterCategoryClosed">
            <component :is="capabilities.categoryManager" v-if="categoryDrawer.visible && capabilities.categoryManager"
                :kind="categoryDrawer.kind" />
        </ElDrawer>

        <ElDialog v-model="startupDialogVisible" :append-to="workspace ?? 'body'" :title="t('scada.startupView')"
            width="min(420px, 94vw)">
            <p class="startup-dialog-hint">{{ t('scada.startupViewHint') }}</p>
            <ElSelect v-model="startupTargetId" :placeholder="t('scada.startupViewEmpty')" style="width: 100%">
                <ElOption v-for="view in drawingViews" :key="view.id" :value="view.id" :label="view.name" />
            </ElSelect>
            <template #footer>
                <ElButton @click="startupDialogVisible = false">{{ t('scada.cancel') }}</ElButton>
                <ElButton type="primary" :disabled="!startupTargetId" @click="applyStartupView">{{
                    t('scada.setStartupView')
                }}</ElButton>
            </template>
        </ElDialog>

        <ElDialog v-model="bundlePlanVisible" :append-to="workspace ?? 'body'" :title="t('scada.bundlePlanTitle')"
            width="640px" @closed="resetBundlePlan">
            <p class="bundle-plan-hint">{{ t('scada.bundlePlanHint') }}</p>
            <p v-if="bundleFileName" class="bundle-plan-file">
                {{ t('scada.bundleFileSelected', { name: bundleFileName }) }}
            </p>
            <ElCheckbox v-model="bundleOverwrite" @change="previewBundle">
                {{ t('scada.bundleOverwrite') }}
            </ElCheckbox>
            <p v-if="bundlePlan" class="bundle-plan-summary">
                {{
                    t('scada.bundlePlanSummary', {
                        creates: bundlePlan.creates,
                        updates: bundlePlan.updates,
                        skipped: bundlePlan.skipped,
                        conflicts: bundlePlan.conflicts.length
                    })
                }}
            </p>
            <ElTable v-if="bundlePlan?.items?.length" :data="bundlePlan.items" max-height="320">
                <ElTableColumn :label="t('scada.assetCode')" prop="code" min-width="160" />
                <ElTableColumn :label="t('scada.assetName')" prop="name" min-width="140" />
                <ElTableColumn :label="t('scada.bundleAction')" width="100">
                    <template #default="{ row }">
                        <ElTag :type="row.action === 'CONFLICT'
                            ? 'danger'
                            : row.action === 'CREATE'
                                ? 'success'
                                : row.action === 'UPDATE'
                                    ? 'warning'
                                    : 'info'
                            " size="small">{{ bundleActionLabel(row.action) }}</ElTag>
                    </template>
                </ElTableColumn>
                <ElTableColumn :label="t('scada.bundleReason')" prop="reason" min-width="220" />
            </ElTable>
            <ElAlert v-if="bundlePlan && !bundlePlan.canImport" :title="t('scada.bundlePlanBlocked')" type="error"
                :closable="false" show-icon />
            <template #footer>
                <ElButton :disabled="bundleBusy" @click="bundlePlanVisible = false">{{
                    t('scada.bundleCancel')
                }}</ElButton>
                <ElButton type="primary" :loading="bundleBusy" :disabled="!bundlePlan?.canImport" @click="applyBundle">
                    {{ t('scada.bundleConfirm') }}</ElButton>
            </template>
        </ElDialog>

        <ElDialog v-model="archivedViewsVisible" :append-to="workspace ?? 'body'" :title="t('scada.viewRecycleTitle')"
            width="min(680px, 94vw)" :close-on-click-modal="!busy" :close-on-press-escape="!busy" :show-close="!busy">
            <ElAlert v-if="archivedViewsError" :title="archivedViewsError" type="error" :closable="false" />
            <ElTable v-loading="archivedViewsLoading || busy" :data="archivedViews" size="small" max-height="420">
                <ElTableColumn prop="name" :label="t('scada.viewName')" min-width="180" />
                <ElTableColumn prop="code" :label="t('scada.assetCode')" min-width="160" />
                <ElTableColumn prop="revision" :label="t('scada.assetRevision')" width="90" />
                <ElTableColumn :label="t('scada.changeRestore')" width="100">
                    <template #default="{ row }">
                        <ElButton link type="primary" :disabled="controlsDisabled || archivedViewsLoading"
                            @click="restoreArchivedView(row)">{{ t('scada.changeRestore') }}</ElButton>
                    </template>
                </ElTableColumn>
            </ElTable>
            <ElEmpty v-if="!archivedViews.length && !archivedViewsLoading && !archivedViewsError"
                :description="t('scada.viewRecycleEmpty')" :image-size="56" />
            <ElPagination v-if="archivedViewsTotal > 20" :current-page="archivedViewsPage" :page-size="20"
                :total="archivedViewsTotal" layout="prev, pager, next" @current-change="loadArchivedViews" />
        </ElDialog>

        <ElDialog v-model="dialogVisible" :append-to="workspace ?? 'body'" append-to-body :title="dialogTitle"
            :width="'min(440px, 94vw)'" :close-on-click-modal="false" :close-on-press-escape="!dialogBusy"
            :show-close="!dialogBusy">
            <ElForm label-position="top" @submit.prevent="confirmDialog">
                <ElFormItem :label="t('scada.viewName')" :error="nameError">
                    <ElInput v-model="form.name" :aria-label="t('scada.viewName')" :disabled="dialogBusy"
                        maxlength="128" autofocus @input="nameError = ''" />
                </ElFormItem>
                <!--
                    初始画面 = 建出来多大、里面有没有分区。以前这一行是固定文案「图元库（空白画面）」，
                    想建 1920×1080 的大屏只能先建再进编辑器改尺寸、手画分区。
                -->
                <ElFormItem v-if="form.action === 'viewCreate'" :label="t('scada.viewTemplate')">
                    <ElRadioGroup v-model="form.preset" :disabled="dialogBusy" class="preset-group">
                        <ElRadioButton v-for="preset in screenPresets" :key="preset.id" :value="preset.id">
                            {{ t(preset.label) }}
                        </ElRadioButton>
                    </ElRadioGroup>
                </ElFormItem>
            </ElForm>
            <template #footer>
                <ElButton :disabled="dialogBusy" @click="dialogVisible = false">{{
                    t('scada.cancel')
                }}</ElButton>
                <ElButton type="primary" :loading="dialogBusy" @click="confirmDialog">{{
                    t('scada.save')
                }}</ElButton>
            </template>
        </ElDialog>
    </section>
</template>

<style scoped src="./ProjectWorkspace.css" />
