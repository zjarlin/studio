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
import { ElMessage, ElMessageBox } from 'element-plus'
import { onBeforeRouteLeave, onBeforeRouteUpdate, useRoute, useRouter } from 'vue-router'
import { useI18n } from '../host/i18n'
import { canvasProjectContext } from '../host/project-context'
import { canvasWorkspaceCapabilities } from './capabilities'
import { isWorkshopTab, resolveTool, resolveWorkshopTab } from './tool-route.mjs'
import { assetQuery, compactQuery, sameQuery } from './query-sync.mjs'
import { designQuery, isRuntimePresentation } from './runtime-presentation.mjs'
import { useRuntimeFullscreen } from './useRuntimeFullscreen'
import request from '../host/request'
import type { DrawingScene } from '../graphics/scene.mjs'
import {
  desktopState,
  scadaClient,
  ensureScadaConnection,
  type ScadaProject,
  type ScadaProjectState,
  type ScadaView,
  type ScadaViewState,
  type ScadaViewTemplate,
  type ScadaImportConflict,
  type ScadaImportSource,
  type ScadaImportState,
  type ScadaImportBinding
} from './desktop'

type EditorMode = 'edit' | 'run'
export type WorkspaceTool =
  | 'drawing'
  | 'dashboards'
  | 'workshop'
  | 'variables'
  | 'functions'
  | 'devices'
  | 'flows'
  | 'run-link'
const allTools: WorkspaceTool[] = [
  'drawing',
  'dashboards',
  'workshop',
  'variables',
  'functions',
  'devices',
  'flows',
  'run-link'
]
type DialogAction = 'viewCreate' | 'viewRename' | 'viewSaveTemplate' | 'projectImport'
export type ViewCommand = 'rename' | 'duplicate' | 'delete' | 'startup'

/** 工作台内的两个页签；图元工坊与接口库不再各占一个侧栏入口。 */
export type WorkshopTab = 'symbols' | 'apis'


interface WorkspaceSnapshot {
  projectState: ScadaProjectState
  viewState: ScadaViewState
  selectedId: string
  selectedTool?: WorkspaceTool
}

export function useProjectWorkspace(
  initialMode: EditorMode = 'edit',
  initialTool: WorkspaceTool = 'drawing',
  initialDeviceTab = 'live',
  initialWorkshopTab: WorkshopTab = 'symbols'
) {
  const { t } = useI18n()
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
  const projects = ref<ScadaProject[]>([])
  const views = ref<ScadaView[]>([])
  const archivedViews = ref<{ id: string; code: string; name: string; revision: string }[]>([])
  const archivedViewsTotal = ref(0)
  const archivedViewsPage = ref(1)
  const archivedViewsLoading = ref(false)
  const archivedViewsError = ref('')
  const archivedViewsVisible = ref(false)
  let archivedViewsRequest = 0
  const activeProjectId = ref('')
  // 报警定位后的图元高亮：只影响展示，不写入画面文档。
  const highlightNode = ref('')
  const selectedViewId = ref('')
  const startViewId = ref('')
  const mode = ref<EditorMode>(
    ['run', 'edit'].includes(queryString('mode'))
      ? (queryString('mode') as EditorMode)
      : initialMode
  )
  const resolvedTool = resolveTool(queryString('tool'))
  const tool = ref<WorkspaceTool>(
    resolvedTool.tool && tools.includes(resolvedTool.tool as WorkspaceTool)
      ? (resolvedTool.tool as WorkspaceTool)
      : defaultTool
  )
  const workshopTab = ref<WorkshopTab>(
    resolveWorkshopTab(queryString('tool'), queryString('workshopTab'), initialWorkshopTab) as WorkshopTab
  )
  const deviceId = ref(queryString('device'))
  const deviceTab = ref(queryString('deviceTab') || initialDeviceTab)
  const drawingSaving = ref(false)
  const busy = ref(false)
  const confirming = ref(false)
  const operationError = ref('')
  const editorSuspended = ref(false)
  const editorDirty = ref(false)
  const generation = ref(0)
  const workspaceActive = ref(true)
  const narrowViewport = ref(false)
  const sidebarOpen = ref(true)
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
  // 工程引入（白皮书 §5.7.6 并行开发）：来源工程、可选模块与冲突提示。
  const importSources = ref<ScadaImportSource[]>([])
  const importModules = ref<{ id: string; label: string }[]>([])
  const importConflicts = ref<ScadaImportConflict[]>([])
  const importAccepted = ref<Record<string, number>>({})
  const importBusy = ref(false)
  const importError = ref('')
  const importPlan = ref<ScadaImportState>()
  const importBindings = ref<ScadaImportBinding[]>([])
  const importReuseIds = ref<string[]>([])
  const importReceipt = ref('')
  const form = reactive({
    action: 'viewCreate' as DialogAction,
    id: '',
    name: '',
    template: 'drawing',
    sourceProjectId: '',
    modules: [] as string[]
  })
  let revision = 0
  const availableImportModules = computed(() => importModules.value)
  const dialogBusy = computed(() => busy.value || importBusy.value)
  const canImport = computed(
    () =>
      Boolean(importReceipt.value) &&
      importReceipt.value === JSON.stringify(importInput()) &&
      !dialogBusy.value &&
      importPlan.value?.canImport === true
  )

  function importInput() {
    return {
      projectId: activeProjectId.value,
      sourceProjectId: form.sourceProjectId,
      modules: form.modules,
      reuseIds: importReuseIds.value,
      bindings: importBindings.value
    }
  }

  const desktop = scadaClient
  const activeProject = computed(() =>
    projects.value.find((project) => project.id === activeProjectId.value)
  )
  const selectedView = computed(() => views.value.find((view) => view.id === selectedViewId.value))
  const startupView = computed(() =>
    views.value.find((view) => view.id === startViewId.value && view.editor === 'drawing')
  )
  const controlsDisabled = computed(
    () =>
      !desktopState.connected ||
      busy.value ||
      importBusy.value ||
      drawingSaving.value ||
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

  function chooseView(state: ScadaViewState, preferredId = '') {
    const drawingStartup = state.views.find(
      (view) => view.id === state.startViewId && view.editor === 'drawing'
    )
    // 大屏和组态画面共用同一个列表；默认仍优先落到可编辑的组态画面。
    const candidates = [
      preferredId,
      state.viewId,
      drawingStartup?.id,
      state.views.find((view) => view.editor === 'drawing')?.id,
      state.startViewId,
      state.views.find((view) => view.editor === 'dashboard')?.id,
      state.views[0]?.id
    ]
    return candidates.find((id) => state.views.some((view) => view.id === id)) ?? ''
  }

  async function fetchViews(projectState: ScadaProjectState, preferredId = '') {
    const viewState = await desktop!.scadaViews({
      projectId: projectState.activeId,
      action: 'list'
    })
    return { projectState, viewState, selectedId: chooseView(viewState, preferredId) }
  }

  async function fetchWorkspace() {
    // 单项目宿主可以不把 project 写进 URL：上下文就是唯一真相源。
    const contextProject = canvasProjectContext().id
    const requestedProject = queryString('project') || contextProject
    if (!requestedProject || requestedProject !== contextProject) {
      throw new Error(t('scada.projectUnavailable'))
    }
    const projectState = await desktop!.scadaProjects({ action: 'list', id: requestedProject })
    const requestedView = queryString('view')
    const requestedDashboard = queryString('dash')
    const preferredId =
      requestedView ||
      requestedDashboard ||
      (projectState.activeId === activeProjectId.value ? selectedViewId.value : '')
    const snapshot = await fetchViews(projectState, preferredId)
    if (requestedView && !snapshot.viewState.views.some((view) => view.id === requestedView)) {
      throw new Error(t('scada.viewUnavailable'))
    }
    return snapshot
  }

  async function loadArchivedViews(page = 1) {
    const projectId = activeProjectId.value
    const current = ++archivedViewsRequest
    archivedViewsLoading.value = true
    archivedViewsError.value = ''
    try {
      const result = await request.get<{
        list: { id: string; code: string; name: string; revision: string }[]
        total: number | string
      }>({
        url: '/iot/scada-asset/archived',
        params: { projectId, kind: 'SCREEN', pageNo: page, pageSize: 20 }
      })
      if (current !== archivedViewsRequest || projectId !== activeProjectId.value) return
      archivedViews.value = result.list ?? []
      archivedViewsTotal.value = Number(result.total ?? 0)
      archivedViewsPage.value = page
    } catch (cause) {
      if (current === archivedViewsRequest && projectId === activeProjectId.value) {
        archivedViewsError.value = String((cause as Error).message ?? cause)
      }
    } finally {
      if (current === archivedViewsRequest) archivedViewsLoading.value = false
    }
  }

  async function openArchivedViews() {
    if (!capabilities.archivedViews) return
    if (controlsDisabled.value || !activeProjectId.value) return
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
    const projectId = activeProjectId.value
    const restored = await performChange(
      async () => {
        if (projectId !== activeProjectId.value) throw new Error(t('scada.projectUnavailable'))
        const state = await request.post<{ assets: { id: string; kind: string; code: string }[] }>({
          url: '/iot/scada-asset/restore-resource',
          params: { projectId },
          data: { id: asset.id, expectedRevision: asset.revision }
        })
        if (projectId !== activeProjectId.value) throw new Error(t('scada.projectUnavailable'))
        if (!state.assets?.some((item) => item.id === asset.id && item.kind === 'SCREEN')) {
          throw new Error(t('scada.assetUnavailable'))
        }
        const projectState = currentProjectState()
        const viewState = await desktop!.scadaViews({ projectId, action: 'list' })
        return { projectState, viewState, selectedId: chooseView(viewState, asset.code) }
      },
      t('scada.recycleConfirm', { name: asset.name })
    )
    if (restored && projectId === activeProjectId.value) {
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
    projects.value = snapshot.projectState.projects
    activeProjectId.value = snapshot.projectState.activeId
    desktopState.scadaEndpoint = snapshot.projectState.endpoint
    views.value = snapshot.viewState.views
    if (Array.isArray(snapshot.viewState.templates)) {
      storedTemplates.value = snapshot.viewState.templates
    }
    startViewId.value = snapshot.viewState.startViewId ?? ''
    selectedViewId.value = snapshot.selectedId
    if (snapshot.selectedTool) {
      const requested = resolveTool(snapshot.selectedTool)
      if (requested.tool && tools.includes(requested.tool as WorkspaceTool)) {
        tool.value = requested.tool as WorkspaceTool
      }
      if (requested.tab) workshopTab.value = requested.tab
    }
    // 只在链接自相矛盾时才用资产编辑器纠正工具：
    // view(组态画面) 配 tool=dashboards，或 dash(大屏) 配 tool=drawing/其它工具。
    // 反过来（大屏工具但没选大屏、组态工具但没选组态画面）是合法空态，不能纠正，
    // 否则刚点「大屏」就被改回 drawing，链接来回抖动。
    const selected = views.value.find((view) => view.id === selectedViewId.value)
    const conflictsWithTool =
      (queryString('view') && selected?.editor === 'dashboard' && tool.value === 'drawing') ||
      (queryString('dash') && selected?.editor === 'drawing' && tool.value === 'dashboards')
    if (conflictsWithTool) {
      tool.value = selected?.editor === 'dashboard' ? 'dashboards' : 'drawing'
    }
    generation.value++
    editorDirty.value = false
  }

  /** 大屏保存/删除后只刷新导航列表，不重载当前编辑器，避免丢失滚动与选择。 */
  async function refreshViewList(preferredId = '') {
    if (!desktopState.connected || !activeProjectId.value) return
    try {
      const state = await desktop!.scadaViews({
        projectId: activeProjectId.value,
        action: 'list'
      })
      views.value = state.views
      startViewId.value = state.startViewId ?? startViewId.value
      const preferred = state.views.find((view) => view.id === preferredId)
      if (preferred) {
        selectedViewId.value = preferred.id
        tool.value = preferred.editor === 'dashboard' ? 'dashboards' : 'drawing'
        await syncUrl(false)
        return
      }
      if (selectedViewId.value && !state.views.some((view) => view.id === selectedViewId.value)) {
        // 删掉最后一张大屏时留在空态，让「新增大屏」仍可见，不把用户甩回组态画面。
        if (tool.value === 'dashboards') {
          const nextDashboard = state.views.find((view) => view.editor === 'dashboard')
          selectedViewId.value = nextDashboard?.id ?? ''
        } else {
          const fallback =
            state.views.find((view) => view.editor === 'drawing') ??
            state.views.find((view) => view.editor === 'dashboard')
          selectedViewId.value = fallback?.id ?? ''
          if (!fallback) tool.value = 'drawing'
        }
        await syncUrl(false)
      }
    } catch (error) {
      operationError.value = error instanceof Error ? error.message : String(error)
    }
  }

  function currentProjectState(): ScadaProjectState {
    if (!desktopState.scadaEndpoint || !activeProjectId.value) {
      throw new Error(t('scada.projectUnavailable'))
    }
    return {
      activeId: activeProjectId.value,
      projects: projects.value,
      endpoint: desktopState.scadaEndpoint
    }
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
    const nextTool: WorkspaceTool = target?.editor === 'dashboard' ? 'dashboards' : 'drawing'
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
      mode.value = nextTool === 'dashboards' ? 'edit' : nextMode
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
    // 大屏工具栏自己维护编辑/运行态；进入大屏时统一按设计态展示。
    mode.value = nextTool === 'dashboards' ? 'edit' : nextMode
    generation.value++
    editorSuspended.value = false
    await syncUrl()
    if (narrowViewport.value) {
      sidebarOpen.value = false
    }
  }

  function changeMode(value: string | number | boolean | undefined) {
    if (value === 'edit' || value === 'run') {
      // 切到运行态通常意味着「现场看画面」：先同步发起全屏请求以保留用户手势，
      // 有未保存改动时不能抢先全屏，否则确认框会被全屏层挡住。
      if (value === 'run' && !editorDirty.value && !controlsDisabled.value) {
        void requestRuntimeFullscreen()
      }
      void changeEditor(selectedViewId.value, value)
    }
  }

  function openDialog(action: DialogAction, view?: ScadaView) {
    form.action = action
    form.id = view?.id ?? activeProjectId.value
    form.name = view?.name ?? ''
    form.template = 'drawing'
    form.sourceProjectId = ''
    form.modules = []
    importConflicts.value = []
    importAccepted.value = {}
    importPlan.value = undefined
    importBindings.value = []
    importReuseIds.value = []
    importReceipt.value = ''
    importError.value = ''
    nameError.value = ''
    dialogVisible.value = true
  }

  // 预览只更新弹窗状态，不卸载编辑器或丢弃当前资产草稿。
  async function openImportDialog() {
    if (!capabilities.projectImport) return
    if (controlsDisabled.value) return
    openDialog('projectImport')
    importBusy.value = true
    try {
      const state = await desktop!.scadaViews({
        projectId: activeProjectId.value,
        action: 'list-import-sources'
      })
      importSources.value = state.sources ?? []
      importModules.value = state.catalog ?? []
      form.sourceProjectId = importSources.value[0]?.id ?? ''
      form.modules = availableImportModules.value.map((item) => item.id)
    } catch (error) {
      importError.value = error instanceof Error ? error.message : String(error)
    } finally {
      importBusy.value = false
    }
    await previewImport()
  }

  async function changeImportSource() {
    importPlan.value = undefined
    importConflicts.value = []
    importAccepted.value = {}
    importReuseIds.value = []
    importBindings.value = []
    form.modules = availableImportModules.value.map((item) => item.id)
    await previewImport()
  }

  async function changeImportModules() {
    importReuseIds.value = []
    await previewImport()
  }

  async function previewImport() {
    if (importBusy.value) return
    importReceipt.value = ''
    if (!form.sourceProjectId || !form.modules.length) return
    const project = activeProjectId.value
    importBusy.value = true
    importError.value = ''
    try {
      const preview = await desktop!.scadaViews({ ...importInput(), action: 'preview-import' })
      if (project !== activeProjectId.value) return
      importPlan.value = preview
      importReuseIds.value = importReuseIds.value.filter((id) =>
        preview.items?.some((item) => item.id === id)
      )
      importConflicts.value = preview.conflicts ?? []
      importAccepted.value = preview.accepted ?? {}
      importBindings.value = (preview.bindings ?? []).map(
        ({ sourceDeviceId, sourceKey, deviceId, key }) => ({
          sourceDeviceId,
          sourceKey,
          deviceId,
          key
        })
      )
      importReceipt.value = JSON.stringify(importInput())
    } catch (error) {
      importError.value = error instanceof Error ? error.message : String(error)
    } finally {
      importBusy.value = false
    }
  }

  // 双方修订与所有依赖一次提交；失败保留选择及编辑草稿，重新预览后才可重试。
  async function runImport() {
    if (!canImport.value || controlsDisabled.value) return
    const requestedRevision = revision
    if (!(await confirmReload()) || requestedRevision !== revision || !canImport.value) return
    const projectState = currentProjectState()
    importBusy.value = true
    importError.value = ''
    try {
      const viewState = await desktop!.scadaViews({
        ...importInput(),
        action: 'import',
        expectedRevision: importPlan.value?.targetRevision,
        sourceRevision: importPlan.value?.sourceRevision
      })
      if (requestedRevision !== revision || !workspaceActive.value) return
      applySnapshot({
        projectState,
        viewState,
        selectedId: chooseView(viewState, selectedViewId.value)
      })
      dialogVisible.value = false
      await syncUrl(false)
    } catch (error) {
      importError.value = error instanceof Error ? error.message : String(error)
      importReceipt.value = ''
    } finally {
      importBusy.value = false
    }
  }

  function confirmDialog() {
    if (form.action === 'projectImport') {
      return runImport()
    }
    return saveDialog()
  }

  async function saveDialog() {
    const name = form.name.trim()
    if (!name) {
      nameError.value = t('scada.nameRequired')
      return
    }
    const { action, id, template } = form
    if (action === 'projectImport') {
      return runImport()
    }
    const handlers: Record<
      Exclude<DialogAction, 'projectImport'>,
      () => Promise<WorkspaceSnapshot>
    > = {
      viewCreate: async () => {
        const projectState = currentProjectState()
        const viewState = await desktop!.scadaViews({
          projectId: projectState.activeId,
          action: 'create',
          name,
          template
        })
        return {
          projectState,
          viewState,
          selectedId: chooseView(viewState, viewState.viewId),
          selectedTool: 'drawing'
        }
      },
      viewSaveTemplate: async () => {
        const projectState = currentProjectState()
        const viewState = await desktop!.scadaViews({
          projectId: projectState.activeId,
          action: 'save-template',
          id: selectedViewId.value,
          name
        })
        return { projectState, viewState, selectedId: chooseView(viewState, selectedViewId.value) }
      },
      viewRename: async () => {
        const projectState = currentProjectState()
        const viewState = await desktop!.scadaViews({
          projectId: projectState.activeId,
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
        projectId: projectState.activeId,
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
        projectId: projectState.activeId,
        action: 'create',
        name,
        template: 'drawing'
      })
      const viewId = String(created.viewId ?? '')
      if (!viewId) throw new Error(t('scada.viewUnavailable'))
      const read = await desktop!.scadaViews({
        projectId: projectState.activeId,
        action: 'read-drawing',
        id: viewId
      })
      const saved = await desktop!.scadaViews({
        projectId: projectState.activeId,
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
        projectId: projectState.activeId,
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
    const projectState = currentProjectState()
    const viewState = await desktop!.scadaViews({
      projectId: projectState.activeId,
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
    // 侧栏「打开运行画面」也是用户手势入口：在没有未保存改动时直接进入浏览器全屏。
    if (!editorDirty.value && !controlsDisabled.value) {
      void requestRuntimeFullscreen()
    }
    await changeTool('drawing')
    if (tool.value !== 'drawing') {
      return
    }
    await changeEditor(selectedViewId.value, 'run')
  }

  /** 退出独立运行态：回到设计态并移除 standalone，项目、画面与页签保持不变。 */
  async function exitRuntime() {
    if (!runtimePresentation.value) {
      return
    }
    await router.replace({ query: designQuery(route.query) })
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
    fullscreen.value = document.fullscreenElement === workspace.value
  }

  function updateViewport() {
    const narrow = window.matchMedia('(max-width: 767px)').matches
    if (narrow !== narrowViewport.value) {
      sidebarOpen.value = !narrow
    }
    narrowViewport.value = narrow
  }

  function closeSidebar(event: KeyboardEvent) {
    if (event.key === 'Escape' && narrowViewport.value) {
      sidebarOpen.value = false
    }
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
    if (!workspaceActive.value || !activeProjectId.value) {
      return
    }
    const query = compactQuery({
      ...route.query,
      project: activeProjectId.value,
      // view / dash 由工具决定，绝不能互串：混写会让「显式资产」纠正把工具改回去。
      view: undefined,
      dash: undefined,
      ...assetQuery(tool.value, selectedView.value),
      mode: mode.value,
      tool: tool.value,
      workshopTab: tool.value === 'workshop' ? workshopTab.value : undefined,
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
    if (value === tool.value) {
      // 同一工具内的页签切换不需要未保存确认，也不重建编辑器。
      if (tab) changeWorkshopTab(tab)
      return
    }
    if (!(await confirmReload())) {
      return
    }
    // 大屏不再是独立工具入口：从 URL 恢复时若没有选中大屏，落到第一个。
    if (value === 'dashboards' && selectedView.value?.editor !== 'dashboard') {
      const first = views.value.find((view) => view.editor === 'dashboard')
      // 项目还没有大屏时也要能进入大屏工具栏新建第一张。
      selectedViewId.value = first?.id ?? ''
    }
    // 从大屏切回画面工具时，不能让「当前选中大屏」落进组态画布分支。
    if (value === 'drawing' && selectedView.value?.editor !== 'drawing') {
      const first = views.value.find((view) => view.editor === 'drawing')
      selectedViewId.value = first?.id ?? ''
    }
    tool.value = value as WorkspaceTool
    if (tab) workshopTab.value = tab
    editorDirty.value = false
    generation.value++
    await syncUrl()
    if (narrowViewport.value) {
      sidebarOpen.value = false
    }
  }

  async function inspectDevice(id: string) {
    if (!(await confirmReload())) {
      return
    }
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
    const currentSelection = selectedView.value?.editor === 'dashboard' ? '' : selectedViewId.value
    const resourceChanged =
      to.query.project !== activeProjectId.value ||
      (to.query.view || '') !== currentSelection ||
      (to.query.dash || '') !==
        (selectedView.value?.editor === 'dashboard' ? selectedViewId.value : '') ||
      (resolveTool(to.query.tool as string | undefined).tool ?? initialTool) !== tool.value
    return resourceChanged ? (drawingSaving.value ? false : confirmReload()) : true
  })
  watch(
    () => route.query,
    async () => {
      if (!workspaceActive.value || !desktopState.connected || busy.value) {
        return
      }
      const requested = resolveTool(queryString('tool'))
      if (requested.tool && tools.includes(requested.tool as WorkspaceTool)) {
        tool.value = requested.tool as WorkspaceTool
      }
      if (requested.tab) workshopTab.value = requested.tab
      else if (isWorkshopTab(queryString('workshopTab'))) {
        workshopTab.value = queryString('workshopTab') as WorkshopTab
      }
      mode.value = queryString('mode') === 'run' ? 'run' : 'edit'
      deviceId.value = queryString('device')
      deviceTab.value = queryString('deviceTab') || initialDeviceTab
      if (
        (queryString('project') && queryString('project') !== activeProjectId.value) ||
        (queryString('view') && queryString('view') !== selectedViewId.value) ||
        (queryString('dash') && queryString('dash') !== selectedViewId.value)
      ) {
        await reloadWorkspace(false)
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
      projects.value = []
      views.value = []
      activeProjectId.value = ''
      selectedViewId.value = ''
      startViewId.value = ''
      operationError.value = ''
    },
    { immediate: true }
  )

  onMounted(() => {
    void ensureScadaConnection()
    updateViewport()
    window.addEventListener('resize', updateViewport)
    window.addEventListener('keydown', closeSidebar)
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
    window.removeEventListener('resize', updateViewport)
    window.removeEventListener('keydown', closeSidebar)
    document.removeEventListener('fullscreenchange', updateFullscreen)
  })

  function changeWorkshopTab(value: WorkshopTab) {
    if (workshopTab.value === value) return
    workshopTab.value = value
    void syncUrl(false)
  }

  return {
    capabilities,
    workshopTab,
    changeWorkshopTab,
    workspace,
    projects,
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
    activeProjectId,
    selectedViewId,
    startViewId,
    startupView,
    refreshViewList,
    activeProject,
    selectedView,
    mode,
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
    generation,
    narrowViewport,
    sidebarOpen,
    fullscreen,
    runtimePresentation,
    enterRuntime,
    exitRuntime,
    dialogVisible,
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
    importSources,
    availableImportModules,
    importPlan,
    importBindings,
    importReuseIds,
    importError,
    canImport,
    dialogBusy,
    changeImportSource,
    changeImportModules,
    importConflicts,
    importAccepted,
    openImportDialog,
    previewImport
  }
}
