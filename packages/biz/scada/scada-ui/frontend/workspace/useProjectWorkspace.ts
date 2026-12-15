import { useI18n } from '@scada-host/host/i18n.ts'
import { canvasWorkspaceCapabilities } from '@scada-host/workspace/capabilities.ts'
import type { EditorMode, WorkshopTab, WorkspaceTool } from '@scada-host/workspace/contracts.ts'
import {
    desktopState,
    ensureScadaConnection,
    scadaClient,
    type ScadaProjectState,
    type ScadaView,
    type ScadaViewState,
    type ScadaViewTemplate
} from '@scada-host/workspace/desktop.ts'
import type { DrawingContentKind } from '@scada-host/workspace/screen-content.mjs'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import {
    computed,
    nextTick,
    onActivated,
    onBeforeUnmount,
    onDeactivated,
    onMounted,
    reactive,
    ref,
    watch
} from 'vue'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { ScadaWorkspaceService, type ArchivedAssetView } from '../../shared/index.ts'
import { emptyExplorerTree, normalizeExplorerTree, type ExplorerTree } from './explorer-tree.mjs'
import { assetQuery, compactQuery, missingRequestedView, resolveSceneView, sameQuery } from './query-sync.mjs'
import { designQuery, isRuntimePresentation } from './runtime-presentation.mjs'
import { SCREEN_PRESETS, buildScreenScene, isScreenPreset } from './screen-preset.mjs'
import { resolveTool } from './tool-route.mjs'
import { useRuntimeFullscreen } from './useRuntimeFullscreen.ts'

export type { EditorMode, WorkshopTab, WorkspaceTool } from '@scada-host/workspace/contracts.ts'
const allTools: WorkspaceTool[] = [
    'views',
    'drawing',
    'workshop',
    'variables',
    'functions',
    'devices',
    'flows',
    'run-link'
]
type DialogAction = 'viewCreate' | 'viewRename' | 'viewSaveTemplate'
export type ViewCommand = 'rename' | 'duplicate' | 'delete' | 'startup'

interface WorkspaceSnapshot {
    projectState: ScadaProjectState
    viewState: ScadaViewState
    selectedId: string
    selectedTool?: WorkspaceTool
    createdBlank?: boolean
    /** 地址栏里指向本租户不存在画面的 `?view=`；只有 `fetchWorkspace` 会带。 */
    unavailableView?: string
}

export function useProjectWorkspace(
    initialMode: EditorMode = 'edit',
    initialTool: WorkspaceTool = 'views',
    initialDeviceTab = 'live',
    initialWorkshopTab: WorkshopTab = 'symbols',
    saveDrawing?: () => Promise<boolean>
) {
    const { t } = useI18n()
    // 回收站与版本恢复都归装配壳服务：状态机只关心「恢复成功没成功」。
    const workspaceService = useService(ScadaWorkspaceService)
    const capabilities = canvasWorkspaceCapabilities()
    const tools = capabilities.tools.length ? capabilities.tools : allTools
    // 旧页面的 initialTool 仍可能是 symbols / apis，统一落到工作台入口。
    const initial = resolveTool(initialTool)
    const defaultTool = initial.tool && tools.includes(initial.tool) ? initial.tool : tools[0]
    const route = useRoute()
    const router = useRouter()
    const queryString = (key: string) =>
        typeof route.query[key] === 'string' ? (route.query[key] as string) : ''
    const workspace = ref<HTMLElement>()
    // 运行态全屏的申请/回收；手势判断与浏览器拒绝都收敛在这个 composable 里。
    const { requestRuntimeFullscreen, leaveRuntimeFullscreen } = useRuntimeFullscreen(workspace)
    const views = ref<ScadaView[]>([])
    const archivedViews = ref<ArchivedAssetView[]>([])
    const archivedViewsTotal = ref(0)
    const archivedViewsPage = ref(1)
    const archivedViewsLoading = ref(false)
    const archivedViewsError = ref('')
    const archivedViewsVisible = ref(false)
    let archivedViewsRequest = 0
    // 告警定位后的图元高亮：只影响展示，不写入画面文档。
    const highlightNode = ref('')
    const selectedViewId = ref('')
    const startViewId = ref('')
    // 工作台分栏目录树：跟着租户布局（layout.explorer）落库，切换/新建都在这里改。
    const explorerTree = ref<ExplorerTree>(emptyExplorerTree())
    const mode = ref<EditorMode>(
        ['run', 'edit'].includes(queryString('mode'))
            ? (queryString('mode') as EditorMode)
            : initialMode
    )
    const sceneView = ref<'2d' | '3d'>(resolveSceneView(route.query.sceneView, undefined))
    const sceneState = ref<DrawingContentKind | 'creating' | 'new'>()
    const routeTool = computed(() => resolveTool(queryString('tool'), queryString('workshopTab')))
    const resolvedTool = routeTool.value
    const tool = ref<WorkspaceTool>(
        resolvedTool.tool && tools.includes(resolvedTool.tool as WorkspaceTool)
            ? (resolvedTool.tool as WorkspaceTool)
            : defaultTool === 'views' && tools.includes('drawing') && (mode.value === 'run' || queryString('view'))
                ? 'drawing'
                : defaultTool
    )
    const workshopTab = ref<WorkshopTab>(resolvedTool.tab ?? initialWorkshopTab)
    const deviceId = ref(queryString('device'))
    const deviceTab = ref(queryString('deviceTab') || initialDeviceTab)
    const drawingSaving = ref(false)
    const preparingRuntime = ref(false)
    const busy = ref(false)
    const confirming = ref(false)
    const operationError = ref('')
    // 地址栏里的 `?view=` 指向本租户不存在的画面时（切换租户、画面被删、转发别人的链接），
    // 只把它记下来做页内提示，不再让整块工作台失败。
    const unavailableViewId = ref('')
    const editorSuspended = ref(false)
    const editorDirty = ref(false)
    const generation = ref(0)
    const workspaceActive = ref(true)
    const fullscreen = ref(false)
    // 独立运行态：mode=run 即隐藏外壳与工作台，只展示运行内容；链接缺 standalone 由路由守卫补齐。
    const runtimePresentation = computed(() => isRuntimePresentation(route.query))
    const dialogVisible = ref(false)
    const storedTemplates = ref<ScadaViewTemplate[]>([])
    const templates = computed(() =>
        storedTemplates.value.filter((item) => item.editor === 'drawing')
    )
    const hasLegacyTemplates = computed(() =>
        storedTemplates.value.some((item) => item.editor !== 'drawing')
    )
    const nameError = ref('')
    const form = reactive({
        action: 'viewCreate' as DialogAction,
        id: '',
        name: '',
        template: 'drawing',
        // 新建画面的初始图纸（空白 / 16:9 驾驶舱 / 9:16 竖屏），见 `screen-preset.mjs`。
        preset: 'blank'
    })
    let revision = 0
    const dialogBusy = computed(() => busy.value)

    const desktop = scadaClient
    const selectedView = computed(() => views.value.find((view) => view.id === selectedViewId.value))
    const startupView = computed(() =>
        views.value.find((view) => view.id === startViewId.value && view.editor === 'drawing')
    )
    const controlsDisabled = computed(
        () =>
            !desktopState.connected ||
            busy.value ||
            drawingSaving.value ||
            preparingRuntime.value ||
            confirming.value ||
            Boolean(operationError.value)
    )
    // 设计态不依赖「SCADA 连接就绪」才挂载画布：实时通道只影响运行态读数，
    // 在此之前也应当能打开设计器、拖图元、渲染预览，否则空白期只剩一块留白。
    const editorVisible = computed(
        () =>
            workspaceActive.value &&
            !desktopState.error &&
            !operationError.value &&
            !editorSuspended.value &&
            Boolean(selectedView.value) &&
            (mode.value === 'edit' || desktopState.connected)
    )
    const dialogTitle = computed(() => t(`scada.${form.action}`))
    const canSwitchSceneView = computed(() =>
        sceneState.value === 'new' && tool.value === 'drawing' && mode.value === 'edit' && editorVisible.value
    )
    watch([generation, tool], () => {
        sceneState.value = undefined
        sceneView.value = queryString('view') === selectedViewId.value && queryString('sceneView') === '3d' ? '3d' : '2d'
    }, { flush: 'sync' })

    function chooseView(state: ScadaViewState, preferredId = '') {
        const drawingStartup = state.views.find(
            (view) => view.id === state.startViewId && view.editor === 'drawing'
        )
        // 默认优先打开启动画面，其次选择可编辑的画面。
        const candidates = [
            preferredId,
            state.viewId,
            drawingStartup?.id,
            state.views.find((view) => view.editor === 'drawing')?.id,
            state.startViewId,
            state.views[0]?.id
        ]
        return candidates.find((id) => state.views.some((view) => view.id === id)) ?? ''
    }

    async function fetchViews(projectState: ScadaProjectState, preferredId = '') {
        const viewState = await desktop!.scadaViews({ action: 'list' })
        return { projectState, viewState, selectedId: chooseView(viewState, preferredId) }
    }

    async function fetchWorkspace() {
        const projectState = await desktop!.scadaProjects({ action: 'list' })
        const requestedView = queryString('view')
        const preferredId = requestedView || selectedViewId.value
        const snapshot = await fetchViews(projectState, preferredId)
        // 链接里的画面在**当前租户**找不到（切租户、画面被删、转发了别的租户的链接）时：
        //
        // - 设计态：退回本租户的默认画面，把死参数从地址栏摘掉，页内提示一句。旧实现在这里
        //   直接 throw，异常被 performChange 写成 operationError，于是整块编辑区变成红色
        //   错误页：本租户的画面、图元工坊、接口库一起进不去，左侧目录也停在空态
        //   （工坊没挂载，资产缓存刚被租户切换清空且没人再拉）。一个失效的 URL 参数
        //   不该锁死整页。
        // - 运行态：不替代成别的画面 —— 运行链接是给操作员看的那一张，换成同租户的
        //   另一张等于展示了错误的生产画面。这里保持原来的明确报错。
        const missingView = missingRequestedView(snapshot.viewState.views, requestedView)
        if (missingView && mode.value === 'run') {
            throw new Error(t('scada.viewUnavailable'))
        }
        return missingView ? { ...snapshot, unavailableView: requestedView } : snapshot
    }

    async function loadArchivedViews(page = 1) {
        const current = ++archivedViewsRequest
        archivedViewsLoading.value = true
        archivedViewsError.value = ''
        try {
            const result = await workspaceService.archivedViews(page, 20)
            if (current !== archivedViewsRequest) return
            archivedViews.value = result.list ?? []
            archivedViewsTotal.value = Number(result.total ?? 0)
            archivedViewsPage.value = page
        } catch (cause) {
            if (current === archivedViewsRequest) {
                archivedViewsError.value = String((cause as Error).message ?? cause)
            }
        } finally {
            if (current === archivedViewsRequest) archivedViewsLoading.value = false
        }
    }

    async function openArchivedViews() {
        if (!capabilities.archivedViews) return
        if (controlsDisabled.value) return
        archivedViewsVisible.value = true
        await loadArchivedViews(1)
    }

    async function restoreArchivedView(asset: {
        id: string
        code: string
        name: string
        revision: string
    }) {
        if (controlsDisabled.value) return
        const restored = await performChange(
            async () => {
                const state = await workspaceService.restoreView(asset.id, asset.revision)
                if (!state.assets?.some((item) => item.id === asset.id && item.kind === 'SCREEN')) {
                    throw new Error(t('scada.assetUnavailable'))
                }
                const projectState = currentProjectState()
                const viewState = await desktop!.scadaViews({ action: 'list' })
                return { projectState, viewState, selectedId: chooseView(viewState, asset.code) }
            },
            t('scada.recycleConfirm', { name: asset.name })
        )
        if (restored) {
            archivedViewsVisible.value = false
            await loadArchivedViews(archivedViewsPage.value)
            ElMessage.success(t('scada.recycleDone'))
        }
    }

    function applySnapshot(snapshot: WorkspaceSnapshot) {
        archivedViewsRequest++
        archivedViewsVisible.value = false
        archivedViews.value = []
        archivedViewsTotal.value = 0
        archivedViewsPage.value = 1
        archivedViewsError.value = ''
        desktopState.scadaEndpoint = snapshot.projectState.endpoint
        views.value = snapshot.viewState.views
        if (Array.isArray(snapshot.viewState.templates)) {
            storedTemplates.value = snapshot.viewState.templates
        }
        startViewId.value = snapshot.viewState.startViewId ?? ''
        // 只有服务端真的带回了布局才覆盖：宿主没实现 explorer 时不能把本地整理结果抹掉。
        if (snapshot.viewState.explorer !== undefined) {
            explorerTree.value = normalizeExplorerTree(snapshot.viewState.explorer)
        }
        selectedViewId.value = snapshot.selectedId
        unavailableViewId.value = snapshot.unavailableView ?? ''
        if (snapshot.selectedTool) {
            const requested = resolveTool(snapshot.selectedTool)
            if (requested.tool && tools.includes(requested.tool as WorkspaceTool)) {
                tool.value = requested.tool as WorkspaceTool
            }
            if (requested.tab) workshopTab.value = requested.tab
        }
        generation.value++
        if (snapshot.createdBlank) {
            sceneState.value = 'creating'
            sceneView.value = '2d'
        }
        editorDirty.value = false
    }

    function currentProjectState(): ScadaProjectState {
        if (!desktopState.scadaEndpoint) {
            throw new Error(t('scada.projectUnavailable'))
        }
        return { endpoint: desktopState.scadaEndpoint }
    }

    async function confirmReload(message = '') {
        if (confirming.value) {
            return false
        }
        const saveReminder = editorDirty.value ? t('scada.saveBeforeReload') : ''
        const content = [message, saveReminder].filter(Boolean).join('\n\n')
        if (!content) {
            return true
        }
        confirming.value = true
        try {
            await ElMessageBox.confirm(content, t('scada.confirmChange'), {
                type: 'warning',
                appendTo: workspace.value,
                confirmButtonText: t('scada.continue'),
                cancelButtonText: t('scada.cancel'),
                closeOnClickModal: false
            })
            return true
        } catch (error) {
            if (error === 'cancel' || error === 'close') {
                return false
            }
            throw error
        } finally {
            confirming.value = false
        }
    }

    async function performChange(
        operation: () => Promise<WorkspaceSnapshot>,
        confirmation: boolean | string = true
    ) {
        if (
            !desktopState.connected ||
            !workspaceActive.value ||
            busy.value ||
            drawingSaving.value ||
            confirming.value
        ) {
            return false
        }
        const requestedRevision = revision
        if (
            confirmation !== false &&
            !(await confirmReload(typeof confirmation === 'string' ? confirmation : ''))
        ) {
            return false
        }
        if (requestedRevision !== revision || !desktopState.connected || !workspaceActive.value) {
            return false
        }
        const current = ++revision
        busy.value = true
        operationError.value = ''
        editorSuspended.value = true
        await nextTick()
        try {
            const snapshot = await operation()
            if (current !== revision || !desktopState.connected || !workspaceActive.value) {
                return false
            }
            applySnapshot(snapshot)
            editorSuspended.value = false
            await syncUrl(false)
            return true
        } catch (error) {
            if (current === revision) {
                operationError.value = error instanceof Error ? error.message : String(error)
            }
            return false
        } finally {
            if (current === revision) {
                busy.value = false
            }
        }
    }

    function reloadWorkspace(confirmation = true) {
        if (!desktopState.connected) {
            return ensureScadaConnection(true)
        }
        return performChange(fetchWorkspace, confirmation)
    }

    async function changeEditor(viewId: string, nextMode = mode.value) {
        const target = views.value.find((view) => view.id === viewId)
        unavailableViewId.value = ''
        const nextTool: WorkspaceTool = 'drawing'
        if (
            controlsDisabled.value ||
            (tool.value === nextTool && viewId === selectedViewId.value && nextMode === mode.value)
        ) {
            return
        }
        if (
            tool.value === nextTool &&
            viewId === selectedViewId.value &&
            selectedView.value?.editor === target?.editor
        ) {
            mode.value = nextMode
            await syncUrl()
            return
        }
        const requestedRevision = revision
        if (
            !(await confirmReload()) ||
            requestedRevision !== revision ||
            !desktopState.connected ||
            !workspaceActive.value
        ) {
            return
        }
        editorSuspended.value = true
        await nextTick()
        selectedViewId.value = viewId
        tool.value = nextTool
        editorDirty.value = false
        mode.value = nextMode
        generation.value++
        editorSuspended.value = false
        await syncUrl()
    }

    function restoreSceneView(requested: unknown) {
        sceneView.value = resolveSceneView(requested, sceneState.value)
        if (requested !== sceneView.value && tool.value === 'drawing') void syncUrl(false)
    }

    function onSceneContent(kind: DrawingContentKind) {
        sceneState.value = sceneState.value === 'creating' && kind === 'empty' ? 'new' : kind
        restoreSceneView(sceneView.value)
    }

    function changeSceneView(value: string | number | boolean | undefined) {
        if (!canSwitchSceneView.value || controlsDisabled.value || value === sceneView.value) return
        if (value !== '2d' && value !== '3d') return
        sceneView.value = value
        void syncUrl()
    }

    async function changeMode(value: string | number | boolean | undefined) {
        if ((value !== 'edit' && value !== 'run') || controlsDisabled.value) {
            return
        }
        if (value === 'run' && editorDirty.value) {
            const viewId = selectedViewId.value
            const currentGeneration = generation.value
            preparingRuntime.value = true
            let saved = false
            try {
                saved = (await saveDrawing?.()) ?? false
                // 等待保存状态与脏标记上抛，保存期间的新修改仍应阻止运行旧快照。
                await nextTick()
            } finally {
                preparingRuntime.value = false
            }
            if (
                !saved ||
                editorDirty.value ||
                !workspaceActive.value ||
                viewId !== selectedViewId.value ||
                currentGeneration !== generation.value
            ) {
                return
            }
        }
        if (controlsDisabled.value) {
            return
        }
        if (value === 'run') {
            void requestRuntimeFullscreen()
        }
        await changeEditor(selectedViewId.value, value)
    }

    function openDialog(action: DialogAction, view?: ScadaView) {
        form.action = action
        form.id = view?.id ?? ''
        form.name = view?.name ?? ''
        form.template = 'drawing'
        form.preset = 'blank'
        nameError.value = ''
        dialogVisible.value = true
    }

    function confirmDialog() {
        return saveDialog()
    }

    async function saveDialog() {
        const name = form.name.trim()
        if (!name) {
            nameError.value = t('scada.nameRequired')
            return
        }
        const { action, id, template } = form
        const handlers: Record<DialogAction, () => Promise<WorkspaceSnapshot>> = {
            viewCreate: async () => {
                const projectState = currentProjectState()
                const viewState = await desktop!.scadaViews({
                    action: 'create',
                    name,
                    template
                })
                const created = chooseView(viewState, viewState.viewId)
                // 预设不是空白时再补一次 `save-drawing`：`create` 只建一份 1440×900 的空图，
                // 想建大屏就必须把尺寸和分区写进图纸。两条动作都是既有的，没有新端点。
                const preset = isScreenPreset(form.preset) ? form.preset : 'blank'
                const saved =
                    preset === 'blank' || !created
                        ? viewState
                        : await applyPresetToView(created, buildScreenScene(preset))
                return {
                    projectState,
                    viewState: saved,
                    selectedId: chooseView(saved, created),
                    createdBlank: preset === 'blank' && template === 'drawing' && created === viewState.viewId,
                    selectedTool: 'drawing'
                }
            },
            viewSaveTemplate: async () => {
                const projectState = currentProjectState()
                const viewState = await desktop!.scadaViews({
                    action: 'save-template',
                    id: selectedViewId.value,
                    name
                })
                return { projectState, viewState, selectedId: chooseView(viewState, selectedViewId.value) }
            },
            viewRename: async () => {
                const projectState = currentProjectState()
                const viewState = await desktop!.scadaViews({
                    action: 'rename',
                    id,
                    name
                })
                return { projectState, viewState, selectedId: chooseView(viewState, selectedViewId.value) }
            }
        }
        if (await performChange(handlers[action])) {
            dialogVisible.value = false
        }
    }

    async function viewCommand(command: ViewCommand, view: ScadaView) {
        if (controlsDisabled.value) {
            return
        }
        if (command === 'rename') {
            openDialog('viewRename', view)
            return
        }
        if (view.editor !== 'drawing' && ['duplicate', 'startup'].includes(command)) {
            return
        }
        const confirmation =
            command === 'delete' ? `${t('scada.viewDeleteConfirm')}\n${view.name}` : true
        await performChange(async () => {
            const projectState = currentProjectState()
            const viewState = await desktop!.scadaViews({
                action: command,
                id: view.id
            })
            const preferredId = command === 'duplicate' ? viewState.viewId : selectedViewId.value
            return {
                projectState,
                viewState,
                selectedId: chooseView(viewState, preferredId),
                selectedTool: command === 'duplicate' ? 'drawing' : undefined
            }
        }, confirmation)
    }

    function openSaveTemplate() {
        if (!capabilities.templates) return
        if (!selectedViewId.value || selectedView.value?.editor !== 'drawing') return
        form.action = 'viewSaveTemplate'
        form.id = selectedViewId.value
        form.name = selectedView.value?.name ? selectedView.value.name + ' 模板' : ''
        nameError.value = ''
        dialogVisible.value = true
    }

    /**
     * 把预设图纸写进刚建好的画面。
     *
     * 复用 `read-drawing` → `save-drawing` 两步：`create` 只建一份默认尺寸的空图，
     * 尺寸与分区都要通过保存图纸落库（`withDrawingContent` 会按 `scene.width/height`
     * 同步 `profile`）。不另开「按尺寸建画面」的端点 —— 那条路只有建设时会用，
     * 却要在桌面 IPC、浏览器网关、Kotlin 侧各实现一遍。
     */
    async function applyPresetToView(viewId: string, document: DrawingScene): Promise<ScadaViewState> {
        const read = await desktop!.scadaViews({ action: 'read-drawing', id: viewId })
        if (!read.revision) throw new Error(t('scada.viewUnavailable'))
        return desktop!.scadaViews({
            action: 'save-drawing',
            id: viewId,
            expectedRevision: read.revision,
            document
        })
    }

    // 从工程内模板新建画面（白皮书 §5.7.9 窗口复用）。
    /**
     * 由宿主页面直接建一张图元页面并保存图纸（图元设备这类「整页一个布局图元」的页面用）。
     * 复用同一套 create/save-drawing 协议，不另开写入通道。
     */
    async function createDrawingView(name: string, document: DrawingScene): Promise<string | null> {
        if (!desktopState.connected || busy.value) return null
        busy.value = true
        operationError.value = ''
        try {
            const projectState = currentProjectState()
            const created = await desktop!.scadaViews({
                action: 'create',
                name,
                template: 'drawing'
            })
            const viewId = String(created.viewId ?? '')
            if (!viewId) throw new Error(t('scada.viewUnavailable'))
            const read = await desktop!.scadaViews({
                action: 'read-drawing',
                id: viewId
            })
            const saved = await desktop!.scadaViews({
                action: 'save-drawing',
                id: viewId,
                expectedRevision: read.revision,
                document
            })
            applySnapshot({
                projectState,
                viewState: saved,
                selectedId: chooseView(saved, viewId)
            })
            await syncUrl(false)
            return viewId
        } catch (error) {
            operationError.value = error instanceof Error ? error.message : String(error)
            return null
        } finally {
            busy.value = false
        }
    }

    async function createFromTemplate(template: string) {
        if (!templates.value.some((item) => item.name === template)) return
        form.action = 'viewCreate'
        form.id = ''
        form.name = template + ' 画面'
        form.template = template
        await saveDialogOnce()
    }

    async function saveDialogOnce() {
        const name = form.name.trim()
        if (!name) {
            nameError.value = t('scada.nameRequired')
            return
        }
        if (!(await confirmReload())) {
            return
        }
        nameError.value = ''
        busy.value = true
        try {
            const projectState = currentProjectState()
            const viewState = await desktop!.scadaViews({
                action: 'create',
                name,
                template: form.template
            })
            applySnapshot({
                projectState,
                viewState,
                selectedId: chooseView(viewState, viewState.viewId)
            })
            await syncUrl()
        } catch (error) {
            operationError.value = error instanceof Error ? error.message : String(error)
        } finally {
            busy.value = false
        }
    }

    async function deleteTemplate(name: string) {
        const viewState = await desktop!.scadaViews({
            action: 'delete-template',
            name
        })
        storedTemplates.value = viewState.templates ?? []
    }

    // 画面菜单的「另存为模板」入口（含确认由对话框承担）。
    async function viewCommandWithTemplate(command: ViewCommand | 'save-template', view: ScadaView) {
        if (command === 'save-template') {
            await changeEditor(view.id)
            if (selectedViewId.value !== view.id) {
                return
            }
            openSaveTemplate()
            return Promise.resolve()
        }
        return viewCommand(command as ViewCommand, view)
    }

    /**
     * 运行入口「打开运行画面」：切到画面页签并进入运行态（运行态即独立全屏展示）。
     * 复用 changeTool/changeEditor 的未保存确认与 URL 同步，不另写一套页签切换。
     */
    async function enterRuntime() {
        if (!capabilities.runtimeEntry) return
        await changeTool('drawing')
        if (tool.value !== 'drawing') {
            return
        }
        await changeMode('run')
    }

    /** 退出独立运行态：回到设计态并移除 standalone，画面与页签保持不变。 */
    async function exitRuntime() {
        if (!workspaceActive.value || !runtimePresentation.value) {
            return
        }
        await router.replace({ query: designQuery(route.query), hash: route.hash })
    }

    async function toggleFullscreen() {
        try {
            if (document.fullscreenElement === workspace.value) {
                await document.exitFullscreen()
                return
            }
            await workspace.value?.requestFullscreen()
        } catch (error) {
            ElMessage({
                message: error instanceof Error ? error.message : String(error),
                type: 'error',
                appendTo: workspace.value
            })
        }
    }

    function updateFullscreen() {
        const wasFullscreen = fullscreen.value
        fullscreen.value = document.fullscreenElement === workspace.value
        // 浏览器与运行浮条退出全屏时，都恢复当前工作台的编辑态。
        if (wasFullscreen && !fullscreen.value && workspaceActive.value && runtimePresentation.value) {
            void exitRuntime()
        }
    }

    function dismissUnavailableView() {
        unavailableViewId.value = ''
    }

    function pauseWorkspace() {
        revision++
        busy.value = false
        editorSuspended.value = true
        dialogVisible.value = false
    }

    async function syncUrl(push = true) {
        // URL 只由「当前激活的实例」写。被 KeepAlive 停用的实例如果还能 push/replace，
        // 就会拿它自己那份 tool/selectedView 去覆盖当前链接，两个实例互相改 URL。
        if (!workspaceActive.value) {
            return
        }
        const symbolView = routeTool.value.symbolView ?? route.query.symbolView
        const query = compactQuery({
            ...route.query,
            // 画面统一使用 view，并清理旧大屏深链接的 dash 参数。
            view: undefined,
            dash: undefined,
            ...assetQuery(selectedView.value),
            mode: mode.value,
            sceneView: tool.value === 'drawing' || tool.value === 'run-link' ? sceneView.value : undefined,
            tool: tool.value,
            workshopTab: tool.value === 'workshop' ? workshopTab.value : undefined,
            symbolView: tool.value === 'workshop' && workshopTab.value === 'symbols' && symbolView === '3d' ? '3d' : undefined,
            asset:
                ['variables', 'functions'].includes(tool.value) && route.query.tool === tool.value
                    ? route.query.asset
                    : undefined,
            device: deviceId.value || undefined,
            deviceTab: deviceId.value ? deviceTab.value : undefined
        })
        // 参数没变就不产生导航：并发调用（UI 点击 + 数据加载回调）会各自触发一次
        // push/replace，重复项在多页签里就是多出来的同名页签。
        if (sameQuery(route.query, query)) {
            return
        }
        await router[push ? 'push' : 'replace']({ query, hash: route.hash })
    }

    async function changeTool(value: string, tab?: WorkshopTab) {
        if (!tools.includes(value as WorkspaceTool) || controlsDisabled.value) {
            return
        }
        unavailableViewId.value = ''
        if (value === tool.value) {
            // 同一工具内的页签切换不需要未保存确认，也不重建编辑器。
            if (tab) changeWorkshopTab(tab)
            return
        }
        if (!(await confirmReload())) {
            return
        }
        if (value === 'drawing' && selectedView.value?.editor !== 'drawing') {
            const first = views.value.find((view) => view.editor === 'drawing')
            selectedViewId.value = first?.id ?? ''
        }
        tool.value = value as WorkspaceTool
        if (tab) workshopTab.value = tab
        editorDirty.value = false
        generation.value++
        await syncUrl()
    }

    async function inspectDevice(id: string) {
        if (!(await confirmReload())) {
            return
        }
        unavailableViewId.value = ''
        deviceId.value = id
        deviceTab.value = 'live'
        tool.value = 'devices'
        editorDirty.value = false
        await syncUrl()
    }

    function updateDeviceContext(context: { deviceId: string; tab: string; replace?: boolean }) {
        if (deviceId.value === context.deviceId && deviceTab.value === context.tab) {
            return
        }
        deviceId.value = context.deviceId
        deviceTab.value = context.tab
        void syncUrl(!context.replace)
    }

    onBeforeRouteLeave(() => (drawingSaving.value ? false : confirmReload()))
    onBeforeRouteUpdate((to) => {
        const currentSelection = selectedViewId.value
        const resourceChanged =
            (to.query.view || '') !== currentSelection ||
            (resolveTool(to.query.tool as string | undefined).tool ?? initialTool) !== tool.value
        return resourceChanged ? (drawingSaving.value ? false : confirmReload()) : true
    })
    watch(
        () => route.query,
        async () => {
            if (!workspaceActive.value || !desktopState.connected || busy.value) {
                return
            }
            const requested = routeTool.value
            if (requested.tool && tools.includes(requested.tool as WorkspaceTool)) {
                tool.value = requested.tool as WorkspaceTool
            }
            if (requested.tab) workshopTab.value = requested.tab
            else if (requested.tool === 'workshop') workshopTab.value = initialWorkshopTab
            mode.value = queryString('mode') === 'run' ? 'run' : 'edit'
            deviceId.value = queryString('device')
            deviceTab.value = queryString('deviceTab') || initialDeviceTab
            if (
                queryString('view') && queryString('view') !== selectedViewId.value
            ) {
                await reloadWorkspace(false)
            } else if (requested.symbolView || queryString('tool') === 'dashboards' || queryString('dash')) {
                await syncUrl(false)
            } else {
                restoreSceneView(route.query.sceneView)
            }
        }
    )

    // 任何离开运行态的路径（退出按钮、浏览器后退、外部跳转）都回收本工作台的全屏。
    watch(runtimePresentation, (active) => {
        if (!active) void leaveRuntimeFullscreen()
    })
    watch(
        () => desktopState.connected,
        (connected) => {
            if (connected && workspaceActive.value) {
                void reloadWorkspace(false)
                return
            }
            pauseWorkspace()
            views.value = []
            selectedViewId.value = ''
            startViewId.value = ''
            operationError.value = ''
        },
        { immediate: true }
    )

    onMounted(() => {
        void ensureScadaConnection()
        document.addEventListener('fullscreenchange', updateFullscreen)
    })
    onActivated(() => {
        workspaceActive.value = true
        if (desktopState.connected) {
            void reloadWorkspace(false)
        }
    })
    onDeactivated(() => {
        workspaceActive.value = false
        pauseWorkspace()
    })
    onBeforeUnmount(() => {
        pauseWorkspace()
        flushExplorer()
        document.removeEventListener('fullscreenchange', updateFullscreen)
    })

    /**
     * 目录树的持久化。
     *
     * 建目录、拖条目都是低频动作，连续操作（建一串目录）不该每条都发一次整库 PUT：
     * 合并成 600ms 的尾触发；卸载时把未落库的改动立刻发出去，避免关页面丢整理结果。
     * 保存失败只记到 `operationError`，用户还能继续用当前会话的目录树。
     */
    let explorerSaveTimer: ReturnType<typeof setTimeout> | undefined
    let explorerSaveVersion = 0

    function setExplorerTree(next: ExplorerTree) {
        explorerTree.value = next
        if (explorerSaveTimer) clearTimeout(explorerSaveTimer)
        explorerSaveTimer = setTimeout(() => {
            explorerSaveTimer = undefined
            void persistExplorer()
        }, 600)
    }

    async function persistExplorer() {
        if (!desktopState.connected) return
        const version = ++explorerSaveVersion
        try {
            await desktop.scadaViews({ action: 'save-explorer', explorer: explorerTree.value })
        } catch (cause) {
            if (version === explorerSaveVersion) {
                operationError.value = cause instanceof Error ? cause.message : String(cause)
            }
        }
    }

    function flushExplorer() {
        if (!explorerSaveTimer) return
        clearTimeout(explorerSaveTimer)
        explorerSaveTimer = undefined
        void persistExplorer()
    }

    function changeWorkshopTab(value: WorkshopTab) {
        if (workshopTab.value === value) return
        workshopTab.value = value
        void syncUrl(false)
    }

    return {
        capabilities,
        workshopTab,
        changeWorkshopTab,
        explorerTree,
        setExplorerTree,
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
        sceneView,
        canSwitchSceneView,
        onSceneContent,
        changeSceneView,
        tool,
        deviceId,
        deviceTab,
        drawingSaving,
        editorDirty,
        changeTool,
        inspectDevice,
        updateDeviceContext,
        busy,
        operationError,
        unavailableViewId,
        dismissUnavailableView,
        generation,
        fullscreen,
        runtimePresentation,
        enterRuntime,
        exitRuntime,
        dialogVisible,
        screenPresets: SCREEN_PRESETS,
        templates,
        hasLegacyTemplates,
        nameError,
        form,
        openSaveTemplate,
        createFromTemplate,
        createDrawingView,
        deleteTemplate,
        viewCommandWithTemplate,
        controlsDisabled,
        editorVisible,
        dialogTitle,
        reloadWorkspace,
        changeEditor,
        highlightNode,
        changeMode,
        openDialog,
        saveDialog,
        confirmDialog,
        viewCommand,
        toggleFullscreen,
        dialogBusy
    }
}
