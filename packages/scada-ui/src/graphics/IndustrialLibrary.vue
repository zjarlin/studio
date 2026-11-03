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
} from '../../../canvas-kernel/src/plugin/registry.mjs'
import { INDUSTRIAL_SYMBOLS_PLUGIN } from '../../../canvas-kernel/src/plugin/industrial-symbols.mjs'
import { normalizeSymbolConfig } from '../../../canvas-kernel/src/plugin/config.mjs'
import { CANVAS_EVENT_TYPES } from '../../../canvas-kernel/src/events/event-map.mjs'
import type {
  CanvasPlugin,
  EventPayload,
  NodeDataRequest,
  PropertyContribution
} from '../../../canvas-kernel/src/plugin/types.d.mts'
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
import { resolveDocumentActions } from './events.mjs'
import { useDrawingWorkspace } from './useDrawingWorkspace'
import { useDrawingInteractionEvents } from './useDrawingInteractionEvents'
import DrawingCanvas from './DrawingCanvas.vue'
import SymbolPreview from './SymbolPreview.vue'
import PropertyListEditor from './PropertyListEditor.vue'
import ShapeProperties from './ShapeProperties.vue'
import {
  SHAPE_KINDS,
  type ShapeKind,
  validateScene,
  type DrawingNode,
  type DrawingScene
} from './scene.mjs'
import { boundRuntimePoints } from './runtime.mjs'
import type { DrawingReading } from './runtime.mjs'
import type { ShapeInput } from './input.mjs'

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
    /** 调色板初始分类：页面设计器进入时直接落到「页面」分类，省去手工筛选。 */
    initialCategory?: string
    /** 宿主连接状态：只用于状态栏，不参与画布渲染。 */
    connected?: boolean
    /** 启动画面名称：状态栏可点击进入启动画面设置。 */
    startupViewName?: string
  }>(),
  {
    catalog: () => INDUSTRIAL_SYMBOLS,
    highlightNode: '',
    pageData: () => ({}),
    initialCategory: '',
    connected: true,
    startupViewName: ''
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
const catalog = computed(() => {
  void registryVersion.value
  const entries = new Map(props.catalog.map((symbol) => [symbol.code, symbol]))
  for (const [code, symbol] of entries) {
    knownSymbols.set(code, symbol)
  }
  for (const code of registeredSymbolCodes()) {
    const symbol = resolveSymbol(code)!
    const definition = { ...symbol, code, signals: [] }
    knownSymbols.set(code, definition)
    if (!entries.has(code)) entries.set(code, definition)
  }
  const referencedCodes = new Set(scene?.value?.nodes.map((node) => node.symbol) ?? [])
  for (const code of referencedCodes) {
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
  load,
  save,
  open,
  exportSvg,
  exportSymbol
} = useDrawingWorkspace(t, () => catalog.value, props.managed)
const interactions = useDrawingInteractionEvents({
  active: () => !editing.value,
  scene: () => scene.value,
  dispatch: (type, nodeId, value) => dispatchEvent({ type, nodeId, value })
})
watch(
  () => props.document,
  (document) => {
    if (document) {
      resetScene(document)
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
const displayScene = computed(() =>
  editing.value || !props.managed
    ? scene.value
    : {
        ...scene.value,
        shapes: (scene.value.shapes ?? []).map((shape) => {
          if (!shape.binding) {
            return shape
          }
          const reading = props.readings?.[shape.id]
          const appearance = reading?.appearance
          const animation = reading?.animation
          return {
            ...shape,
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
          const text =
            reading?.status === 'good'
              ? reading.text
              : t('runtime.' + (reading?.status ?? 'missing'))
          return {
            ...node,
            state: reading?.state ?? 'offline',
            value: reading?.status === 'good' ? reading.value : undefined,
            quality: reading?.quality,
            label: node.label + ' · ' + text,
            // 位号量程驱动的填充比例：只传比例，画布负责画，缺省时画布不画刻度条。
            ...(typeof reading?.fillFraction === 'number'
              ? { fillFraction: reading.fillFraction }
              : {})
          }
        })
      }
)
function saveDocument() {
  emit('save', validateScene(scene.value, catalog.value))
}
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
const firstCategory = props.catalog[0]?.category
const openCategories = ref<string[]>(
  props.initialCategory
    ? [categoryLabel(props.initialCategory)]
    : firstCategory
      ? [categoryLabel(firstCategory)]
      : []
)
const hintDismissed = ref(false)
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
const inputFile = ref<HTMLInputElement>()
const commandDialog = ref<HTMLDialogElement>()
const commandText = ref('')
// 设计器可能先挂载再拿到分类，跟着属性变化重置，保证调色板落在目标分类上。
watch(
  () => props.initialCategory,
  (value) => {
    const label = value ? categoryLabel(value) : ''
    category.value = label
    if (label) {
      openCategories.value = [label]
    }
  }
)
watch(category, (value) => {
  if (value && !openCategories.value.includes(value)) {
    openCategories.value = [value]
  }
})
// 分类按显示名合并：工业图元用 categories.* 词典键，插件可能直接给中文分类，
// 两者显示为同一分类时只保留一棵树节点。
const categories = computed(() => [
  ...new Set(catalog.value.map((entry) => categoryLabel(entry.category)))
])
// 分类与图元共用一棵单栏树：分类行只负责展开，图元行只负责拖拽/点击新增。
const categoryGroups = computed(() => {
  const query = filter.value.trim().toLowerCase()
  const groups = new Map<string, { name: string; entries: SymbolDefinition[]; total: number }>()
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
      !((entry.name ?? symbolLabel(entry.code)) + ' ' + entry.code)
        .toLowerCase()
        .includes(query)
    ) {
      continue
    }
    group.entries.push(entry)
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
  category.value ? `${activeCategoryLabel.value} ${activeCategoryCount.value}` : `${activeCategoryLabel.value} —`
)
function categoryOpen(name: string) {
  return Boolean(filter.value.trim()) || openCategories.value.includes(name)
}
function toggleCategory(name: string) {
  if (category.value !== name) {
    category.value = name
    openCategories.value = [name]
    return
  }
  openCategories.value = openCategories.value.includes(name)
    ? openCategories.value.filter((item) => item !== name)
    : [...openCategories.value, name]
}
function showAll() {
  category.value = ''
  openCategories.value = [...categories.value]
}
const processCount = computed(
  () => scene.value.nodes.filter((node) => node.symbol?.startsWith('process-')).length
)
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
function saveFromStatus() {
  if (!editing.value || props.saving || !dirty.value) return
  if (props.managed) {
    saveDocument()
  } else {
    save()
  }
}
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
  return selected.value ? resolveProperties(selected.value.symbol) : []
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
        .flatMap((event) => event.onEvent?.(payload, context) ?? []),
      ...resolveDocumentActions(node, payload.type)
    ]
    if (actions.length) emit('action', actions)
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function symbolLabel(code: string) {
  return te('symbols.' + code) ? t('symbols.' + code) : (resolveSymbol(code)?.name ?? code)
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
  if (!editing.value) {
    return
  }
  const shape = event.dataTransfer?.getData('application/x-scada-shape') as ShapeKind
  if (SHAPE_KINDS.includes(shape)) {
    addShape(shape, canvas.value!.point(event.clientX, event.clientY))
    return
  }
  const code = event.dataTransfer?.getData('application/x-scada-symbol')
  if (!code || !catalog.value.some((entry) => entry.code === code) || !editing.value) {
    return
  }
  const position = canvas.value!.point(event.clientX, event.clientY)
  add(code, { x: position.x - 64, y: position.y - 64 })
}

function preview() {
  changeMode('run')
  connecting.value = false
  sourceId.value = ''
}

function showCommands() {
  error.value = ''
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
  if (target.closest('input, textarea, select, dialog') || !editing.value) {
    return
  }
  if (event.key === 'Escape') {
    connecting.value = false
    sourceId.value = ''
    selectedId.value = ''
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

function numeric(event: Event) {
  return Number((event.target as HTMLInputElement).value)
}
</script>

<template>
  <section
    class="industrial-library"
    :class="{ managed, 'runtime-mode': managed && !editing }"
    tabindex="0"
    :aria-label="t('title')"
    @keydown="keydown"
  >
    <!-- 运行态只留画面本身：图元库标题、绘图工具、提示条与状态栏都属于设计器外壳，
         放进运行页面会让业务页看起来像编辑器，也会挤掉画布高度。 -->
    <header v-if="!managed || editing" class="library-heading">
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
      <input ref="inputFile" type="file" accept=".scada,.json" hidden @change="openFile" />
    </header>
    <div v-if="error" class="drawing-error" role="alert">
      <span>{{ t('errorTitle') }} · {{ error }}</span
      ><button type="button" :aria-label="t('close')" @click="error = ''">×</button>
    </div>
    <div class="drawing-workspace" :class="{ 'properties-collapsed': !propertiesVisible }">
      <aside v-if="editing || !managed" class="symbol-palette">
        <!-- 宿主注入项目级图库；项目图库只保留标题行，展开后才显示项目图元。 -->
        <slot name="project-library" />
        <section class="system-library" :aria-label="t('library')">
          <div class="palette-heading">
            <h2>
              {{ t('systemLibrary') }}
              <span class="level-tag">{{ t('systemLevel') }}</span>
            </h2>
          </div>
          <div class="palette-counts" :title="t('paletteCountsHint')">
            {{ t('total') }} {{ catalog.length }} |
            {{ activeCategorySummary }}
          </div>
          <input
            v-model="filter"
            class="symbol-search"
            type="search"
            :placeholder="t('search')"
            :aria-label="t('search')"
          />
          <div class="category-list palette-tree" role="tree" :aria-label="t('library')">
            <div class="category-row-wrap">
              <button
                type="button"
                class="category-row category-all"
                :class="{ active: !category }"
                :aria-pressed="!category"
                @click="showAll"
              >
                <span class="tree-caret" aria-hidden="true">
                  <svg viewBox="0 0 10 10"><path d="M2 3.5 5 6.5 8 3.5" /></svg>
                </span>
                <span class="tree-label">{{ t('all') }}</span>
              </button>
              <span class="tree-count" aria-hidden="true">{{ catalog.length }}</span>
            </div>
            <div v-for="group in categoryGroups" :key="group.name" class="category-group">
              <div class="category-row-wrap">
                <button
                  type="button"
                  class="category-row"
                  :class="{ active: category === group.name }"
                  :aria-pressed="category === group.name"
                  :aria-expanded="categoryOpen(group.name)"
                  @click="toggleCategory(group.name)"
                >
                  <span class="tree-caret" :class="{ open: categoryOpen(group.name) }" aria-hidden="true">
                    <svg viewBox="0 0 10 10"><path d="M3 2 7 5 3 8" /></svg>
                  </span>
                  <span class="tree-label">{{ categoryLabel(group.name) }}</span>
                </button>
                <span class="tree-count" aria-hidden="true">{{ group.total }}</span>
              </div>
              <div
                v-if="category === '' || category === group.name"
                v-show="categoryOpen(group.name)"
                class="symbol-list"
                role="group"
                :aria-label="categoryLabel(group.name)"
              >
                <button
                  v-for="item in group.entries"
                  :key="item.code"
                  class="symbol-card"
                  type="button"
                  :draggable="editing"
                  :disabled="!editing"
                  :data-symbol="item.code"
                  :title="item.name ?? symbolLabel(item.code)"
                  @dragstart="drag($event, item.code)"
                  @click="add(item.code)"
                >
                  <SymbolPreview :code="item.code" :catalog="catalog" />
                  <span>{{ item.name ?? symbolLabel(item.code) }}</span>
                </button>
                <p v-if="!group.entries.length" class="muted">{{ t('noCategorySymbols') }}</p>
              </div>
            </div>
            <p v-if="!categoryGroups.length" class="muted">{{ t('noResults') }}</p>
          </div>
        </section>
        <!-- 窗口模板由宿主注入：放在图元库左栏底部，不再占用画面侧栏的纵向空间。 -->
        <slot name="project-templates" />
        <section class="device-tools" :aria-label="t('deviceTools')">
          <h3>{{ t('deviceTools') }}</h3>
          <button
            type="button"
            class="device-connect"
            :disabled="!editing"
            :class="{ active: connecting }"
            @click="toggleConnect"
          >
            {{ t(connecting ? 'connecting' : 'connect') }}
          </button>
          <component
            v-for="component in contributions.leftPanel"
            :key="slotComponentKey(component)"
            :is="component"
            :scene="scene"
            :editing="editing"
          />
          <p v-if="connecting" class="device-hint">{{ t('connectHint') }}</p>
        </section>
        <p class="palette-hint">{{ t('addHint') }}</p>
      </aside>
      <main class="drawing-main">
        <div v-if="!managed || editing" class="drawing-toolbar">
          <component
            v-for="component in contributions.toolbar"
            :key="slotComponentKey(component)"
            :is="component"
            :scene="scene"
            :editing="editing"
          />
          <div v-if="!managed" class="tool-group">
            <button type="button" :class="{ active: editing }" @click="changeMode('edit')">
              {{ t('edit') }}
            </button>
            <button type="button" :class="{ active: !editing }" @click="preview">
              {{ t('preview') }}
            </button>
          </div>
          <div class="tool-group">
            <button
              type="button"
              :disabled="!past.length || !editing"
              :title="t('undo')"
              :aria-label="t('undo')"
              @click="undo"
            >
              ↶
            </button>
            <button
              type="button"
              :disabled="!future.length || !editing"
              :title="t('redo')"
              :aria-label="t('redo')"
              @click="redo"
            >
              ↷
            </button>
          </div>
          <div class="tool-group" :aria-label="t('shapes.title')">
            <button
              v-for="kind in SHAPE_KINDS"
              :key="kind"
              type="button"
              :disabled="!editing"
              :draggable="editing"
              @dragstart="$event.dataTransfer?.setData('application/x-scada-shape', kind)"
              @click="addShape(kind)"
            >
              {{ t('shapes.' + kind) }}
            </button>
          </div>
          <div class="tool-group drawing-presets">
            <button type="button" :disabled="!editing" @click="load('example')">
              {{ t('example') }}
            </button>
            <button type="button" :disabled="!editing" @click="load('gallery')">
              {{ t('gallery') }}
            </button>
            <button type="button" :disabled="!editing" @click="load('empty')">
              {{ t('empty') }}
            </button>
          </div>
        </div>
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
            @event="dispatchEvent"
            @select="select"
            @change="run"
            @request="emit('request', $event)"
          />
          <div v-if="!scene.nodes.length && !scene.shapes?.length" class="canvas-empty">
            {{ t('emptyHint') }}
          </div>
          <div class="canvas-navigation">
            <button type="button" :aria-label="t('zoomOut')" @click="canvas?.zoom(0.8)">−</button>
            <button type="button" :aria-label="t('zoomIn')" @click="canvas?.zoom(1.25)">＋</button>
            <!-- 运行态隐藏了状态栏，但「适应画布」仍是常用视图操作：保留浮层入口，
                 否则画面超出视口时只能手工缩放。 -->
            <button v-if="managed && !editing" type="button" :aria-label="t('fit')" @click="canvas?.fit()">⤢</button>
          </div>
        </div>
        <footer v-if="!managed || editing" class="drawing-status" :aria-label="t('status')">
          <div class="status-group status-left">
            <span class="status-item">{{ t('processInstruments', { count: processCount }) }}</span>
            <span class="status-separator" aria-hidden="true">·</span>
            <span class="status-item"
              >{{ objectCount }} {{ t('objects') }} /
              {{ connectionCount }} {{ t('connections') }}</span
            >
          </div>
          <div class="status-group status-center">
            <span class="status-item" :class="{ online: connected }">{{
              connected ? t('connected') : t('disconnected')
            }}</span>
            <span class="status-separator" aria-hidden="true">·</span>
            <button
              type="button"
              class="status-link"
              :disabled="!editing"
              @click="emit('startup')"
            >
              {{ t('startupView') }}：{{ startupViewName || t('noStartupView') }}
            </button>
          </div>
          <div class="status-group status-right">
            <button type="button" class="status-link" @click="canvas?.fit()">
              {{ t('fit') }}
            </button>
            <template v-if="managed">
              <span class="status-divider" aria-hidden="true" />
              <button
                type="button"
                class="status-save"
                :class="{ changed: dirty }"
                :disabled="!editing || saving || !dirty"
                :aria-label="t('saveProject')"
                @click="saveFromStatus"
              >
                {{ t('saveStatus') }}
              </button>
            </template>
          </div>
        </footer>
      </main>
      <aside
        v-if="editing || !managed"
        class="object-properties"
        :class="{ 'is-collapsed': !propertiesVisible }"
        :aria-label="t('properties')"
        :aria-expanded="propertiesVisible"
      >
        <button
          type="button"
          class="properties-toggle"
          :aria-label="propertiesVisible ? t('collapseProperties') : t('expandProperties')"
          :title="propertiesVisible ? t('collapseProperties') : t('expandProperties')"
          @click="propertiesOpen = !propertiesOpen"
        >
          {{ propertiesVisible ? '›' : '‹' }}
        </button>
        <h2>{{ t('properties') }}</h2>
        <div v-if="!propertiesVisible" class="properties-rail">
          <button
            type="button"
            class="rail-action"
            :aria-label="t('commands')"
            :title="t('commands')"
            :disabled="!editing"
            @click="showCommands"
          >
            ⌘
          </button>
        </div>
        <template v-if="propertiesVisible && selected && definition">
          <div class="selected-preview">
            <SymbolPreview :code="selected.symbol" :state="selected.state" :catalog="catalog" />
          </div>
          <p class="selected-kind">
            {{ definition.name ?? t('symbols.' + selected.symbol) }}
          </p>
          <label
            >{{ t('name')
            }}<input
              :value="selected.label"
              :disabled="!editing"
              maxlength="100"
              @change="update({ label: ($event.target as HTMLInputElement).value })"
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
              <option v-for="state in SYMBOL_STATES" :key="state" :value="state">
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
          <EventBindingsEditor :node="selected" :editing="editing" :update="update" />
          <slot name="binding" :node="selected" :update="update" :editing="editing" />
          <div class="port-summary">
            <span>{{ t('ports') }}</span
            ><b>{{ definition.ports.map((port) => port.id).join(' · ') }}</b>
          </div>
          <div class="property-actions">
            <button type="button" :disabled="!editing" @click="duplicate"> {{ t('copy') }}</button
            ><button type="button" class="danger" :disabled="!editing" @click="remove">
              {{ t('remove') }}
            </button>
          </div>
          <button type="button" class="export-symbol" @click="exportSymbol">
            {{ t('exportSymbol') }}
          </button>
        </template>
        <template v-else-if="propertiesVisible && selectedShape">
          <EventBindingsEditor :node="selectedShape" :editing="editing" :update="updateShape" />
          <ShapeProperties :shape="selectedShape" :editing="editing" :t="t" @update="updateShape" />
          <slot name="binding" :node="selectedShape" :update="updateShape" :editing="editing" />
          <div class="property-actions">
            <button type="button" :disabled="!editing" @click="duplicate">
              {{ t('copy') }}
            </button>
            <button type="button" class="danger" :disabled="!editing" @click="remove">
              {{ t('remove') }}
            </button>
          </div>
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
        <div v-if="propertiesVisible" class="commands-entry">
          <button type="button" :disabled="!editing" @click="showCommands">
            {{ t('commands') }} <span aria-hidden="true">↗</span>
          </button>
        </div>
      </aside>
    </div>
    <div
      v-if="managed && !editing && runtimePoints.length"
      class="runtime-readings"
      role="status"
      :aria-label="t('livePoints')"
    >
      <span
        v-for="node in runtimePoints"
        :key="node.id"
        :data-point-node="node.id"
        :data-quality="readings?.[node.id]?.status ?? 'missing'"
        :data-highlight="highlightNode === node.id ? 'true' : undefined"
      >
        <b>{{ 'label' in node ? node.label || node.id : node.id }}</b> ·
        {{
          readings?.[node.id]?.status === 'good'
            ? readings?.[node.id]?.text
            : t('runtime.' + (readings?.[node.id]?.status ?? 'missing'))
        }}
        <i
          v-if="typeof readings?.[node.id]?.fillFraction === 'number'"
          class="runtime-range"
          :data-fill="readings?.[node.id]?.fillFraction"
          >{{ readings?.[node.id]?.rangeMin }}~{{ readings?.[node.id]?.rangeMax }}</i
        >
      </span>
    </div>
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
