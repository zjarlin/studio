<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import type { CanvasEventType } from '../../../../common/canvas-kernel/src/events/event-map.d.mts'
import type {
  CanvasPlugin,
  NodeDataRequest
} from '../../../../common/canvas-kernel/src/plugin/types.d.mts'
import type { ScadaAction } from '../types/scada'
import request from '../host/request'
import { useI18n } from '../host/i18n'
import IndustrialLibrary from '../graphics/IndustrialLibrary.vue'
import {
  INDUSTRIAL_SYMBOLS,
  validateSymbolDefinition
} from '../graphics/catalog.mjs'
import {
  drawingReadings,
  mergeEngineering,
  type DrawingObservation,
  type DrawingReading
} from '../graphics/runtime.mjs'
import { useDrawingRuntimeEvents } from '../graphics/useDrawingRuntimeEvents'
import { createRuntimeState } from '../graphics/runtime-state.mjs'
import type { DrawingScene } from '../graphics/scene.mjs'
import {
  normalizeShapeInputValue,
  type ShapeInput
} from '../graphics/input.mjs'
import DrawingPointBinding from './DrawingPointBinding.vue'
import { createPageDataStore, seedPageWidgets, toCanvasPageData } from './pageDataProvider'
import { collectLayoutChildren, layoutChildRequest } from './layoutWidgets'
import AssetReferences from '../graphics/asset-history/AssetReferences.vue'
import AssetChanges from '../graphics/asset-history/AssetChanges.vue'
import ProjectSymbolLibrary from '../graphics/symbol-library/ProjectSymbolLibrary.vue'
import { scadaClient, type ScadaResource, type VariableReading } from '../workspace/desktop'
import { SECURITY_SCOPES } from '../capabilities/security-scope/security-scope.mjs'

// 图元动作仍由项目宿主执行，JVM 校验流程所属项目和操作权限。
async function executePluginActions(actions: ScadaAction[]) {
  if (props.mode !== 'run') return
  const context = {
    projectId: props.projectId,
    viewId: props.viewId,
    sequence: loadSequence,
    poll: pollSequence
  }
  try {
    for (const action of actions) {
      if (
        props.mode !== 'run' ||
        disposed ||
        loading.value ||
        props.projectId !== context.projectId ||
        props.viewId !== context.viewId ||
        loadSequence !== context.sequence ||
        pollSequence !== context.poll
      )
        return
      if (action.type === 'SET_STATE' && action.stateKey) {
        // 画面级状态：控制其他图元的显示条件与弹窗开关，不写回图纸文档。
        if (action.operator === 'toggle') runtimeState.toggle(action.stateKey)
        else runtimeState.set(action.stateKey, (action.value ?? null) as never)
      } else if (action.type === 'SHOW_MESSAGE') {
        ElMessage.info(action.message ?? '')
      } else if (action.type === 'SHOW_DIALOG') {
        await ElMessageBox.alert(
          action.message ?? '',
          action.title || t('scada.drawingDialogTitle'),
          { confirmButtonText: t('scada.drawingDialogConfirm') }
        )
      } else if (action.type === 'DELAY') {
        await new Promise<void>((resolve) => setTimeout(resolve, action.delayMillis ?? 0))
      } else if (action.type === 'RUN_SCRIPT' && action.scriptCode) {
        await request.post({
          url: '/iot/scada-asset/actions',
          params: { projectId: props.projectId },
          data: { type: action.type, scriptCode: action.scriptCode, value: action.value ?? null }
        })
      } else if (action.type === 'RUN_FLOW' && action.flowKey) {
        await request.post({
          url: '/iot/scada-asset/actions',
          params: { projectId: props.projectId },
          data: { type: action.type, flowKey: action.flowKey, value: action.value ?? null }
        })
      } else if (action.type === 'OPEN_SCREEN' && action.screenKey) {
        emit('screen', action.screenKey)
        return
      } else if (action.type === 'HTTP_REQUEST') {
        await request.post({
          url: '/iot/scada-asset/actions',
          params: { projectId: props.projectId },
          data: {
            type: action.type,
            ...(action.apiKey ? { apiKey: action.apiKey } : { target: action.target }),
            value: action.value ?? null
          }
        })
      } else if (['WRITE_DEVICE', 'SET_VARIABLE'].includes(action.type)) {
        await request.post({
          url: '/iot/scada-asset/actions',
          params: { projectId: props.projectId },
          data: {
            type: action.type,
            target: action.target,
            value: action.value ?? null
          }
        })
      } else {
        throw new Error(t('scada.drawingUnsupportedAction', { type: action.type }))
      }
    }
  } catch (cause) {
    ElMessage.error(cause instanceof Error ? cause.message : String(cause))
  }
}

const props = defineProps<{
  projectId: string
  viewId: string
  mode: 'edit' | 'run'
  plugins?: CanvasPlugin[]
  /** 报警定位后的图元高亮：只影响展示，不写入文档。 */
  highlightNode?: string
  /** 调色板初始分类：页面设计器直接聚焦「页面」控件。 */
  initialCategory?: string
  /** 宿主连接状态：透传到画布状态栏。 */
  connected?: boolean
  /** 启动画面名称：状态栏可点击进入启动画面设置。 */
  startupViewName?: string
  /** 宿主是否提供项目图元库（在线编写图元模板）；没有时隐藏入口。 */
  symbolLibrary?: boolean
  /** 宿主是否提供画面资产变更历史；没有时隐藏引用/版本入口。 */
  assetHistory?: boolean
  /** 是否支持按「设备 + 点位」绑定。 */
  deviceBinding?: boolean
}>()
// 页面控件数据提供者：把画布控件上抛的取数/动作请求转成真实接口调用。
const pageDataStore = createPageDataStore()
const layoutChildren = shallowRef<ReturnType<typeof collectLayoutChildren>>([])
// 画布按节点 ID 取 pageData：布局节点的数据里额外带一份 children（子控件 ID → 状态），
// 布局组件只读消费这份快照，取数仍由本组件统一完成。
const canvasPageData = computed(() => {
  const flat = toCanvasPageData(pageDataStore)
  void layoutChildren.value.length
  for (const layoutNode of layoutTemplateNodes.value) {
    const children: Record<string, Record<string, unknown>> = {}
    for (const child of collectLayoutChildren([layoutNode])) {
      const area = child.id.slice(child.id.indexOf('::') + 2)
      if (flat[child.id]) children[area] = flat[child.id]
    }
    // 布局节点本身没有行数据；它的 tree/query/table/form 来自 children[区域]。
    const layoutState = children as Record<string, Record<string, unknown>>
    flat[layoutNode.id] = {
      ...(flat[layoutNode.id] ?? {}),
      children,
      rows: layoutState.table?.rows ?? [],
      total: layoutState.table?.total ?? 0,
      pageNo: layoutState.table?.pageNo ?? 1,
      pageSize: layoutState.table?.pageSize ?? 10,
      tree: layoutState.tree?.tree ?? [],
      query: layoutState.query?.query ?? {},
      form: layoutState.form?.form ?? {},
      status: layoutState.table?.status ?? layoutState.tree?.status ?? 'idle'
    }
  }
  return flat
})
// 布局节点用字符串比较：布局图元编码在 Studio 的 page-widgets 里导出，宿主不再硬编码副本。
const LAYOUT_SYMBOLS = ['page-split-layout', 'page-crud-layout']
const layoutTemplateNodes = computed(() =>
  (document.value?.nodes ?? []).filter((node) => LAYOUT_SYMBOLS.includes(node.symbol))
)
const emit = defineEmits<{
  dirty: [value: boolean]
  saving: [value: boolean]
  mode: [value: 'edit' | 'run']
  device: [id: string]
  restored: []
  screen: [key: string]
  request: [request: unknown]
  startup: []
}>()
const { t } = useI18n()

function dispatchEvent(type: CanvasEventType, nodeId: string, value?: unknown) {
  if (props.mode !== 'run') return
  editor.value?.dispatch({ type, nodeId, value })
}

function saveCurrent() {
  try {
    const current = editor.value?.document()
    if (current) void save(current)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
function openDrawingFile() {
  editor.value?.openDrawing()
}
function downloadDrawing() {
  editor.value?.downloadDrawing()
}
function exportDrawingSvg() {
  editor.value?.exportDrawingSvg()
}
defineExpose({
  dispatch: dispatchEvent,
  save: saveCurrent,
  openDrawingFile,
  downloadDrawing,
  exportDrawingSvg
})
const editor = ref<InstanceType<typeof IndustrialLibrary>>()
const changes = ref<InstanceType<typeof AssetChanges>>()
const document = ref<DrawingScene>()
// 画面变化时重算一次子控件表；不能放在渲染 effect 里按帧重算，否则会与子控件渲染互相触发。
watch(
  () => (document.value ? JSON.stringify(document.value.nodes) : ''),
  () => {
    layoutChildren.value = collectLayoutChildren(document.value?.nodes ?? [])
  },
  { immediate: true }
)
const draft = ref<DrawingScene>()
const revision = ref('')
const loading = ref(false)
const saving = ref(false)
const symbolSaving = ref(false)
const drawingDirty = ref(false)
const symbolDirty = ref(false)
const error = ref('')
// 画面级运行态：事件 SET_STATE 写入，图元显示条件读取。切画面/重载时清空，
// 否则上一张画面的弹窗状态会带到新画面。
const runtimeState = createRuntimeState()
const drawingState = ref<Record<string, boolean | number | string | null>>({})
const stopState = runtimeState.subscribe((values) => {
  drawingState.value = values
})
onBeforeUnmount(stopState)
const runtimeErrors = ref<string[]>([])
const inputVisible = ref(false)
const inputSubmitting = ref(false)
const referencesVisible = ref(false)
const inputRequest = ref<{
  shapeId: string
  input: ShapeInput
  value?: unknown
  projectId: string
  viewId: string
  sequence: number
}>()
const inputValue = ref<string | number | boolean>('')

function requestShapeInput(request: { shapeId: string; input: ShapeInput; value?: unknown }) {
  if (props.mode !== 'run') return
  inputRequest.value = {
    ...request,
    projectId: props.projectId,
    viewId: props.viewId,
    sequence: loadSequence
  }
  inputValue.value =
    request.input.valueType === 'number'
      ? typeof request.value === 'number'
        ? request.value
        : (request.input.minimum ?? 0)
      : request.input.valueType === 'boolean'
        ? request.value === true
        : String(request.value ?? '')
  inputVisible.value = true
}

// 画面加载后登记页面控件并取数：设计态与运行态都支持所见即所得预览。
watch(
  () => document.value,
  async (scene) => {
    if (!scene) return
    // 设计态同样取数：页面控件所见即所得，搭出来就能看到真实数据。
    // 变更类动作仍只在运行态执行（handlePageRequest 拦截 action）。
    // 布局内部子控件跟随画面一起登记，首次出现时取一次数。
    // 子控件状态在登记时就置为空快照：渲染期间不能再同步写状态，否则会触发递归更新。
    seedPageWidgets(pageDataStore, scene.nodes ?? [], collectLayoutChildren(scene.nodes ?? []))
    const children = collectLayoutChildren(scene.nodes ?? [])
    // 先让画布完成首帧（布局与子控件空态可见），再异步取数：取数回来的状态更新是另一轮渲染。
    await nextTick()
    void Promise.all(children.map((child) => pageDataStore.ensure(child.id)))

  },
  { immediate: true }
)

async function handlePageRequest(request: NodeDataRequest) {
  if (!request?.nodeId) return
  // 布局内部子控件的请求改写成子控件 ID，走同一套页面控件处理。
  const layoutRequest = layoutChildRequest(request)
  if (layoutRequest) {
    if (request.kind === 'action') {
      if (props.mode !== 'run') return
      await pageDataStore.runAction(layoutRequest)
      return
    }
    await pageDataStore.handle(layoutRequest)
    return
  }
  // 取数类请求（查询/重置/刷新/翻页）设计态也执行，用于所见即所得预览；
  // 变更类动作只在运行态执行，避免设计态误改业务数据。
  if (request.kind === 'action') {
    if (props.mode !== 'run') return
    await pageDataStore.runAction(request)
    return
  }
  await pageDataStore.handle(request)
}

// 资产动作（新增/编辑/删除/提交）由 pageDataProvider 直接调用业务接口；
// 其余自定义动作在这里上抛给上层，便于页面挂接自己的业务流程。
pageDataStore.onAction((request) => {
  if (props.mode !== 'run') {
    return
  }
  emit('request', String(request.params?.action ?? 'page-widget-action'))
})

async function submitShapeInput() {
  const current = inputRequest.value
  if (
    !current ||
    inputSubmitting.value ||
    props.mode !== 'run' ||
    props.projectId !== current.projectId ||
    props.viewId !== current.viewId ||
    loadSequence !== current.sequence
  )
    return
  try {
    const value = normalizeShapeInputValue(inputValue.value, current.input)
    if (current.input.confirm) {
      await ElMessageBox.confirm(
        t('scada.shapeInputConfirmText', {
          value: String(value),
          priority: current.input.priority
        }),
        t('scada.shapeInputConfirmTitle'),
        { type: 'warning' }
      )
    }
    if (
      props.mode !== 'run' ||
      props.projectId !== current.projectId ||
      props.viewId !== current.viewId ||
      loadSequence !== current.sequence
    )
      return
    inputSubmitting.value = true
    const result = await request.post<{ priority: number }>({
      url: '/iot/scada-asset/actions',
      params: { projectId: props.projectId },
      data: {
        type: 'WRITE_INPUT',
        screenCode: props.viewId,
        shapeId: current.shapeId,
        value,
        security: {
          scope: SECURITY_SCOPES.POINT,
          action: 'write',
          target: `${props.viewId}:${current.shapeId}`
        }
      }
    })
    inputVisible.value = false
    ElMessage.success(
      t('scada.shapeInputWritten', { priority: result.priority ?? current.input.priority })
    )
    // 写入后立刻按当前轮次补一次读数；轮次号必须显式传，否则会因未定义直接返回。
    await poll(pollSequence)
  } catch (cause) {
    if (cause !== 'cancel' && cause !== 'close') {
      ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    }
  } finally {
    inputSubmitting.value = false
  }
}
const resources = ref<ScadaResource[]>([])
// 事件检查器只拿接口摘要；完整配方留在资产库，运行态由后端按修订读取。
const apiAssets = computed(() =>
  resources.value
    .filter((asset) => asset.kind === 'API')
    .map((asset) => ({ code: asset.code, name: asset.name }))
)
const catalog = computed(() => [
  ...INDUSTRIAL_SYMBOLS,
  ...resources.value
    .filter((asset) => asset.kind === 'SYMBOL')
    .map((asset) =>
      validateSymbolDefinition({ code: asset.code, name: asset.name, ...asset.content })
    )
])
watch([drawingDirty, symbolDirty], ([drawing, symbol]) => emit('dirty', drawing || symbol), {
  immediate: true
})
watch([saving, symbolSaving], ([drawing, symbol]) => emit('saving', drawing || symbol), {
  immediate: true
})
const screenAsset = computed(() =>
  resources.value.find((asset) => asset.kind === 'SCREEN' && asset.code === props.viewId)
)
const variableValues = ref<VariableReading[]>([])
const observations = ref<Record<string, DrawingObservation[]>>({})
const now = ref(Date.now())
const freshnessTimer = setInterval(() => {
  now.value = Date.now()
}, 1000)
// 运行期读数只带值/质量/报警；量程在资产内容里，先补上再交给运行态解析，
// 这样位号量程才能驱动图元填充刻度。
const mergedValues = computed(() => mergeEngineering(variableValues.value, resources.value))
const readings = computed<Record<string, DrawingReading>>(() => {
  const scene = draft.value ?? document.value
  if (!scene) {
    return {}
  }
  return drawingReadings(scene, observations.value, now.value, mergedValues.value)
})
useDrawingRuntimeEvents({
  active: () => props.mode === 'run' && !loading.value && !!document.value,
  context: () => JSON.stringify([props.projectId, props.viewId]),
  scene: () => draft.value ?? document.value,
  readings: () => (document.value ? readings.value : {}),
  dispatch: dispatchEvent
})
// 画面里处于报警的图元：位号报警或画面报警值命中，供运行态提示。
const alarmed = computed(() =>
  Object.entries(readings.value)
    .filter(([, reading]) => reading.alarm)
    .map(([id, reading]) => ({ id, state: reading.alarm as string }))
)
const deviceIds = computed(() =>
  [
    ...new Set(
      [...(draft.value?.nodes ?? []), ...(draft.value?.shapes ?? [])].flatMap((node) =>
        node.binding?.deviceId ? [node.binding.deviceId] : []
      )
    )
  ].sort()
)
let loadSequence = 0
let pollSequence = 0
watch([() => props.projectId, () => props.viewId, () => props.mode], () => {
  inputVisible.value = false
  inputRequest.value = undefined
})
let disposed = false
let timer: ReturnType<typeof setTimeout> | undefined

async function load(confirm = true) {
  if (confirm && editor.value?.dirty) {
    try {
      await ElMessageBox.confirm(t('scada.discardDrawing'), t('scada.confirmChange'), {
        type: 'warning'
      })
    } catch {
      return
    }
  }
  const current = ++loadSequence
  loading.value = true
  error.value = ''
  try {
    const state = await scadaClient.scadaViews({
      projectId: props.projectId,
      id: props.viewId,
      action: 'read-drawing'
    })
    const assets = await scadaClient.scadaViews({ projectId: props.projectId, action: 'assets' })
    if (!state.document || !state.revision) {
      throw new Error(t('scada.drawingUnavailable'))
    }
    if (current === loadSequence && !disposed) {
      document.value = state.document
      draft.value = state.document
      revision.value = state.revision
      resources.value = assets.assets ?? []
      emit('dirty', false)
    }
  } catch (cause) {
    if (current === loadSequence) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
  } finally {
    if (current === loadSequence) {
      loading.value = false
    }
  }
}

async function save(scene: DrawingScene) {
  if (saving.value || !revision.value) {
    return
  }
  saving.value = true
  error.value = ''
  try {
    const state = await scadaClient.scadaViews({
      projectId: props.projectId,
      id: props.viewId,
      action: 'save-drawing',
      document: scene,
      expectedRevision: revision.value
    })
    if (!state.revision) {
      throw new Error(t('scada.drawingUnavailable'))
    }
    revision.value = state.revision
    editor.value?.markSaved(scene)
    if (state.assets) resources.value = state.assets
    await changes.value?.reload()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    saving.value = false
  }
}

async function restoreVersion(changeId: string) {
  const projectId = props.projectId
  const viewId = props.viewId
  const current = screenAsset.value
  if (
    !current ||
    loading.value ||
    saving.value ||
    drawingDirty.value ||
    symbolDirty.value ||
    symbolSaving.value
  )
    return
  try {
    await ElMessageBox.confirm(t('scada.changeRestoreConfirm'), t('scada.confirmChange'), {
      type: 'warning'
    })
  } catch {
    return
  }
  if (
    projectId !== props.projectId ||
    viewId !== props.viewId ||
    current.id !== screenAsset.value?.id ||
    drawingDirty.value ||
    symbolDirty.value ||
    symbolSaving.value ||
    saving.value
  )
    return
  saving.value = true
  error.value = ''
  try {
    const version = await request.get<{
      assetId: string
      code: string
      kind: string
      name: string
      content: Record<string, unknown>
    }>({
      url: `/iot/scada-asset/changes/${encodeURIComponent(changeId)}`,
      params: { projectId, assetId: current.id }
    })
    if (
      version.assetId !== current.id ||
      version.kind !== 'SCREEN' ||
      version.code !== current.code ||
      version.content.id !== current.code
    ) {
      throw new Error(t('scada.assetUnavailable'))
    }
    if (
      projectId !== props.projectId ||
      viewId !== props.viewId ||
      current.id !== screenAsset.value?.id ||
      drawingDirty.value ||
      symbolDirty.value ||
      symbolSaving.value
    )
      return
    const state = await scadaClient.scadaViews({
      action: 'restore-screen',
      projectId,
      id: current.code,
      expectedRevision: current.revision,
      content: version.content
    })
    if (projectId !== props.projectId || viewId !== props.viewId) return
    if (!state.assets?.some((asset) => asset.id === current.id && asset.kind === 'SCREEN')) {
      throw new Error(t('scada.assetUnavailable'))
    }
    resources.value = state.assets
    await load(false)
    await changes.value?.reload()
    ElMessage.success(t('scada.changeRestoreDone'))
    saving.value = false
    await nextTick()
    emit('restored')
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    saving.value = false
  }
}

async function poll(current: number) {
  if (disposed || current !== pollSequence || props.mode !== 'run') {
    return
  }
  const ids = deviceIds.value
  const [results, runtime] = await Promise.all([
    Promise.allSettled(
      ids.map((id) =>
        request.get<DrawingObservation[]>({
          url: '/iot/device/assembly/latest',
          params: { id },
          timeout: 10000
        })
      )
    ),
    scadaClient
      .scadaViews({ projectId: props.projectId, action: 'runtime' })
      .then((value) => ({ values: value.values ?? [], errors: value.errors ?? [] }))
      .catch((cause) => ({
        values: [] as VariableReading[],
        errors: [String(cause.message ?? cause)]
      }))
  ])
  if (disposed || current !== pollSequence) {
    return
  }
  observations.value = Object.fromEntries(
    results.map((result, index) => [ids[index], result.status === 'fulfilled' ? result.value : []])
  )
  variableValues.value = runtime.values
  runtimeErrors.value = runtime.errors.concat(
    results.flatMap((result, index) =>
      result.status === 'rejected'
        ? [`#${ids[index]}: ${String(result.reason?.message ?? result.reason)}`]
        : []
    )
  )
  now.value = Date.now()
  timer = setTimeout(() => {
    void poll(current)
  }, 2000)
}
watch(
  () => [props.projectId, props.viewId],
  () => {
    void load(false)
  },
  { immediate: true }
)
watch(
  [() => props.mode, deviceIds],
  () => {
    clearTimeout(timer)
    observations.value = {}
    variableValues.value = []
    runtimeErrors.value = []
    const current = ++pollSequence
    if (props.mode === 'run') {
      void poll(current)
    }
  },
  { immediate: true }
)
onBeforeUnmount(() => {
  disposed = true
  loadSequence++
  pollSequence++
  clearTimeout(timer)
  clearInterval(freshnessTimer)
})
</script>

<template>
  <section class="project-drawing" :aria-busy="loading || saving">
    <ElAlert v-if="error" type="error" :closable="false" :title="error">
      <ElButton :disabled="saving || loading" @click="load()">{{ t('scada.reload') }}</ElButton>
      <span v-if="document">{{ t('scada.drawingFailureHint') }}</span>
    </ElAlert>
    <ElAlert
      v-if="runtimeErrors.length"
      type="warning"
      :closable="false"
      :title="runtimeErrors.join(' · ')"
    />
    <ElAlert
      v-if="mode === 'run' && alarmed.length"
      type="error"
      :closable="false"
      class="drawing-alarms"
      :title="
        alarmed
          .map((item) => item.id + ' ' + t('scada.drawingAlarmBadge', { state: item.state }))
          .join(' · ')
      "
    />
    <IndustrialLibrary
      v-if="document && !loading"
      ref="editor"
      :document="document"
      :catalog="catalog"
      :plugins="props.plugins"
      managed
      :mode="mode"
      :saving="saving"
      :readings="readings"
      :runtime-state="drawingState"
      :api-assets="apiAssets"
      :highlight-node="props.highlightNode"
      :initial-category="props.initialCategory ?? ''"
      :connected="connected"
      :startup-view-name="startupViewName"
      :page-data="canvasPageData"
      @action="executePluginActions"
      @input="requestShapeInput"
      @save="save"
      @change="draft = $event"
      @dirty="drawingDirty = $event"
      @mode="emit('mode', $event)"
      @request="handlePageRequest"
      @startup="emit('startup')"
    >
      <template #project-library>
        <ProjectSymbolLibrary
          v-if="mode === 'edit' && props.symbolLibrary !== false"
          :project-id="projectId"
          :assets="resources"
          :disabled="loading || saving || symbolSaving"
          @assets="resources = $event"
          @dirty="symbolDirty = $event"
          @saving="symbolSaving = $event"
        >
          <template v-if="screenAsset && props.assetHistory !== false" #summary-actions>
            <ElButton
              link
              size="small"
              :disabled="loading || saving"
              :title="t('scada.assetReferences')"
              @click.stop.prevent="referencesVisible = true"
            >
              引用
            </ElButton>
          </template>
        </ProjectSymbolLibrary>
      </template>
      <template #binding="{ node, update, editing }">
        <DrawingPointBinding
          :key="node.id"
          :node="node"
          :update="update"
          :editing="editing"
          :variables="resources.filter((asset) => asset.kind === 'VARIABLE')"
          :device-binding="props.deviceBinding"
          @device="emit('device', $event)"
        />
      </template>
    </IndustrialLibrary>
    <ElEmpty v-else :description="t(loading ? 'scada.loading' : 'scada.drawingUnavailable')" />
    <ElDialog
      v-model="inputVisible"
      :title="t('scada.shapeInputTitle')"
      width="520px"
      destroy-on-close
    >
      <template v-if="inputRequest">
        <ElSlider
          v-if="inputRequest.input.mode === 'slider'"
          v-model="inputValue"
          :min="inputRequest.input.minimum"
          :max="inputRequest.input.maximum"
          :step="inputRequest.input.step"
          :vertical="inputRequest.input.direction === 'vertical'"
          :height="
            inputRequest.input.direction === 'vertical'
              ? inputRequest.input.travel + 'px'
              : undefined
          "
          :style="
            inputRequest.input.direction === 'horizontal'
              ? { width: inputRequest.input.travel + 'px' }
              : undefined
          "
          show-input
        />
        <ElInputNumber
          v-else-if="inputRequest.input.valueType === 'number'"
          v-model="inputValue"
          :min="inputRequest.input.minimum"
          :max="inputRequest.input.maximum"
          :step="inputRequest.input.step"
        />
        <ElSwitch v-else-if="inputRequest.input.valueType === 'boolean'" v-model="inputValue" />
        <ElInput v-else v-model="inputValue" type="textarea" :maxlength="10000" show-word-limit />
        <p class="shape-input-security">
          {{
            t('scada.shapeInputSafeRange', {
              minimum: inputRequest.input.safeMinimum ?? '-',
              maximum: inputRequest.input.safeMaximum ?? '-',
              priority: inputRequest.input.priority
            })
          }}
        </p>
      </template>
      <template #footer>
        <ElButton @click="inputVisible = false">{{ t('common.cancel') }}</ElButton>
        <ElButton type="primary" :loading="inputSubmitting" @click="submitShapeInput">{{
          t('scada.shapeInputWrite')
        }}</ElButton>
      </template>
    </ElDialog>
    <ElDialog
      v-if="props.assetHistory !== false"
      v-model="referencesVisible"
      :title="t('scada.assetReferences')"
      width="min(720px, 94vw)"
    >
      <template v-if="screenAsset">
        <AssetReferences
          :assets="resources"
          :asset-id="screenAsset.id"
          :disabled="loading || saving"
        />
        <AssetChanges
          ref="changes"
          :project-id="projectId"
          :asset-id="screenAsset.id"
          :current-revision="screenAsset.revision"
          :disabled="loading || saving || drawingDirty || symbolDirty || symbolSaving"
          @restore="restoreVersion"
        />
      </template>
    </ElDialog>
  </section>
</template>

<style scoped>
.shape-input-security {
  margin: 16px 0 0;
  color: var(--el-text-color-secondary);
  font-size: 13px;
}

.project-drawing {
  display: flex;
  flex-direction: column;
  height: 100%;
  min-height: 520px;
}
.drawing-alarms {
  margin-bottom: 8px;
}
.project-drawing > .industrial-library {
  flex: 1;
  min-height: 0;
}
.el-alert {
  flex-shrink: 0;
}
.el-alert span {
  margin-left: 10px;
}
</style>
