<script setup lang="ts">
import {
  Expand,
  Fold,
  Folder,
  FullScreen,
  Loading,
  Collection,
  StarFilled,
  MoreFilled,
  Refresh,
  Download,
  Upload,
  WarningFilled
} from '@element-plus/icons-vue'
import { computed, ref } from 'vue'
import { ElMessage } from 'element-plus'
import request from '../host/request'
import { useI18n } from '../host/i18n'
import { desktopState } from './desktop'
import { useProjectWorkspace } from './useProjectWorkspace'
import type { WorkshopTab, WorkspaceTool } from './useProjectWorkspace'
import ProjectDrawing from '../project-assets/ProjectDrawing.vue'
import { SCADA_SYMBOL_PLUGINS } from './symbol-plugins'
import DeviceWorkspace from './DeviceWorkspace.vue'
import WorkspaceNavigation from './WorkspaceNavigation.vue'
import FlowEditor from '../flow/FlowEditor.vue'
import { flowApi } from './flow-api'
import { openDrawingScreen as navigateDrawingScreen } from './screen-navigation.mjs'
import RuntimeEntryPanel from './RuntimeEntryPanel.vue'
import RuntimeControls from './RuntimeControls.vue'
import ProjectResources from '../project-assets/ProjectResources.vue'
import WorkshopPanel from './WorkshopPanel.vue'
import ImportBindings from './ImportBindings.vue'
import { canvasDashboard } from '../host/dashboard'
import DashboardWorkbenchDefault from '../dashboard/DashboardWorkbench.vue'

const { t } = useI18n()
// 宿主可用 configureCanvasDashboard() 整体替换；默认用包内自带的驾驶舱工作台。
const DashboardWorkbench = computed(() => canvasDashboard() ?? DashboardWorkbenchDefault)
// 顶栏的工作台切换：与侧栏两个入口共用同一份 workshopTab，文案取自 i18n。
const workshopOptions = computed(() => [
  { label: t('scada.workshopSymbols'), value: 'symbols' },
  { label: t('scada.workshopApis'), value: 'apis' }
])

function switchWorkshopTab(value: string | number | boolean) {
  changeWorkshopTab(value === 'apis' ? 'apis' : 'symbols')
}

// 由页面设计器入口传入的分类即「设计器模式」：隐藏工程包导入之类的维护项。
const designerMode = computed(() => Boolean(props.initialCategory))
const toolLabels = {
  drawing: 'scada.toolDrawing',
  dashboards: 'scada.toolDashboards',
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
  /** 工作台页签：深链接 /scada/symbols、/scada/apis 各自落到对应页签。 */
  initialWorkshopTab?: WorkshopTab
  initialDeviceTab?: string
  /** 调色板初始分类：页面设计器进入时直接聚焦「页面」控件。 */
  initialCategory?: string
}>()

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
  activeProjectId,
  selectedViewId,
  startViewId,
  startupView,
  refreshViewList,
  activeProject,
  selectedView,
  mode,
  tool,
  workshopTab,
  changeWorkshopTab,
  deviceId,
  deviceTab,
  drawingSaving,
  editorDirty,
  changeTool,
  highlightNode,
  inspectDevice,
  updateDeviceContext,
  busy,
  operationError,
  generation,
  capabilities,
  narrowViewport,
  sidebarOpen,
  fullscreen,
  runtimePresentation,
  enterRuntime,
  exitRuntime,
  dialogVisible,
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
} = useProjectWorkspace(
  props.initialMode,
  props.initialTool,
  props.initialDeviceTab,
  props.initialWorkshopTab
)

// 设计器默认收起画面侧栏：画布是主角，画面列表可用标题栏按钮随时展开。
// 普通组态工作台保持侧栏打开，行为不变。
if (designerMode.value) sidebarOpen.value = false

const drawingRef = ref<InstanceType<typeof ProjectDrawing>>()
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
  } else if (command === 'project-import') {
    openImportDialog()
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
  if (tool.value === 'dashboards') {
    return true
  }
  return tool.value === 'drawing' && selectedView.value?.editor === 'drawing'
})

async function openDrawingScreen(screenKey: string) {
  await navigateDrawingScreen(views.value, screenKey, changeEditor, (key) => {
    ElMessage.error(t('scada.drawingScreenMissing', { key }))
  })
}

// 组态工程包：导出为可离线保存的文件，导入时按位号标识重建画面与大屏绑定。
const bundleInput = ref<HTMLInputElement>()
const bundleBusy = ref(false)
// 导入前先出差异计划：看清将新建/更新/跳过/冲突什么，再决定是否提交。
const bundlePlanVisible = ref(false)
const bundlePlan = ref<{
  revision: string
  items: { code: string; name: string; kind: string; action: string; reason?: string | null }[]
  creates: number
  updates: number
  skipped: number
  conflicts: { code: string; name: string; reason: string }[]
  canImport: boolean
}>()
const bundleOverwrite = ref(false)
let pendingBundle: Record<string, unknown> | null = null

async function previewBundle() {
  if (!pendingBundle || !activeProjectId.value) return
  bundleBusy.value = true
  try {
    bundlePlan.value = await request.post({
      url: '/iot/scada-asset/bundle/preview',
      params: { projectId: activeProjectId.value, overwrite: bundleOverwrite.value },
      data: pendingBundle
    })
    bundlePlanVisible.value = true
  } catch (cause) {
    operationError.value = String((cause as Error).message ?? cause)
  } finally {
    bundleBusy.value = false
  }
}

async function applyBundle() {
  if (!pendingBundle || !activeProjectId.value) return
  bundleBusy.value = true
  try {
    const result = await request.post<{ created: number; skipped: number }>({
      url: '/iot/scada-asset/bundle',
      params: { projectId: activeProjectId.value, overwrite: bundleOverwrite.value },
      data: pendingBundle
    })
    ElMessage.success(t('scada.bundleImported', { created: result.created, skipped: result.skipped }))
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
  if (!activeProjectId.value || bundleBusy.value) return
  bundleBusy.value = true
  try {
    const bundle = await request.get<Record<string, unknown>>({
      url: '/iot/scada-asset/bundle',
      params: { projectId: activeProjectId.value }
    })
    const blob = new Blob([JSON.stringify(bundle, null, 2)], { type: 'application/json' })
    const url = URL.createObjectURL(blob)
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${activeProject.value?.name ?? 'scada'}-bundle.json`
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
  if (!file || !activeProjectId.value || bundleBusy.value) return
  if (!/\.json$/i.test(file.name)) {
    ElMessage.error(t('scada.bundleFileInvalid'))
    return
  }
  try {
    pendingBundle = JSON.parse(await file.text())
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
  <section
    ref="workspace"
    class="project-workspace"
    :class="{
      'project-workspace--runtime': runPresentation,
      'project-workspace--designer': designerMode
    }"
    :aria-label="t('scada.engineering')"
  >
    <RuntimeControls
      v-if="runPresentation && (tool === 'drawing' || tool === 'dashboards')"
      :fullscreen="fullscreen"
      @fullscreen="toggleFullscreen"
      @exit="exitRuntime"
    />
    <header class="workspace-toolbar">
      <div class="project-tools">
        <ElButton
          :icon="sidebarOpen ? Fold : Expand"
          :title="t('scada.toggleViews')"
          :aria-label="t('scada.toggleViews')"
          :aria-expanded="sidebarOpen"
          class="tool-button"
          @click="sidebarOpen = !sidebarOpen"
        />
        <ElIcon class="project-icon"><Folder /></ElIcon>
        <strong class="current-project">{{ activeProject?.name ?? t('scada.project') }}</strong>
        <!-- 工程包导入属于低频维护动作，和导出成对收在「更多操作」里，不占常驻工具栏。 -->
        <input
          v-if="!designerMode && capabilities.bundles"
          ref="bundleInput"
          type="file"
          accept="application/json,.json"
          class="bundle-input"
          hidden
          @change="importBundle"
        />
        <!-- 图元工坊 / 接口库的切换放进顶部工具条的空白处：内容区不再单占一行页签，
             侧栏两个入口与这里共用同一个 workshopTab（只写 URL，不存第二份状态）。 -->
        <ElSegmented
          v-if="tool === 'workshop' && !designerMode"
          class="workshop-switch workshop-toolbar-switch"
          :model-value="workshopTab"
          :options="workshopOptions"
          size="small"
          :disabled="controlsDisabled"
          :aria-label="t('scada.workshopSwitch')"
          @update:model-value="switchWorkshopTab"
        />
      </div>
      <div class="editor-tools">
        <slot name="toolbar-extra" />
        <span v-if="editorDirty" class="unsaved-indicator">{{ t('scada.unsavedDrawing') }}</span>
        <ElButton
          v-if="tool === 'drawing'"
          size="small"
          :type="editorDirty ? 'primary' : 'default'"
          :disabled="!editorDirty || drawingSaving"
          :loading="drawingSaving"
          @click="saveDrawing"
        >{{ t('scada.save') }}</ElButton>
        <ElButton
          :icon="FullScreen"
          :title="t(fullscreen ? 'scada.exitFullscreen' : 'scada.fullscreen')"
          :aria-label="t(fullscreen ? 'scada.exitFullscreen' : 'scada.fullscreen')"
          class="tool-button"
          @click="toggleFullscreen"
        />
        <!-- 大屏的编辑/运行切换在它自己的工具栏菜单里，宿主不再放一套并排入口。 -->
        <ElRadioGroup
          v-if="tool !== 'dashboards'"
          :model-value="mode"
          :aria-label="t('scada.editorMode')"
          :disabled="controlsDisabled || selectedView?.editor !== 'drawing'"
          size="small"
          @change="changeMode"
        >
          <ElRadioButton value="edit">{{ t('scada.editMode') }}</ElRadioButton>
          <ElRadioButton value="run">{{ t('scada.runMode') }}</ElRadioButton>
        </ElRadioGroup>
        <ElDropdown
          :append-to="workspace"
          trigger="click"
          @command="handleToolbarCommand"
        >
          <ElButton
            :icon="MoreFilled"
            :aria-label="t('scada.moreActions')"
            class="tool-button"
          />
          <template #dropdown>
            <ElDropdownMenu>
              <ElDropdownItem
                v-if="capabilities.bundles"
                command="export-bundle"
                :icon="Download"
                :disabled="!activeProject || bundleBusy"
              >{{ t('scada.bundleExport') }}</ElDropdownItem>
              <ElDropdownItem
                v-if="capabilities.bundles"
                command="bundle-import"
                :icon="Upload"
                :title="t('scada.bundleFileFormat')"
                :disabled="!activeProject || bundleBusy"
              >{{ t('scada.bundleImport') }}</ElDropdownItem>
              <ElDropdownItem
                v-if="capabilities.projectImport"
                command="project-import"
                :icon="Upload"
                :disabled="!activeProject"
              >{{ t('scada.projectImport') }}</ElDropdownItem>
              <ElDropdownItem
                command="open-drawing"
                :icon="Folder"
                :disabled="tool !== 'drawing'"
              >{{ t('scada.drawingOpen') }}</ElDropdownItem>
              <ElDropdownItem
                command="download-drawing"
                :icon="Download"
                :disabled="tool !== 'drawing'"
              >{{ t('scada.drawingDownload') }}</ElDropdownItem>
              <ElDropdownItem
                command="export-svg"
                :icon="Download"
                :disabled="tool !== 'drawing'"
              >{{ t('scada.drawingExportSvg') }}</ElDropdownItem>
              <ElDropdownItem command="reload" :icon="Refresh" :disabled="busy">{{
                t('scada.reload')
              }}</ElDropdownItem>
            </ElDropdownMenu>
          </template>
        </ElDropdown>
      </div>
    </header>

    <div
      class="workspace-body"
      :class="{ 'sidebar-closed': !sidebarOpen || runPresentation }"
    >
      <button
        v-if="sidebarOpen && narrowViewport"
        class="sidebar-backdrop"
        :aria-label="t('scada.closeViews')"
        @click="sidebarOpen = false"
      />
      <WorkspaceNavigation
        v-if="sidebarOpen"
        :views="views"
        :selected-view-id="selectedViewId"
        :start-view-id="startViewId"
        :tool="tool"
        :workshop-tab="workshopTab"
        :tools="capabilities.tools"
        :disabled="controlsDisabled"
        :can-manage="Boolean(activeProject)"
        :can-recycle="capabilities.archivedViews"
        @select-view="changeEditor"
        @select-tool="changeTool"
        @create="openDialog('viewCreate')"
        @recycle="openArchivedViews"
        @view-command="viewCommand"
      />

      <div class="editor-surface">
        <!-- 工作台两个页签的标题由顶栏切换与页签正文各自呈现，标题行不再重复一遍。 -->
        <header v-if="tool !== 'workshop'" class="editor-heading">
          <div class="editor-path">
            <strong class="view-title">{{
              tool === 'drawing'
                ? (selectedView?.name ?? t('scada.views'))
                : tool === 'dashboards'
                  ? (selectedView?.editor === 'dashboard'
                    ? selectedView.name
                    : t(toolLabels[tool]))
                  : t(toolLabels[tool])
            }}</strong>
          </div>
          <span
            v-if="selectedView && (tool === 'drawing' || tool === 'dashboards')"
            class="view-dimensions"
            :title="selectedView.assetId ? t('scada.assetId') + ': ' + selectedView.assetId : ''"
            >{{ selectedView.width }} × {{ selectedView.height }}</span
          >
        </header>
        <div class="editor-content" :aria-busy="busy">
          <div v-if="desktopState.error || operationError" class="workspace-state" role="alert">
            <ElIcon class="state-icon error-icon"><WarningFilled /></ElIcon>
            <p>{{ desktopState.error || operationError }}</p>
            <ElButton :icon="Refresh" :disabled="busy" @click="reloadWorkspace(false)">{{
              t('scada.retry')
            }}</ElButton>
          </div>
          <div
            v-else-if="busy || (!desktopState.connected && mode === 'run')"
            class="workspace-state"
            role="status"
          >
            <ElIcon class="state-icon is-loading"><Loading /></ElIcon>
            <p>{{ t(busy ? 'scada.loadingWorkspace' : 'scada.connecting') }}</p>
          </div>
          <div
            v-else-if="!desktopState.connected && mode === 'edit'"
            class="workspace-connection-hint"
            role="status"
          >
            <ElIcon><WarningFilled /></ElIcon>
            <span>{{ t('scada.connecting') }}</span>
            <ElButton link type="primary" :disabled="busy" @click="reloadWorkspace(false)">{{
              t('scada.retry')
            }}</ElButton>
          </div>
          <ElEmpty v-else-if="!activeProject" :description="t('scada.noProjects')" />
          <ProjectResources
            v-else-if="tool === 'variables' || tool === 'functions'"
            :key="activeProjectId + ':' + tool + ':' + generation"
            :project-id="activeProjectId"
            :kind="tool === 'variables' ? 'VARIABLE' : 'FUNCTION'"
            @dirty="editorDirty = $event"
            @saving="drawingSaving = $event"
          />
          <DeviceWorkspace
            v-else-if="tool === 'devices'"
            :key="activeProjectId + ':devices'"
            :project-id="activeProjectId"
            :initial-device-id="deviceId"
            :initial-tab="deviceTab"
            @context="updateDeviceContext"
          />
          <div v-else-if="tool === 'flows'" class="workspace-tool-content workspace-tool-content--flows">
            <ElAlert :title="t('scada.flowScope')" type="info" :closable="false" />
            <FlowEditor
              v-if="activeProjectId"
              :key="activeProjectId + ':flows'"
              :project-id="activeProjectId"
              :flow-api="flowApi"
              @dirty="editorDirty = $event"
              @saving="drawingSaving = $event"
            />
          </div>
          <div
            v-else-if="tool === 'drawing' && selectedView?.editor === 'unsupported'"
            class="workspace-state"
            role="status"
          >
            <ElIcon class="state-icon"><Collection /></ElIcon>
            <h2>{{ t('scada.legacyView') }}</h2>
            <p>{{ t('scada.legacyViewHint') }}</p>
            <p>{{ t('scada.createViewHint') }}</p>
          </div>
          <component
            :is="DashboardWorkbench"
            v-else-if="tool === 'dashboards'"
            :key="activeProjectId + ':dashboards:' + selectedViewId"
            :embedded="true"
            :dashboard-code="selectedView?.editor === 'dashboard' ? selectedViewId : ''"
            @dirty="editorDirty = $event"
            @refresh="refreshViewList"
          />
          <WorkshopPanel
            v-else-if="tool === 'workshop'"
            :key="activeProjectId + ':workshop:' + generation"
            :project-id="activeProjectId"
            :tab="workshopTab"
            :disabled="controlsDisabled"
            :symbol-library="capabilities.symbolLibrary"
            :api-library="capabilities.symbolLibrary"
            @dirty="editorDirty = $event"
            @saving="drawingSaving = $event"
          />
          <RuntimeEntryPanel
            v-else-if="tool === 'run-link'"
            :project-id="activeProjectId"
            :view-id="selectedViewId"
            :project-name="activeProject?.name ?? ''"
            :view-name="selectedView?.name ?? ''"
            @open="enterRuntime"
          />
          <ElEmpty v-else-if="!selectedView" :description="t('scada.createViewHint')" />
          <ProjectDrawing
            v-else-if="selectedView.editor === 'drawing' && editorVisible"
            ref="drawingRef"
            :key="activeProjectId + ':' + selectedViewId + ':' + generation"
            :project-id="activeProjectId"
            :view-id="selectedViewId"
            :plugins="SCADA_SYMBOL_PLUGINS"
            :symbol-library="capabilities.symbolLibrary"
            :asset-history="capabilities.assetHistory"
            :device-binding="capabilities.deviceBindings"
            :initial-category="props.initialCategory ?? ''"
            :highlight-node="highlightNode"
            :mode="mode"
            :connected="desktopState.connected"
            :startup-view-name="startupView?.name ?? ''"
            @dirty="editorDirty = $event"
            @saving="drawingSaving = $event"
            @restored="reloadWorkspace(false)"
            @mode="changeMode"
            @device="inspectDevice"
            @screen="openDrawingScreen"
            @startup="openStartupSettings"
          />
        </div>
        <footer v-if="tool !== 'drawing'" class="editor-status">
          <span>{{ t(desktopState.connected ? 'scada.ready' : 'scada.connecting') }}</span>
          <span v-if="startupView"
            ><ElIcon class="startup-icon"><StarFilled /></ElIcon>{{ t('scada.startupView') }}:
            {{ startupView.name }}</span
          >
        </footer>
      </div>
    </div>


    <ElDialog
      v-model="startupDialogVisible"
      :append-to="workspace ?? 'body'"
      :title="t('scada.startupView')"
      width="min(420px, 94vw)"
    >
      <p class="startup-dialog-hint">{{ t('scada.startupViewHint') }}</p>
      <ElSelect
        v-model="startupTargetId"
        :placeholder="t('scada.startupViewEmpty')"
        style="width: 100%"
      >
        <ElOption
          v-for="view in drawingViews"
          :key="view.id"
          :value="view.id"
          :label="view.name"
        />
      </ElSelect>
      <template #footer>
        <ElButton @click="startupDialogVisible = false">{{ t('scada.cancel') }}</ElButton>
        <ElButton type="primary" :disabled="!startupTargetId" @click="applyStartupView">{{
          t('scada.setStartupView')
        }}</ElButton>
      </template>
    </ElDialog>

    <ElDialog
      v-model="bundlePlanVisible"
      :append-to="workspace ?? 'body'"
      :title="t('scada.bundlePlanTitle')"
      width="640px"
      @closed="resetBundlePlan"
    >
      <p class="bundle-plan-hint">{{ t('scada.bundlePlanHint') }}</p>
      <p v-if="bundleFileName" class="bundle-plan-file">{{
        t('scada.bundleFileSelected', { name: bundleFileName })
      }}</p>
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
            <ElTag
              :type="
                row.action === 'CONFLICT'
                  ? 'danger'
                  : row.action === 'CREATE'
                    ? 'success'
                    : row.action === 'UPDATE'
                      ? 'warning'
                      : 'info'
              "
              size="small"
              >{{ bundleActionLabel(row.action) }}</ElTag
            >
          </template>
        </ElTableColumn>
        <ElTableColumn :label="t('scada.bundleReason')" prop="reason" min-width="220" />
      </ElTable>
      <ElAlert
        v-if="bundlePlan && !bundlePlan.canImport"
        :title="t('scada.bundlePlanBlocked')"
        type="error"
        :closable="false"
        show-icon
      />
      <template #footer>
        <ElButton :disabled="bundleBusy" @click="bundlePlanVisible = false">{{
          t('scada.bundleCancel')
        }}</ElButton>
        <ElButton
          type="primary"
          :loading="bundleBusy"
          :disabled="!bundlePlan?.canImport"
          @click="applyBundle"
          >{{ t('scada.bundleConfirm') }}</ElButton
        >
      </template>
    </ElDialog>

    <ElDialog
      v-model="archivedViewsVisible"
      :append-to="workspace ?? 'body'"
      :title="t('scada.viewRecycleTitle')"
      width="min(680px, 94vw)"
      :close-on-click-modal="!busy"
      :close-on-press-escape="!busy"
      :show-close="!busy"
    >
      <ElAlert
        v-if="archivedViewsError"
        :title="archivedViewsError"
        type="error"
        :closable="false"
      />
      <ElTable
        v-loading="archivedViewsLoading || busy"
        :data="archivedViews"
        size="small"
        max-height="420"
      >
        <ElTableColumn prop="name" :label="t('scada.viewName')" min-width="180" />
        <ElTableColumn prop="code" :label="t('scada.assetCode')" min-width="160" />
        <ElTableColumn prop="revision" :label="t('scada.assetRevision')" width="90" />
        <ElTableColumn :label="t('scada.changeRestore')" width="100">
          <template #default="{ row }">
            <ElButton
              link
              type="primary"
              :disabled="controlsDisabled || archivedViewsLoading"
              @click="restoreArchivedView(row)"
              >{{ t('scada.changeRestore') }}</ElButton
            >
          </template>
        </ElTableColumn>
      </ElTable>
      <ElEmpty
        v-if="!archivedViews.length && !archivedViewsLoading && !archivedViewsError"
        :description="t('scada.viewRecycleEmpty')"
        :image-size="56"
      />
      <ElPagination
        v-if="archivedViewsTotal > 20"
        :current-page="archivedViewsPage"
        :page-size="20"
        :total="archivedViewsTotal"
        layout="prev, pager, next"
        @current-change="loadArchivedViews"
      />
    </ElDialog>

    <ElDialog
      v-model="dialogVisible"
      :append-to="workspace ?? 'body'"
      append-to-body
      :title="dialogTitle"
      :width="form.action === 'projectImport' ? 'min(880px, 94vw)' : 'min(440px, 94vw)'"
      :close-on-click-modal="false"
      :close-on-press-escape="!dialogBusy"
      :show-close="!dialogBusy"
    >
      <ElAlert
        v-if="importError && form.action === 'projectImport'"
        :title="importError"
        type="error"
        :closable="false"
      />
      <ElEmpty
        v-if="form.action === 'projectImport' && !importSources.length"
        :image-size="68"
        :description="t('scada.importNoSources')"
      />
      <ElForm v-else label-position="top" @submit.prevent="confirmDialog">
        <template v-if="form.action === 'projectImport'">
          <ElFormItem :label="t('scada.importSource')">
            <ElSelect
              v-model="form.sourceProjectId"
              :aria-label="t('scada.importSource')"
              :disabled="dialogBusy"
              class="import-select"
              @change="changeImportSource"
            >
              <ElOption
                v-for="source in importSources"
                :key="source.id"
                :label="source.name"
                :value="source.id"
              />
            </ElSelect>
          </ElFormItem>
          <ElFormItem :label="t('scada.importModules')">
            <ElCheckboxGroup
              v-model="form.modules"
              :disabled="dialogBusy"
              @change="changeImportModules"
            >
              <ElCheckbox v-for="item in availableImportModules" :key="item.id" :value="item.id">{{
                item.label
              }}</ElCheckbox>
            </ElCheckboxGroup>
          </ElFormItem>
          <ElFormItem>
            <ElButton :loading="dialogBusy" @click="previewImport">{{
              t('scada.importPreview')
            }}</ElButton>
          </ElFormItem>
          <ElAlert
            :title="t('scada.importAssetsHint')"
            type="info"
            :closable="false"
          />
          <ElTable
            v-if="importPlan?.items?.length"
            :data="importPlan.items"
            size="small"
            max-height="240"
            :aria-label="t('scada.importAssetList')"
          >
            <ElTableColumn prop="name" :label="t('scada.assetName')" min-width="120" />
            <ElTableColumn prop="code" :label="t('scada.importCode')" min-width="120" />
            <ElTableColumn :label="t('scada.importDependency')" width="100">
              <template #default="{ row }">{{
                t(row.dependency ? 'scada.importDependency' : 'scada.importSelected')
              }}</template>
            </ElTableColumn>
            <ElTableColumn :label="t('scada.importReuse')" min-width="150">
              <template #default="{ row }">
                <ElCheckboxGroup
                  v-if="row.reusable"
                  v-model="importReuseIds"
                  :disabled="dialogBusy"
                  @change="previewImport"
                >
                  <ElCheckbox
                    :value="row.id"
                    :aria-label="t('scada.importReuseAsset', { name: row.name })"
                    >{{ t('scada.importReuse') }}</ElCheckbox
                  >
                </ElCheckboxGroup>
                <span v-else>{{ t('scada.importCreate') }}</span>
              </template>
            </ElTableColumn>
          </ElTable>
          <ImportBindings
            v-if="importPlan?.bindings?.length"
            v-model="importBindings"
            :project-id="activeProjectId"
            :bindings="importPlan.bindings"
            :disabled="dialogBusy"
          />
          <div class="import-preview">
            <section class="import-block" :aria-label="t('scada.importAccepted')">
              <strong>{{ t('scada.importAccepted') }}</strong>
              <ul>
                <li v-for="item in availableImportModules" :key="item.id">
                  {{ item.label }}
                  <span class="mono">{{ importAccepted[item.id] ?? 0 }}</span>
                </li>
              </ul>
            </section>
            <section class="import-block" :aria-label="t('scada.importConflicts')">
              <strong>{{ t('scada.importConflicts') }}</strong>
              <p v-if="!importConflicts.length" class="import-empty">
                {{ t('scada.importNoConflicts') }}
              </p>
              <ul v-else>
                <li v-for="(item, index) in importConflicts" :key="index" class="import-conflict">
                  <span>{{
                    availableImportModules.find((module) => module.id === item.module)?.label ??
                    t('scada.importProjectAssets')
                  }}</span>
                  <span class="mono">{{ item.name || item.key }}</span>
                  <span>{{ item.reason }}</span>
                </li>
              </ul>
            </section>
          </div>
        </template>
        <template v-else>
          <ElFormItem :label="t('scada.viewName')" :error="nameError">
            <ElInput
              v-model="form.name"
              :aria-label="t('scada.viewName')"
              :disabled="dialogBusy"
              maxlength="128"
              autofocus
              @input="nameError = ''"
            />
          </ElFormItem>
          <ElFormItem v-if="form.action === 'viewCreate'" :label="t('scada.viewTemplate')">
            <span>{{ t('scada.templateDrawing') }}</span>
          </ElFormItem>
        </template>
      </ElForm>
      <template #footer>
        <ElButton :disabled="dialogBusy" @click="dialogVisible = false">{{
          t('scada.cancel')
        }}</ElButton>
        <ElButton
          v-if="form.action !== 'projectImport' || importSources.length"
          type="primary"
          :loading="dialogBusy"
          :disabled="form.action === 'projectImport' && !canImport"
          @click="confirmDialog"
        >
          {{ t(form.action === 'projectImport' ? 'scada.importConfirm' : 'scada.save') }}
        </ElButton>
      </template>
    </ElDialog>
  </section>
</template>

<style scoped src="./ProjectWorkspace.css" />
