<script setup lang="ts">
import {
  computed,
  nextTick,
  onBeforeUnmount,
  onUnmounted,
  ref,
  toRaw,
  watch,
  type Component
} from 'vue'
import {
  acquirePlugins,
  subscribeRegistry,
  registeredSymbolCodes,
  resolveSymbol,
  resolveProperties,
  resolveEvents,
  resolveSlots
} from '../../../../common/canvas-kernel/src/plugin/registry.mjs'
import { INDUSTRIAL_SYMBOLS_PLUGIN } from '../../../../common/canvas-kernel/src/plugin/industrial-symbols.mjs'
import { normalizeSymbolConfig } from '../../../../common/canvas-kernel/src/plugin/config.mjs'
import { templateProperties } from '../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import { matchesVisibleWhen } from './runtime-state.mjs'
import { CANVAS_EVENT_TYPES } from '../../../../common/canvas-kernel/src/events/event-map.mjs'
import type {
  CanvasPlugin,
  EventPayload,
  NodeDataRequest,
  PropertyContribution
} from '../../../../common/canvas-kernel/src/plugin/types.d.mts'
import type { ScadaAction } from '../types/scada'
import { useI18n } from 'vue-i18n'
import {
  INDUSTRIAL_SYMBOLS,
  SYMBOL_STATES,
  findSymbol,
  type SymbolDefinition,
  type SymbolState
} from './catalog.mjs'
import { graphicsMessages } from './messages'
import EventBindingsEditor from './EventBindingsEditor.vue'
import VisibilityConditionEditor from './VisibilityConditionEditor.vue'
import { resolveDocumentActions } from './events.mjs'
import { defaultSymbolLabel } from './symbol-label.mjs'
import { useDrawingWorkspace } from './useDrawingWorkspace'
import { useDrawingInteractionEvents } from './useDrawingInteractionEvents'
import DrawingCanvas from './DrawingCanvas.vue'
import SymbolPreview from './SymbolPreview.vue'
import SymbolToolbar from './SymbolToolbar.vue'
import PanelRail from './PanelRail.vue'
import CanvasNavigation from './CanvasNavigation.vue'
import DrawingStatusBar from './DrawingStatusBar.vue'
import RuntimeReadings from './RuntimeReadings.vue'
import DrawingToolbar from './DrawingToolbar.vue'
import PropertyListEditor from './PropertyListEditor.vue'
import ShapeProperties from './ShapeProperties.vue'
import MotionBar from './MotionBar.vue'
import {
  DrawingError,
  SHAPE_KINDS,
  type ShapeKind,
  validateScene,
  type DrawingNode,
  type DrawingScene
} from './scene.mjs'
import { boundRuntimePoints } from './runtime.mjs'
import type { DrawingReading } from './runtime.mjs'
import type { ShapeInput } from './input.mjs'
import type { PaletteEntry, PaletteGroup } from './palette.d.mts'

const props = withDefaults(
  defineProps<{
    plugins?: CanvasPlugin[]
    catalog?: SymbolDefinition[]
    document?: DrawingScene
    managed?: boolean
    mode?: 'edit' | 'run'
    saving?: boolean
    readings?: Record<string, DrawingReading>
    /** 高亮图元（如报警定位）：只影响展示，不写入文档、不改变编辑状态。 */
    highlightNode?: string
    /** 宿主注入的页面数据，按节点 ID 提供；页面控件只读消费。 */
    pageData?: Record<string, Record<string, unknown>>
    /** 调色板初始分类：进入时直接落到指定分类，省去手工筛选。 */
    initialCategory?: string
    /**
     * 工作区布局。auto（默认）沿用 initialCategory 推断，保持既有调用方行为；
     * cad 强制 IDE/CAD 布局（画布吃满、属性浮层），standard 保持三栏。
     */
    layout?: 'auto' | 'standard' | 'cad'
    /** 宿主已给面板确定高度时置为 true：不再用 100vh 计算，避免在后台布局里溢出。 */
    fill?: boolean
    /** 画面运行态状态表：事件 SET_STATE 写入，图元的显示条件读它。 */
    runtimeState?: Record<string, boolean | number | string | null>
    /** 宿主连接状态：只用于状态栏，不参与画布渲染。 */
    connected?: boolean
    /** 启动画面名称：状态栏可点击进入启动画面设置。 */
    startupViewName?: string
    /** 项目接口资产：事件 HTTP 动作可从 Postman 式配方里选择。 */
    apiAssets?: { code: string; name: string }[]
  }>(),
  {
    catalog: () => INDUSTRIAL_SYMBOLS,
    highlightNode: '',
    pageData: () => ({}),
    initialCategory: '',
    layout: 'auto',
    fill: false,
    runtimeState: () => ({}),
    connected: true,
    startupViewName: '',
    apiAssets: () => []
  }
)
const emit = defineEmits<{
  action: [actions: ScadaAction[]]
  input: [request: { shapeId: string; input: ShapeInput; value?: unknown }]
  event: [payload: EventPayload]
  save: [document: DrawingScene]
  dirty: [dirty: boolean]
  change: [document: DrawingScene]
  mode: [mode: 'edit' | 'run']
  /** 页面控件取数请求：只上抛参数，由宿主鉴权与调用接口。 */
  request: [request: NodeDataRequest]
  /** 状态栏「启动画面」入口：由宿主打开启动画面设置。 */
  startup: []
}>()
const { t, te } = useI18n({ useScope: 'local', messages: graphicsMessages })
const registryVersion = ref(0)
const unsubscribe = subscribeRegistry(() => registryVersion.value++)
let releasePlugins: (() => void) | undefined
const knownSymbols = new Map<string, SymbolDefinition>()
watch(
  () => props.plugins,
  (plugins) => {
    releasePlugins?.()
    releasePlugins = acquirePlugins([INDUSTRIAL_SYMBOLS_PLUGIN, ...(plugins ?? []).map(toRaw)])
  },
  { immediate: true }
)
onBeforeUnmount(unsubscribe)
// 子画布先卸载并释放渲染资源，最后才释放插件自身的共享资源。
onUnmounted(() => releasePlugins?.())
// 只跟踪画面引用的图元 code 集合：拖动画布仅改几何，不该重建整份调色板。
// 用稳定的 JSON 字符串做依赖键，避免每次场景变化都产生新 Set 使 catalog 失效。
const referencedSymbolKey = computed(() =>
  JSON.stringify([...new Set(scene.value.nodes.map((node) => node.symbol))].sort())
)
const catalog = computed(() => {
  void registryVersion.value
  // 显式声明键类型：数组推导出的 Map 会把 code 退化成 unknown，
  // 导致 knownSymbols（Map<string, SymbolDefinition>）拒绝写入。
  const entries = new Map<string, SymbolDefinition>(
    props.catalog.map((symbol): [string, SymbolDefinition] => [symbol.code, symbol])
  )
  for (const [code, symbol] of entries) {
    knownSymbols.set(code, symbol)
  }
  for (const code of registeredSymbolCodes()) {
    const symbol = resolveSymbol(code)
    // 注册表可能在通知期间被释放，跳过已失效的 code，避免写入缺端口/尺寸的坏定义。
    if (!symbol) continue
    // 插件定义上的 component 是真实 Vue 组件，目录里的 component 是宿主组件键；
    // 两者语义不同，这里剥掉实现，挂载时仍由 DrawingCanvas 走 resolveSymbol。
    const { component: _implementation, ...rest } = symbol
    const definition: SymbolDefinition = { ...rest, code, signals: [] }
    knownSymbols.set(code, definition)
    if (!entries.has(code)) entries.set(code, definition)
  }
  for (const code of JSON.parse(referencedSymbolKey.value) as string[]) {
    const fallback = knownSymbols.get(code)
    if (fallback && !entries.has(code)) {
      entries.set(code, fallback)
    }
  }
  return [...entries.values()]
})
const contributions = computed(() => {
  void registryVersion.value
  return Object.fromEntries(
    ['leftPanel', 'rightPanel', 'inspector', 'toolbar'].map((slot) => [
      slot,
      resolveSlots(slot as 'toolbar')
    ])
  )
})
const slotComponentKeys = new Map<Component, number>()
let nextSlotComponentKey = 1
function slotComponentKey(component: Component) {
  const existing = slotComponentKeys.get(component)
  if (existing !== undefined) {
    return existing
  }
  const key = nextSlotComponentKey++
  slotComponentKeys.set(component, key)
  return key
}

const {
  scene,
  canvas,
  selectedId,
  selected,
  selectedShape,
  addShape,
  updateShape,
  editing,
  error,
  connecting,
  sourceId,
  past,
  future,
  dirty,
  resetScene,
  markSaved,
  run,
  add,
  update,
  select,
  toggleConnect,
  remove,
  duplicate,
  undo,
  redo,
  save,
  open,
  exportSvg,
  exportSymbol
} = useDrawingWorkspace(t, () => catalog.value, props.managed, te)
const interactions = useDrawingInteractionEvents({
  active: () => !editing.value,
  scene: () => scene.value,
  dispatch: (type, nodeId, value) => dispatchEvent({ type, nodeId, value })
})
watch(
  () => props.document,
  (document) => {
    if (!document) return
    try {
      resetScene(document)
    } catch (cause) {
      // 宿主传入的图纸可能不合法；立即执行的 watch 抛错会让整个编辑器挂载失败。
      error.value = cause instanceof DrawingError ? t('errors.' + cause.code) : String(cause)
    }
  },
  { immediate: true }
)
watch(
  () => props.mode,
  (mode) => {
    editing.value = mode !== 'run'
  },
  { immediate: true }
)
watch(dirty, (value) => emit('dirty', value), { immediate: true })
watch(scene, (value) => emit('change', value), { immediate: true })
/** 图表图元要吃整段数组/对象（接口返回的序列），与模板图元的标量规则不同。 */
function chartReading(value: unknown): Record<string, unknown> | unknown[] | undefined {
  if (Array.isArray(value)) return value
  return value && typeof value === 'object' ? (value as Record<string, unknown>) : undefined
}

/** 模板图元的 {{ value }} 只接受布尔/数值/文本，其余读数按未提供处理。 */
function scalarReading(value: unknown): number | string | boolean | undefined {
  if (typeof value === 'boolean' || typeof value === 'string') return value
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

const displayScene = computed<DrawingScene>(() =>
  editing.value || !props.managed
    ? scene.value
    : {
        ...scene.value,
        shapes: (scene.value.shapes ?? []).map((shape) => {
          // 显示条件与点位绑定无关：事件写入状态就能隐藏任意图元/形状。
          const conditionHidden = !matchesVisibleWhen(shape.visibleWhen, props.runtimeState)
          if (!shape.binding) {
            return conditionHidden ? { ...shape, runtimeHidden: true } : shape
          }
          const reading = props.readings?.[shape.id]
          const appearance = reading?.appearance
          const animation = reading?.animation
          return {
            ...shape,
            ...(conditionHidden ? { runtimeHidden: true } : {}),
            ...(animation
              ? {
                  x: shape.x + (animation.x ?? 0),
                  y: shape.y + (animation.y ?? 0),
                  scale: shape.scale * (animation.scale ?? 1),
                  rotation: shape.rotation + (animation.rotation ?? 0),
                  runtimeScaleX: shape.scale * (animation.scaleX ?? animation.scale ?? 1),
                  runtimeScaleY: shape.scale * (animation.scaleY ?? animation.scale ?? 1),
                  ...(shape.animationOrigin ? { runtimeOrigin: shape.animationOrigin } : {})
                }
              : {}),
            ...(appearance?.fill !== undefined ? { fill: appearance.fill } : {}),
            ...(appearance?.stroke !== undefined ? { stroke: appearance.stroke } : {}),
            ...(appearance?.hidden !== undefined ? { runtimeHidden: appearance.hidden } : {}),
            ...(shape.kind === 'text' && shape.binding
              ? {
                  text:
                    reading?.status === 'good'
                      ? (reading.text ?? '')
                      : t('runtime.' + (reading?.status ?? 'missing')),
                  ...(reading?.textAlignment
                    ? { runtimeTextAlignment: reading.textAlignment }
                    : {}),
                  // 运行期排版只覆盖渲染字号；换行与溢出裁剪直接读设计配置，不回写文档。
                  ...(reading?.textFontSize ? { runtimeFontSize: reading.textFontSize } : {})
                }
              : {})
          }
        }),
        nodes: scene.value.nodes.map((node) => {
          const reading = props.readings?.[node.id]
          // 读数可能只有状态没有文本（未格式化或取值失败），缺文本时不要拼出 "undefined"。
          const text =
            reading?.status === 'good'
              ? (reading.text ?? '')
              : t('runtime.' + (reading?.status ?? 'missing'))
          const animation = reading?.animation
          return {
            ...node,
            // 几何动画与基本形状同一条链路：位移加在原坐标上，缩放/旋转乘加在变换上，
            // 运行态另存 scaleX/scaleY 以支持单轴缩放，设计文档不被改写。
            ...(animation
              ? {
                  x: node.x + (animation.x ?? 0),
                  y: node.y + (animation.y ?? 0),
                  scale: node.scale * (animation.scale ?? 1),
                  rotation: node.rotation + (animation.rotation ?? 0),
                  runtimeScaleX: node.scale * (animation.scaleX ?? animation.scale ?? 1),
                  runtimeScaleY: node.scale * (animation.scaleY ?? animation.scale ?? 1),
                  ...(node.animationOrigin ? { runtimeOrigin: node.animationOrigin } : {})
                }
              : {}),
            ...(matchesVisibleWhen(node.visibleWhen, props.runtimeState)
              ? {}
              : { runtimeHidden: true }),
            state: reading?.state ?? 'offline',
            // 接口取值脚本产出的派生变量：随节点一起交给模板/HTML 求值。
            ...(reading?.variables ? { variables: reading.variables } : {}),
            // 图表图元要整段数据；模板图元只接受 JSON 标量，避免出现 [object Object]。
            ...(findSymbol(node.symbol, catalog.value).chart
              ? reading?.status === 'good' && chartReading(reading?.value) !== undefined
                ? { value: chartReading(reading?.value) }
                : {}
              : scalarReading(reading?.status === 'good' ? reading?.value : undefined) !== undefined
                ? { value: scalarReading(reading?.value) as number | string | boolean }
                : {}),
            ...(reading?.quality ? { quality: reading.quality } : {}),
            label: text ? node.label + ' · ' + text : node.label,
            // 位号量程驱动的填充比例：只传比例，画布负责画，缺省时画布不画刻度条。
            ...(typeof reading?.fillFraction === 'number'
              ? { fillFraction: reading.fillFraction }
              : {})
          }
        })
      }
)
function changeMode(mode: 'edit' | 'run') {
  if (props.managed) {
    emit('mode', mode)
    return
  }
  editing.value = mode === 'edit'
}
defineExpose({
  markSaved,
  dispatch: dispatchEvent,
  document: () => validateScene(scene.value, catalog.value),
  dirty,
  // 宿主工具栏沿用同一套文件操作，避免在库标题里再放一排按钮。
  openDrawing: () => inputFile.value?.click(),
  downloadDrawing: save,
  exportDrawingSvg: exportSvg
})
const filter = ref('')
const category = ref(props.initialCategory ? categoryLabel(props.initialCategory) : '')
const hintDismissed = ref(false)
// micro-admin 的 IDE/CAD 工作区：页面设计器把图元栏变成可收起轨道、属性变成浮层，
// 画布始终吃满剩余空间；组态工作台保持原有三栏布局。
const cadLayout = computed(
  () => props.layout === 'cad' || (props.layout !== 'standard' && Boolean(props.initialCategory))
)
const paletteOpen = ref(true)
// 工作台（managed）的画布铺满可视区：页面 1440×900 在宽屏/长屏里留出的上下或左右留白
// 不再当作「页面外」浪费，而是放大页面、从左上对齐；需要整页检查时仍可点「适应画布」回到 contain。
const canvasFitMode = computed<'cover' | 'contain'>(() => (props.managed ? 'cover' : 'contain'))
// 设计器右侧属性栏：没有选中对象时收起成一条窄工具轨，把宽度让给画布；
// 选中对象后自动展开，用户也可手动收起/展开。
const propertiesOpen = ref(true)
const propertiesVisible = computed(() => propertiesOpen.value)
// 选中/取消选中时自动展开/收起；展开按钮始终有效，
// 保证用户在没有选中对象时也能手动打开面板看提示或绘图指令入口。
watch(
  () => Boolean(selected.value || selectedShape.value),
  (hasSelection) => {
    propertiesOpen.value = hasSelection
  },
  { immediate: true }
)
/** 双击图元：先落选中，再展开属性浮层。 */
function openNode(id: string) {
  if (!id) return
  select(id)
  propertiesOpen.value = true
}
const inputFile = ref<HTMLInputElement>()
const commandDialog = ref<HTMLDialogElement>()
const commandText = ref('')
// 设计器可能先挂载再拿到分类，跟着属性变化重置，保证调色板落在目标分类上。
watch(
  () => props.initialCategory,
  (value) => {
    category.value = value ? categoryLabel(value) : ''
  }
)
// 分类按显示名合并：工业图元用 categories.* 词典键，插件可能直接给中文分类，
// 两者显示为同一分类时只出现一个选项。
const categories = computed(() => [
  ...new Set(catalog.value.map((entry) => categoryLabel(entry.category)))
])
const categoryGroups = computed(() => {
  const query = filter.value.trim().toLowerCase()
  const groups = new Map<string, PaletteGroup>()
  for (const entry of catalog.value) {
    const name = categoryLabel(entry.category)
    let group = groups.get(name)
    if (!group) {
      group = { name, entries: [], total: 0 }
      groups.set(name, group)
    }
    group.total += 1
    if (category.value && category.value !== name) continue
    if (
      query &&
      !((entry.name ?? symbolLabel(entry.code)) + ' ' + entry.code).toLowerCase().includes(query)
    ) {
      continue
    }
    const item: PaletteEntry = {
      code: entry.code,
      label: entry.name ?? symbolLabel(entry.code)
    }
    group.entries.push(item)
  }
  return [...groups.values()].filter((group) => !query || group.entries.length > 0)
})
const activeCategoryLabel = computed(() =>
  category.value ? categoryLabel(category.value) : t('currentCategory')
)
const activeCategoryCount = computed(() =>
  category.value
    ? catalog.value.filter((entry) => categoryLabel(entry.category) === category.value).length
    : 0
)
const activeCategorySummary = computed(() =>
  category.value
    ? `${activeCategoryLabel.value} ${activeCategoryCount.value}`
    : `${activeCategoryLabel.value} —`
)
/** 收起态摘要：没有选分类时显示库名，而不是「当前分类 —」。 */
const collapsedSummary = computed(() =>
  category.value ? activeCategorySummary.value : `${t('systemLibrary')} ${catalog.value.length}`
)
function selectCategory(name: string) {
  category.value = name
}
const objectCount = computed(() => scene.value.nodes.length + (scene.value.shapes?.length ?? 0))
const connectionCount = computed(() => scene.value.connections.length)
// 运行态位号条只在该画面真的绑了位号时出现：没有位号时留一条空栏只是白白占画布高度。
// 判据同时要求「有 binding」和「有读数」——布局容器也会拿到 unbound 读数，不能列进来。
const runtimePoints = computed(() => boundRuntimePoints(scene.value, props.readings))
const canvasHint = computed(() => {
  if (connecting.value) return t('connectHint')
  if (props.managed && !editing.value) return t('runtimeHint')
  if (!props.managed) return t('previewHint')
  return ''
})
watch([editing, connecting], () => {
  hintDismissed.value = false
})
const definition = computed(() =>
  selected.value ? findSymbol(selected.value.symbol, catalog.value) : undefined
)

watch(
  [editing, () => props.document],
  async ([value], _previous, onCleanup) => {
    if (value) return
    let cancelled = false
    onCleanup(() => {
      cancelled = true
    })
    await nextTick()
    if (cancelled) return
    for (const node of [...scene.value.nodes, ...(scene.value.shapes ?? [])]) {
      dispatchEvent({ type: 'LOAD', nodeId: node.id })
    }
  },
  { immediate: true }
)
const properties = computed(() => {
  void registryVersion.value
  if (!selected.value) return []
  const declared = resolveProperties(selected.value.symbol)
  // 模板变量自动成为属性项：插件已声明同名属性时以插件为准，避免一份参数两套输入。
  const template = templateProperties(definition.value).filter(
    (property) => !declared.some((item) => item.key === property.key)
  )
  return [...declared, ...template]
})
/**
 * 列表属性写回：列表编辑器只给新数组，这里按属性定义校验并归一化后再落盘，
 * 保证图纸里的列表配置始终满足 itemSchema，未知字段不会写进文档。
 */
function setListProperty(property: PropertyContribution, value: unknown[]) {
  if (!selected.value || !editing.value) return
  try {
    const next = {
      ...selected.value.config,
      [property.key]: value
    }
    update({
      config: normalizeSymbolConfig(selected.value.symbol, next)
    } as Partial<DrawingNode>)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function setProperty(property: PropertyContribution, event: Event) {
  if (!selected.value || !editing.value) return
  const input = event.target as HTMLInputElement
  // 数字属性的空串/非法字符经 Number 会变 NaN，写进配置后校验通不过，直接忽略这次输入。
  if (
    property.kind === 'number' &&
    (input.value.trim() === '' || !Number.isFinite(Number(input.value)))
  ) {
    return
  }
  const value =
    property.kind === 'boolean'
      ? input.checked
      : property.kind === 'number'
        ? Number(input.value)
        : property.kind === 'select'
          ? property.options?.find((option) => String(option.value) === input.value)?.value
          : input.value
  try {
    const patch = property.apply?.(value, selected.value) ?? {
      config: { ...selected.value.config, [property.key]: value }
    }
    const config = patch.config ?? {
      ...selected.value.config,
      [property.key]: value
    }
    update({
      ...patch,
      config: normalizeSymbolConfig(selected.value.symbol, config)
    } as Partial<DrawingNode>)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}
function dispatchEvent(payload: EventPayload) {
  if (editing.value || !CANVAS_EVENT_TYPES.includes(payload.type) || !payload.nodeId) return
  if (
    payload.type === 'POINTER_DOWN' ||
    payload.type === 'POINTER_UP' ||
    payload.type === 'LEAVE'
  ) {
    interactions.pointer(payload)
  }
  const node = scene.value.nodes.find((item) => item.id === payload.nodeId)
  const shape = scene.value.shapes?.find((item) => item.id === payload.nodeId)
  if (shape) {
    emit('event', payload)
    try {
      const actions = resolveDocumentActions(shape, payload.type)
      if (actions.length) emit('action', actions)
    } catch (cause) {
      error.value = cause instanceof Error ? cause.message : String(cause)
    }
    if (payload.type === 'CLICK' && shape.input && shape.binding) {
      emit('input', {
        shapeId: shape.id,
        input: shape.input,
        value:
          props.readings?.[shape.id]?.status === 'good'
            ? props.readings?.[shape.id]?.value
            : undefined
      })
    }
    return
  }
  if (!node) return
  emit('event', payload)
  try {
    const reading = props.readings?.[node.id]
    const context = {
      ...node,
      config: normalizeSymbolConfig(node.symbol, node.config),
      state: props.managed ? (reading?.state ?? 'offline') : node.state,
      quality: reading?.quality,
      value: reading?.status === 'good' ? reading.value : undefined
    }
    const actions = [
      ...resolveEvents(node.symbol)
        .filter((event) => event.kind === payload.type)
        // 插件贡献的 onEvent 在 kernel 里是 unknown[]；组态动作协议由本包定义，
        // 这里显式收敛成 ScadaAction[]，让 emit('action') 的类型契约可检查。
        .flatMap((event) => (event.onEvent?.(payload, context) ?? []) as ScadaAction[]),
      ...resolveDocumentActions(node, payload.type)
    ]
    if (actions.length) emit('action', actions)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

/** 动画工具条统一入口：当前选中的是符号图元还是基本形状都能落盘。 */
function applyMotion(patch: {
  animations?: DrawingNode['animations']
  animationOrigin?: DrawingNode['animationOrigin']
}) {
  if (!editing.value) return
  if (selectedShape.value) {
    updateShape(patch)
    return
  }
  if (selected.value) {
    update(patch)
  }
}

function symbolLabel(code: string) {
  // 词条 → 图元声明名称（项目图元的唯一名称来源）→ 插件注册名称 → 标识。
  return defaultSymbolLabel(
    code,
    catalog.value.find((entry) => entry.code === code) ?? resolveSymbol(code),
    t,
    te
  )
}

function categoryLabel(value: string) {
  return te('categories.' + value) ? t('categories.' + value) : value
}

function drag(event: DragEvent, code: string) {
  event.dataTransfer?.setData('application/x-scada-symbol', code)
  if (event.dataTransfer) {
    event.dataTransfer.effectAllowed = 'copy'
  }
}

function drop(event: DragEvent) {
  // 画布组件尚未挂载时直接丢弃拖放，避免 point() 在空句柄上抛错。
  if (!editing.value || !canvas.value) {
    return
  }
  const shape = event.dataTransfer?.getData('application/x-scada-shape') as ShapeKind
  if (SHAPE_KINDS.includes(shape)) {
    addShape(shape, canvas.value.point(event.clientX, event.clientY))
    return
  }
  const code = event.dataTransfer?.getData('application/x-scada-symbol')
  if (!code || !catalog.value.some((entry) => entry.code === code)) {
    return
  }
  const position = canvas.value.point(event.clientX, event.clientY)
  // 按图元实际尺寸居中落点：页面控件等非 128×128 图元不再偏向拖放位置左上角。
  const { width, height } = findSymbol(code, catalog.value)
  add(code, { x: position.x - width / 2, y: position.y - height / 2 })
}

function preview() {
  changeMode('run')
  connecting.value = false
  sourceId.value = ''
}

function showCommands() {
  error.value = ''
  // 指令框留有未提交的草稿时不覆盖；仅在首次打开时预填一份可运行的示例。
  if (!commandText.value) {
    commandText.value = JSON.stringify(
      [
        {
          op: 'add',
          node: {
            id: 'agent-pump-' + (scene.value.nodes.length + 1),
            symbol: 'centrifugal-pump',
            label: t('symbols.centrifugal-pump'),
            x: 520,
            y: 140,
            state: 'running'
          }
        }
      ],
      null,
      2
    )
  }
  commandDialog.value?.showModal()
}

function applyCommands() {
  try {
    if (run(JSON.parse(commandText.value))) {
      commandDialog.value?.close()
    }
  } catch {
    error.value = t('errors.invalidJson')
  }
}

function keydown(event: KeyboardEvent) {
  const target = event.target as HTMLElement
  if (!editing.value) {
    return
  }
  // Esc 是全局取消：焦点停在工具条按钮上也要能结束连线，
  // 否则用键盘点过「连线」后再也退不出来；输入框/弹窗里的 Esc 仍归控件自己。
  if (event.key === 'Escape' && !target.closest('input, textarea, select, dialog, [contenteditable]')) {
    connecting.value = false
    sourceId.value = ''
    selectedId.value = ''
    return
  }
  // 焦点在按钮或可编辑控件上时，Delete/Backspace 属于控件交互，不能删掉画布选中对象。
  if (target.closest('input, textarea, select, dialog, button, [contenteditable]')) {
    return
  }
  if (event.key === 'Delete' || event.key === 'Backspace') {
    event.preventDefault()
    remove()
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'z') {
    event.preventDefault()
    if (event.shiftKey) {
      redo()
    } else {
      undo()
    }
  }
}

function openFile(event: Event) {
  const input = event.target as HTMLInputElement
  void open(input.files?.[0])
  input.value = ''
}

/**
 * 数字字段写回前按表单声明的 min/max 钳制；未声明时用场景几何上限。
 * 空串/非法字符经 Number 会变 NaN，越界值会被 validateScene 拒绝，
 * 两种情况都会在编辑栏留下看似生效的坏值，这里统一收敛成有限合法值。
 */
function numeric(event: Event) {
  const input = event.target as HTMLInputElement
  const min = Number(input.min)
  const max = Number(input.max)
  const lower = input.min !== '' && Number.isFinite(min) ? min : -8192
  const upper = input.max !== '' && Number.isFinite(max) ? max : 8192
  const value = Number(input.value)
  return Math.min(upper, Math.max(lower, Number.isFinite(value) ? value : 0))
}
</script>

<template>
  <section
    class="industrial-library"
    :class="{ managed, 'runtime-mode': managed && !editing, 'is-fill': fill }"
    tabindex="0"
    :aria-label="t('title')"
    @keydown="keydown"
  >
    <!-- 运行态只留画面本身：图元库标题、绘图工具、提示条与状态栏都属于设计器外壳，
         放进运行页面会让业务页看起来像编辑器，也会挤掉画布高度。 -->
    <!-- 宿主工作台不再保留独立标题条：左栏已有「系统图元」，这条 32px 横条只占高度。
         文件输入留在标题栏外，宿主工具栏的「打开图纸」仍要能触发它。 -->
    <input ref="inputFile" type="file" accept=".scada,.json" hidden @change="openFile" />
    <header v-if="!managed" class="library-heading">
      <div class="library-identity" :title="t('subtitle')">
        <svg class="library-mark" viewBox="0 0 40 40" aria-hidden="true">
          <path d="M8 8h24v24H8zM8 20h24M20 8v24" />
          <circle cx="20" cy="20" r="6" />
        </svg>
        <h1>{{ t('title') }}</h1>
      </div>
      <div v-if="!managed" class="heading-actions">
        <button type="button" @click="inputFile?.click()">
          {{ t('open') }}
        </button>
        <button type="button" @click="exportSvg">{{ t('exportSvg') }}</button>
        <button type="button" @click="save">{{ t('save') }}</button>
      </div>
    </header>
    <div v-if="error" class="drawing-error" role="alert">
      <span>{{ t('errorTitle') }} · {{ error }}</span
      ><button type="button" :aria-label="t('close')" @click="error = ''">×</button>
    </div>
    <div
      class="drawing-workspace"
      :class="{
        'properties-collapsed': !propertiesVisible,
        'palette-collapsed': cadLayout && !paletteOpen,
        'cad-layout': cadLayout,
        'motion-open': Boolean(editing && (selected || selectedShape))
      }"
    >
      <aside
        v-if="editing || !managed"
        class="symbol-palette"
        :class="{ 'is-collapsed': cadLayout && !paletteOpen }"
      >
        <template v-if="paletteOpen || !cadLayout">
          <SymbolToolbar
            :groups="categoryGroups"
            :catalog="catalog"
            :total="catalog.length"
            :active-category="category"
            :filter="filter"
            :summary="activeCategorySummary"
            :all-categories="categories"
            :editing="editing"
            :collapsible="cadLayout"
            @update:filter="filter = $event"
            @select="selectCategory"
            @add="add"
            @drag="drag"
            @collapse="paletteOpen = false"
          />
          <component
            v-for="component in contributions.leftPanel"
            :key="slotComponentKey(component)"
            :is="component"
            :scene="scene"
            :editing="editing"
          />
        </template>
        <PanelRail
          v-else-if="cadLayout"
          class="palette-rail"
          horizontal
          :expand-label="t('expandPalette')"
          :summary="collapsedSummary"
          @expand="paletteOpen = true"
        />
      </aside>
      <main class="drawing-main">
        <DrawingToolbar
          v-if="!managed || editing"
          :managed="Boolean(managed)"
          :editing="editing"
          :can-undo="Boolean(past.length)"
          :can-redo="Boolean(future.length)"
          :connecting="connecting"
          :can-copy="Boolean(selected || selectedShape)"
          :can-remove="Boolean(selected || selectedShape)"
          :scene="scene"
          :contributions="contributions.toolbar"
          :compact="cadLayout"
          @edit="changeMode('edit')"
          @preview="preview"
          @undo="undo"
          @redo="redo"
          @connect="toggleConnect"
          @duplicate="duplicate"
          @remove="remove"
          @fit="canvas?.fit()"
          @zoom-in="canvas?.zoom(1.25)"
          @zoom-out="canvas?.zoom(0.8)"
          @commands="showCommands"
          @add-shape="addShape"
        />
        <MotionBar
          v-if="editing && (selected || selectedShape)"
          :key="(selectedShape?.id ?? selected?.id ?? '') + ':motion'"
          :animations="selectedShape?.animations ?? selected?.animations"
          :origin="selectedShape?.animationOrigin ?? selected?.animationOrigin"
          :binding="selectedShape?.binding ?? selected?.binding"
          :editing="editing"
          @update="applyMotion"
        />
        <div
          v-if="(!managed || editing) && canvasHint && !hintDismissed"
          class="canvas-hintbar"
          role="status"
        >
          <span class="hint-dot" aria-hidden="true" />
          <span class="hint-text">{{ canvasHint }}</span>
          <button
            type="button"
            class="hint-close"
            :aria-label="t('close')"
            @click="hintDismissed = true"
          >
            ×
          </button>
        </div>
        <div class="canvas-stage" @dragover.prevent @drop.prevent="drop">
          <DrawingCanvas
            ref="canvas"
            :scene="displayScene"
            :selected-id="selectedId"
            :editing="editing"
            :label="t('title')"
            :catalog="catalog"
            :highlight-node="highlightNode"
            :show-fill="managed && !editing"
            :page-data="pageData"
            :fit-mode="canvasFitMode"
            @event="dispatchEvent"
            @select="select"
            @open="openNode"
            @change="run"
            @request="emit('request', $event)"
          />
          <div v-if="!scene.nodes.length && !scene.shapes?.length" class="canvas-empty">
            {{ t('emptyHint') }}
          </div>
          <CanvasNavigation
            v-if="managed && !editing"
            :zoom-out-label="t('zoomOut')"
            :zoom-in-label="t('zoomIn')"
            :fit-label="t('fit')"
            :show-fit="Boolean(managed) && !editing"
            @zoom-out="canvas?.zoom(0.8)"
            @zoom-in="canvas?.zoom(1.25)"
            @fit="canvas?.fit()"
          />
        </div>
        <DrawingStatusBar
          v-if="!managed || editing"
          :object-count="objectCount"
          :connection-count="connectionCount"
          :connected="connected"
          :editing="editing"
          :startup-view-name="startupViewName"
          @startup="emit('startup')"
        />
      </main>
      <aside
        v-if="editing || !managed"
        class="object-properties"
        :class="{ 'is-collapsed': !propertiesVisible }"
        :aria-label="t('properties')"
      >
        <button
          type="button"
          class="properties-toggle"
          :aria-expanded="propertiesVisible"
          :aria-label="propertiesVisible ? t('collapseProperties') : t('expandProperties')"
          :title="propertiesVisible ? t('collapseProperties') : t('expandProperties')"
          @click="propertiesOpen = !propertiesOpen"
        >
          {{ propertiesVisible ? '›' : '‹' }}
        </button>
        <h2>{{ t('properties') }}</h2>
        <!-- 收起态不是空白：保留「属性」竖排标识与适配画布入口，避免 44px 窄轨只剩一个箭头。 -->
        <template v-if="!propertiesVisible">
          <span class="properties-rail-label">{{ t('properties') }}</span>
          <button
            type="button"
            class="properties-rail-action"
            :title="t('fit')"
            :aria-label="t('fit')"
            @click="canvas?.fit()"
          >
            ⤢
          </button>
        </template>
        <template v-if="propertiesVisible && selected && definition">
          <div class="selected-preview">
            <SymbolPreview :code="selected.symbol" :state="selected.state" :catalog="catalog" />
          </div>
          <p class="selected-kind">
            {{ symbolLabel(selected.symbol) }}
          </p>
          <!-- 名称边输入边落图：失焦才提交会让画布看起来「改不动」。同一对象的
               连续输入在 workspace 里合并成一次撤销记录。 -->
          <label
            >{{ t('name')
            }}<input
              :value="selected.label"
              :disabled="!editing"
              maxlength="100"
              @focus="($event.target as HTMLInputElement).select()"
              @input="
                update(
                  { label: ($event.target as HTMLInputElement).value },
                  'label:' + selected.id
                )
              "
          /></label>
          <div class="position-fields">
            <label
              >X<input
                type="number"
                :value="selected.x"
                :disabled="!editing"
                @change="update({ x: numeric($event) })" /></label
            ><label
              >Y<input
                type="number"
                :value="selected.y"
                :disabled="!editing"
                @change="update({ y: numeric($event) })"
            /></label>
          </div>
          <div class="position-fields">
            <label
              >{{ t('scale')
              }}<input
                type="number"
                min="0.25"
                max="8"
                step="0.1"
                :value="selected.scale"
                :disabled="!editing"
                @change="update({ scale: numeric($event) })" /></label
            ><label
              >{{ t('rotation')
              }}<input
                type="number"
                min="-360"
                max="360"
                step="15"
                :value="selected.rotation"
                :disabled="!editing"
                @change="update({ rotation: numeric($event) })"
            /></label>
          </div>
          <label
            >{{ t('state')
            }}<select
              :value="selected.state"
              :aria-label="t('state')"
              :disabled="!editing"
              @change="
                update({
                  state: ($event.target as HTMLSelectElement).value as SymbolState
                })
              "
            >
              <!-- select 的 value 在 options 挂载前就会被赋值，只绑 :value 会停留在首项，故同时标 selected。 -->
              <option
                v-for="state in SYMBOL_STATES"
                :key="state"
                :value="state"
                :selected="state === selected.state"
              >
                {{ t('states.' + state) }}
              </option>
            </select></label
          >
          <label v-for="property in properties" :key="property.key" class="property-item">
            {{ property.label }}
            <PropertyListEditor
              v-if="property.kind === 'list'"
              :property="property"
              :value="selected.config?.[property.key] ?? property.default"
              :disabled="!editing"
              @change="setListProperty(property, $event)"
            />
            <select
              v-else-if="property.kind === 'select'"
              :value="selected.config?.[property.key] ?? property.default"
              :disabled="!editing"
              @change="setProperty(property, $event)"
            >
              <option
                v-for="option in property.options"
                :key="String(option.value)"
                :value="option.value"
                :selected="
                  String(option.value) ===
                  String(selected.config?.[property.key] ?? property.default)
                "
              >
                {{ option.label }}
              </option>
            </select>
            <input
              v-else
              :type="
                property.kind === 'boolean'
                  ? 'checkbox'
                  : property.kind === 'binding' || property.kind === 'id'
                    ? 'text'
                    : property.kind
              "
              :value="selected.config?.[property.key] ?? property.default"
              :checked="Boolean(selected.config?.[property.key] ?? property.default)"
              :disabled="!editing"
              @change="setProperty(property, $event)"
            />
          </label>
          <component
            v-for="component in contributions.inspector"
            :key="slotComponentKey(component)"
            :is="component"
            :node="selected"
            :editing="editing"
            :update="update"
          />
          <VisibilityConditionEditor :node="selected" :editing="editing" :update="update" />
          <EventBindingsEditor
            :node="selected"
            :editing="editing"
            :update="update"
            :api-assets="apiAssets"
          />
          <slot name="binding" :node="selected" :update="update" :editing="editing" />
          <div class="port-summary">
            <span>{{ t('ports') }}</span
            ><b>{{ definition.ports.map((port) => port.id).join(' · ') }}</b>
          </div>
          <button type="button" class="export-symbol" @click="exportSymbol">
            {{ t('exportSymbol') }}
          </button>
        </template>
        <template v-else-if="propertiesVisible && selectedShape">
          <VisibilityConditionEditor
            :node="selectedShape"
            :editing="editing"
            :update="updateShape"
          />
          <EventBindingsEditor
            :node="selectedShape"
            :editing="editing"
            :update="updateShape"
            :api-assets="apiAssets"
          />
          <ShapeProperties :shape="selectedShape" :editing="editing" :t="t" @update="updateShape" />
          <slot name="binding" :node="selectedShape" :update="updateShape" :editing="editing" />
        </template>
        <div v-else-if="propertiesVisible" class="selection-empty">
          <span>⌖</span>
          <p>{{ t('noSelection') }}</p>
        </div>
        <component
          v-for="component in propertiesVisible ? contributions.rightPanel : []"
          :key="slotComponentKey(component)"
          :is="component"
          :scene="scene"
          :node="selected"
          :editing="editing"
        />
      </aside>
    </div>
    <RuntimeReadings
      v-if="managed && !editing && runtimePoints.length"
      :points="runtimePoints"
      :readings="readings"
      :highlight-node="highlightNode"
    />
    <dialog ref="commandDialog" class="command-dialog" :aria-label="t('commands')">
      <div class="dialog-heading">
        <h2>{{ t('commands') }}</h2>
        <button type="button" :aria-label="t('close')" @click="commandDialog?.close()">×</button>
      </div>
      <p>{{ t('commandsHint') }}</p>
      <textarea v-model="commandText" :aria-label="t('commands')" spellcheck="false" />
      <p v-if="error" class="command-error" role="alert">{{ error }}</p>
      <div class="dialog-actions">
        <button type="button" @click="commandDialog?.close()"> {{ t('cancel') }}</button
        ><button type="button" class="primary" @click="applyCommands">
          {{ t('apply') }}
        </button>
      </div>
    </dialog>
  </section>
</template>

<style src="./workbench.css" scoped />
<!-- 主题令牌是非 scoped 的全局契约：:root 深色基线 + .light 白天皮肤。 -->
<style src="./scada-theme.css" />
