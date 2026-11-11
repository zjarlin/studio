<script setup lang="ts">
// 大屏工作台的装配：工具栏 + 编辑/运行两种视图 + 取数。
//
// 这一层以前指望宿主提供（`ui/src/views/Home/Dashboard.vue`）；宿主没传 `dashboard`
// 组件时，画面工作台只能显示「宿主未提供驾驶舱页面」。可复用的实现本来就全在这个包里，
// 装配也放进包内：任何宿主接好 HTTP / 身份 / 项目上下文就直接得到可用的大屏，
// 仍可用 `configureCanvasDashboard()` 整体替换成宿主自己的驾驶舱页面。
import { computed, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { canvasProjectContext } from '../host/project-context'
import { useDashboardWorkspace } from './useDashboardWorkspace'
import { useDashboardRuntime } from './useDashboardRuntime'
import DashboardEditor from './DashboardEditor.vue'
import DashboardStage from './DashboardStage.vue'
import DashboardToolbar from './DashboardToolbar.vue'
import { applyDashboardCommands, dashboardTemplates } from './dashboard.mjs'
import type { DashboardDocument, DashboardWidget } from './dashboard.mjs'
import { dashboardMessages } from './messages'
import DrawingPointBinding from '../project-assets/DrawingPointBinding.vue'
import { designQuery, runtimeLinkQuery } from '../workspace/runtime-presentation.mjs'
import type { DrawingNode, DrawingScene } from '../graphics/scene.mjs'

const props = withDefaults(
  defineProps<{
    /** 嵌在画面工作台里：大屏由左侧导航树选择，工具栏不再放第二个选择框。 */
    embedded?: boolean
    /** 当前大屏资产 code（画面工作台树里选中项）。 */
    dashboardCode?: string
  }>(),
  { embedded: false, dashboardCode: '' }
)
const emit = defineEmits<{ dirty: [dirty: boolean]; refresh: [code?: string] }>()

const { t } = useI18n({ useScope: 'local', messages: dashboardMessages })
const route = useRoute()
const router = useRouter()

// 组合式函数返回 reactive 包装：必须整体使用，解构会丢掉响应性。
const workspace = useDashboardWorkspace()
const projectId = computed(() => canvasProjectContext().id)
// 编辑/运行态的唯一真相源是 URL：工具栏只改 query，宿主外壳据此隐藏工具栏。
const mode = computed<'edit' | 'run'>(() => (route.query.mode === 'run' ? 'run' : 'edit'))
const templates = computed(() => dashboardTemplates().map((item) => ({ id: item.id, name: item.name })))

/**
 * 「viewId → 图纸」字典，供画面引用组件渲染。
 *
 * 以资产 `code` 为主键 —— 后端的引用校验（`dashboardScreens` ⊆ SCREEN 资产的 code）就认这个；
 * `content.id` 与 code 不同的历史数据再补一条别名键，避免旧大屏按内容 id 引用时看不到画面。
 */
const scenes = computed<Record<string, DrawingScene>>(() => {
  const result: Record<string, DrawingScene> = {}
  for (const asset of workspace.assets) {
    if (asset.kind !== 'SCREEN') continue
    const content = asset.content as { id?: string; scadaDrawing?: DrawingScene } | undefined
    const scene = content?.scadaDrawing
    if (!scene) continue
    result[asset.code] = scene
    if (typeof content?.id === 'string' && content.id) result[content.id] = scene
  }
  return result
})

/** 当前项目里可被大屏引用的画面 code（后端按这个集合校验 SCREEN_REF）。 */
const screenCodes = computed(() => new Set(workspace.assets.filter((item) => item.kind === 'SCREEN').map((item) => item.code)))

const runtime = useDashboardRuntime({
  dashboard: () => workspace.current,
  scenes: () => scenes.value,
  projectId: () => projectId.value,
  enabled: () => mode.value === 'run' && Boolean(workspace.current),
  assets: () => workspace.assets
})

async function sync() {
  if (!projectId.value) return
  await workspace.load(projectId.value)
  const code = props.dashboardCode || workspace.dashboards[0]?.code || ''
  if (code) workspace.open(code)
}

watch(projectId, () => void sync(), { immediate: true })
watch(
  () => props.dashboardCode,
  (code) => {
    if (code) workspace.open(code)
  }
)
watch(
  () => workspace.dirty,
  (value) => emit('dirty', value),
  { immediate: true }
)
watch(
  mode,
  (value) => (value === 'run' ? runtime.start() : runtime.stop()),
  { immediate: true }
)
watch(
  () => workspace.current,
  () => {
    if (mode.value === 'run') runtime.start()
    else runtime.stop()
  }
)

/** 绑定面板复用画面的点位选择：把大屏组件投影成最小的图元形状。 */
function bindingNode(widget: DashboardWidget): DrawingNode {
  return {
    id: widget.id,
    symbol: widget.symbol ?? '',
    x: widget.rect[0],
    y: widget.rect[1],
    scale: 1,
    rotation: 0,
    label: widget.label ?? '',
    state: 'idle',
    binding: widget.binding
  } as DrawingNode
}

function updateDocument(next: DashboardDocument) {
  workspace.change(next)
}

async function persist() {
  if (!projectId.value) return false
  const ok = await workspace.save(projectId.value)
  if (ok) {
    ElMessage.success(t('saved'))
    emit('refresh', workspace.currentCode)
  } else if (workspace.conflict) {
    ElMessage.warning(t('conflict'))
  }
  return ok
}

function askName(title: string, initial: string) {
  return ElMessageBox.prompt(t('templateName'), title, {
    inputValue: initial,
    confirmButtonText: t('confirm'),
    cancelButtonText: t('cancel')
  })
    .then((result) => String(result.value ?? '').trim())
    .catch(() => '')
}

/**
 * 模板里的画面引用只是占位（`viewId: 'screen'`）。项目里没有这个 code 时，
 * 后端会以「大屏引用了不存在或不属于当前项目的画面」拒绝保存 ——
 * 新建后先把占位引用改指到真实画面：只有一张画面就直接用它，否则摘掉，留给用户自己加。
 */
function relinkScreens(document: DashboardDocument): DashboardDocument {
  const invalid = document.widgets.filter(
    (widget) => widget.type === 'SCREEN_REF' && !screenCodes.value.has(widget.viewId ?? '')
  )
  if (!invalid.length) return document
  const only = screenCodes.value.size === 1 ? [...screenCodes.value][0] : ''
  return applyDashboardCommands(
    document,
    invalid.map((widget) =>
      only
        ? { op: 'update' as const, id: widget.id, patch: { viewId: only } }
        : { op: 'remove' as const, id: widget.id }
    )
  )
}

/** 新建后立刻落库：只在本地存在的草稿在切换大屏时会丢。 */
async function create(templateId: string) {
  const name = await askName(t('newFromTemplate'), templateName(templateId))
  if (!name || !projectId.value) return
  const draft = workspace.createFromTemplate(projectId.value, templateId, name)
  const next = relinkScreens(draft)
  if (next !== draft) workspace.change(next)
  await persist()
}

async function renameCurrent() {
  const name = await askName(t('rename'), workspace.currentName)
  if (!name) return
  workspace.rename(name)
  await persist()
}

async function removeCurrent() {
  if (!workspace.currentId || !projectId.value) return
  const confirmed = await ElMessageBox.confirm(t('removeConfirm'), t('remove'), {
    type: 'warning',
    confirmButtonText: t('remove'),
    cancelButtonText: t('cancel')
  })
    .then(() => true)
    .catch(() => false)
  if (!confirmed) return
  if (await workspace.remove(projectId.value, workspace.currentId)) {
    ElMessage.success(t('saved'))
    emit('refresh', workspace.dashboards[0]?.code ?? '')
  }
}

function templateName(templateId: string) {
  return templates.value.find((item) => item.id === templateId)?.name ?? t('title')
}

function toggleMode() {
  const query =
    mode.value === 'run'
      ? designQuery(route.query)
      : runtimeLinkQuery(route.query, {
          tool: 'dashboards',
          ...(workspace.currentCode ? { dash: workspace.currentCode } : {})
        })
  void router.replace({ query })
}

async function publish() {
  const link = new URL(
    router.resolve({
      path: route.path,
      query: runtimeLinkQuery(route.query, { tool: 'dashboards', dash: workspace.currentCode })
    }).href,
    location.href
  ).href
  try {
    await navigator.clipboard.writeText(link)
    ElMessage.success(t('published'))
  } catch {
    ElMessage.warning(t('publishFailed'))
  }
}

async function fullscreen() {
  const host = document.querySelector('.project-workspace')
  try {
    if (document.fullscreenElement) await document.exitFullscreen()
    else await (host as HTMLElement | null)?.requestFullscreen()
  } catch {
    // 浏览器拒绝全屏时保持窗口态，不打断运行。
  }
}

defineExpose({ reload: sync })
</script>

<template>
  <section class="dashboard-workbench" :class="{ 'is-run': mode === 'run' }">
    <header v-if="mode === 'edit'" class="workbench-bar">
      <DashboardToolbar
        :dashboards="workspace.dashboards"
        :templates="templates"
        :current-code="workspace.currentCode"
        :current-id="workspace.currentId"
        :mode="mode"
        :saving="workspace.saving"
        :legacy="null"
        :show-select="!embedded"
        @select="workspace.open"
        @create="create"
        @rename="renameCurrent"
        @save="persist"
        @remove="removeCurrent"
        @toggle-mode="toggleMode"
        @fullscreen="fullscreen"
        @publish="publish"
      />
      <span v-if="workspace.dirty" class="workbench-dirty">{{ t('unsaved') }}</span>
      <span class="workbench-spacer"></span>
      <ElButton
        size="small"
        type="primary"
        :disabled="!workspace.dirty || workspace.saving"
        :loading="workspace.saving"
        @click="persist"
        >{{ t('save') }}</ElButton
      >
    </header>

    <p v-if="workspace.error || workspace.conflict" class="workbench-error" role="alert">
      {{ workspace.conflict ? t('conflict') : workspace.error }}
    </p>

    <div v-if="mode === 'run'" class="workbench-run">
      <DashboardStage
        v-if="workspace.current"
        :dashboard="workspace.current"
        mode="run"
        :now="runtime.now.value"
        :readings="runtime.readings.value"
        :charts="runtime.charts.value"
        :screens="scenes"
        :screen-readings="runtime.screenReadings.value"
      />
      <p v-else class="workbench-hint">{{ workspace.loading ? t('loading') : t('emptyDashboards') }}</p>
    </div>

    <DashboardEditor
      v-else-if="workspace.current"
      :dashboard="workspace.current"
      :screens="workspace.screens"
      :variables="workspace.variables"
      :saving="workspace.saving"
      :dirty="workspace.dirty"
      :error="workspace.error"
      @change="updateDocument"
      @save="persist"
    >
      <template #binding="{ widget, update }">
        <DrawingPointBinding
          :key="widget.id"
          :node="bindingNode(widget)"
          :update="update"
          :editing="true"
          :variables="workspace.variables"
          :project-id="projectId"
        />
      </template>
    </DashboardEditor>

    <div v-else class="workbench-empty">
      <p class="workbench-hint">{{ workspace.loading ? t('loading') : t('emptyDashboards') }}</p>
      <p v-if="!workspace.loading" class="workbench-hint">{{ t('emptyDashboardsHint') }}</p>
      <div v-if="!workspace.loading && templates.length" class="workbench-create">
        <ElButton v-for="item in templates" :key="item.id" type="primary" @click="create(item.id)">
          {{ t('newFromTemplate') }} · {{ item.name }}
        </ElButton>
      </div>
      <p v-if="!projectId" class="workbench-hint">{{ t('noPermission') }}</p>
    </div>
  </section>
</template>

<style scoped>
.dashboard-workbench {
  display: flex;
  flex: 1;
  flex-direction: column;
  gap: 8px;
  min-width: 0;
  min-height: 0;
  padding: 8px 10px;
}
/* 运行态由宿主隐藏工作台外壳，大屏自己吃满视口。 */
.dashboard-workbench.is-run {
  padding: 0;
}
.workbench-bar {
  display: flex;
  align-items: center;
  gap: 8px;
}
.workbench-spacer {
  flex: 1;
}
.workbench-dirty {
  color: var(--el-color-warning);
  font-size: 12px;
  white-space: nowrap;
}
.workbench-run {
  display: flex;
  flex: 1;
  align-items: center;
  justify-content: center;
  min-width: 0;
  min-height: 0;
  overflow: hidden;
}
/* 运行态按视口等比收纳，不出现工作台级滚动条。 */
.workbench-run :deep(.dashboard-stage) {
  width: auto;
  height: 100%;
  max-width: 100%;
  max-height: 100%;
  border: 0;
  border-radius: 0;
}
.workbench-empty {
  display: flex;
  flex: 1;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}
.workbench-hint {
  margin: 0;
  font-size: 12px;
}
.workbench-create {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  justify-content: center;
}
.workbench-error {
  margin: 0;
  color: var(--el-color-danger);
  font-size: 12px;
}
</style>
