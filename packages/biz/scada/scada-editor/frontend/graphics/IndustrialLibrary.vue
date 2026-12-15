<script setup lang="ts">
import CanvasAgentTools from '@scada-agent/graphics/agent/CanvasAgentTools.vue'
import DataConnections from '@scada-fbd/graphics/fbd/DataConnections.vue'
import { FBD_PLUGIN } from '@scada-fbd/graphics/fbd/plugin.mjs'
import { dataflowPresentation } from '@scada-fbd/graphics/fbd/presentation.mjs'
import { useDataflow } from '@scada-fbd/graphics/fbd/useDataflow.ts'
import { resolveDocumentActions } from '@scada-kernel/graphics/events.mjs'
import type { ShapeInput } from '@scada-kernel/graphics/input.mjs'
import type { PaletteEntry, PaletteGroup } from '@scada-kernel/graphics/palette.d.mts'
import type { FormValuesByNode } from '@scada-kernel/graphics/runtime-state.d.mts'
import { matchesVisibleWhen } from '@scada-kernel/graphics/runtime-state.mjs'
import type { DrawingReading } from '@scada-kernel/graphics/runtime.mjs'
import { boundRuntimePoints } from '@scada-kernel/graphics/runtime.mjs'
import {
    DrawingError,
    nodeSymbol,
    SHAPE_KINDS,
    validateScene,
    type DrawingNode,
    type DrawingScene,
    type ShapeKind
} from '@scada-kernel/graphics/scene.mjs'
import { defaultSymbolLabel } from '@scada-kernel/graphics/symbol-label.mjs'
import { categoryLabel as dictionaryCategoryLabel } from '@scada-kernel/graphics/symbol-taxonomy.mjs'
import type { IndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import type { ScadaAction } from '@scada-kernel/types/scada.ts'
import { ScadaHostApiService } from '@scada-host/api/scadaApi'
import { DRAWING_ACTION_HOST } from '@scada-host/workspace/action-host.ts'
import { findSymbol, validateSymbolDefinition, type SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import { CANVAS_EVENT_TYPES } from '@zjarlin/canvas-kernel/events/event-map'
import { normalizeSymbolConfig } from '@zjarlin/canvas-kernel/plugin/config'
import { industrialSymbolsPlugin } from '@zjarlin/canvas-kernel/plugin/industrial-symbols'
import {
    acquirePlugins,
    registeredSymbolCodes,
    resolveEvents,
    resolveProperties,
    resolveSlots,
    resolveSymbol,
    subscribeRegistry
} from '@zjarlin/canvas-kernel/plugin/registry'
import type {
    CanvasPlugin,
    EventPayload,
    NodeDataRequest,
    PropertyContribution
} from '@zjarlin/canvas-kernel/plugin/types'
import { templateProperties } from '@zjarlin/canvas-kernel/template/symbol-runtime'
import type { ScadaResource } from '@zjarlin/scada-evaluator/assets.mjs'
import {
    computed,
    nextTick,
    onBeforeUnmount,
    onUnmounted,
    ref,
    shallowRef,
    toRaw,
    watch,
    type Component
} from 'vue'
import { ElButton, ElDialog } from 'element-plus'
import { useI18n } from 'vue-i18n'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import CanvasNavigation from './CanvasNavigation.vue'
import DrawingCanvas from './DrawingCanvas.vue'
import DrawingStatusBar from './DrawingStatusBar.vue'
import DrawingToolbar from './DrawingToolbar.vue'
import FloatingPropertyForm from './FloatingPropertyForm.vue'
import PanelRail from './PanelRail.vue'
import RuntimeReadings from './RuntimeReadings.vue'
import SelectionInspector from './SelectionInspector.vue'
import SymbolToolbar from './SymbolToolbar.vue'
import CompositionSaveDialog from './composition/CompositionSaveDialog.vue'
import { compositionMessages } from './composition/messages.ts'
import ConnectionBatchDialog from './connections/ConnectionBatchDialog.vue'
import { graphicsMessages } from './messages.ts'
import type { ScadaAssetChoice } from './types.ts'
import { useDrawingInteractionEvents } from './useDrawingInteractionEvents.ts'
import { useDrawingWorkspace } from './useDrawingWorkspace.ts'

const props = withDefaults(
    defineProps<{
        plugins?: CanvasPlugin[]
        catalog?: SymbolDefinition[]
        document?: DrawingScene
        /** 宿主画面的稳定标识；透传给图元私有 Storage 隔离。 */
        documentKey?: string | number
        managed?: boolean
        mode?: 'edit' | 'run'
        saving?: boolean
        readings?: Record<string, DrawingReading>
        /** 高亮图元（如告警定位）：只影响展示，不写入文档、不改变编辑状态。 */
        highlightNode?: string
        /** 宿主注入的页面数据，按节点 ID 提供；页面控件只读消费。 */
        pageData?: Record<string, Record<string, unknown>>
        /** 调色板初始分类：进入时直接落到指定分类，省去手工筛选。 */
        initialCategory?: string
        /**
         * 工作区布局。auto（默认）沿用 initialCategory 推断，保持既有调用方行为；
         * cad 强制 IDE/CAD 布局（画布吃满、浮动表单），standard 展开工具栏。
         */
        layout?: 'auto' | 'standard' | 'cad'
        /** 宿主已给面板确定高度时置为 true：不再用 100vh 计算，避免在后台布局里溢出。 */
        fill?: boolean
        /** 画面运行态状态表：事件 SET_STATE 写入，图元的显示条件读它。 */
        runtimeState?: Record<string, boolean | number | string | null>
        /**
         * 运行态表单快照（按图元 id）：显示条件写 `source: 'form'` 时读它。
         * 只从宿主传入，画布不持有表单仓库本身。
         */
        formValues?: FormValuesByNode
        /** 宿主连接状态：只用于状态栏，不参与画布渲染。 */
        connected?: boolean
        /** 启动画面名称：状态栏可点击进入启动画面设置。 */
        startupViewName?: string
        /** 接口资产：事件 HTTP 动作可从 Postman 式配方里选择。 */
        apiAssets?: ScadaAssetChoice[]
        /** 画面资产：切换画面动作的下拉候选（当前租户的 SCREEN）。 */
        screens?: ScadaAssetChoice[]
        /** 流程资产：运行流程动作的下拉候选（当前租户的 FLOW）。 */
        flows?: ScadaAssetChoice[]
        /** 脚本资产：运行脚本动作的下拉候选（当前租户的 SCRIPT）。 */
        scripts?: ScadaAssetChoice[]
        /** 画面当前的 3D 场景：可能含尚未保存的修改。 */
        industrialScene?: IndustrialScene
        /**
         * 最近一次保存/回填的 3D 快照：用于区分「当前预览」与「已保存」。
         * `null` 表示宿主明确知道当前画面还没有已保存的 3D；`undefined` 表示
         * 宿主没有这条信息（独立图元工坊），此时沿用 `industrialScene`。
         */
        savedIndustrialScene?: IndustrialScene | null
        /** 画面已保存的「图元 → 设备族」覆盖项（只含与默认不同的项）。 */
        industrialMapping?: Record<string, string>
        /** 组件图元的整层渲染偏好：`dom` 强制 DOM，`auto` 保留表单安全边界。 */
        componentRenderer?: 'auto' | 'dom'
        /** 画面视图：2D 画布或 3D 工艺场景。3D 时画布实例保留，但隐藏它的顶栏动作。 */
        sceneView?: '2d' | '3d'
    }>(),
    {
        catalog: () => [],
        highlightNode: '',
        pageData: () => ({}),
        initialCategory: '',
        layout: 'auto',
        fill: false,
        runtimeState: () => ({}),
        formValues: () => ({}),
        connected: true,
        startupViewName: '',
        apiAssets: () => [],
        screens: () => [],
        flows: () => [],
        scripts: () => [],
        componentRenderer: 'auto',
        sceneView: '2d'
    }
)
const drawingActionHost = useService(DRAWING_ACTION_HOST, { optional: true })
const api = useService(ScadaHostApiService)
const emit = defineEmits<{
    assets: [assets: ScadaResource[]]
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
    /**
     * 3D 预览产生了新场景。宿主随图纸一起保存；不冒泡「清空」，
     * 因为 2D 编辑不该把已保存的 3D 场景连带删掉。
     */
    'industrial-scene': [scene: IndustrialScene]
    /** 图元 → 设备族映射变更：宿主随画面一起保存。 */
    'industrial-mapping': [mapping: Record<string, string>]
}>()
const { t, te } = useI18n({
    useScope: 'local', messages: {
        'zh-CN': { ...graphicsMessages['zh-CN'], composition: compositionMessages['zh-CN'] },
        en: { ...graphicsMessages.en, composition: compositionMessages.en },
        'en-US': { ...graphicsMessages['en-US'], composition: compositionMessages.en }
    }
})
const compositionDialog = ref<InstanceType<typeof CompositionSaveDialog>>()
const savedSymbols = shallowRef<SymbolDefinition[]>([])
// 校验结果按「图元 + 修订」缓存：复合图元的定义内联子图元快照（单个可达数 MB），
// 每存一次都全量重校验整库会让主线程卡住几百毫秒，而绝大多数图元本次并没有变。
const validatedSymbols = new Map<string, { revision: string; symbol: SymbolDefinition }>()
watch(() => props.catalog, () => {
    savedSymbols.value = []
    validatedSymbols.clear()
})
function symbolDefinition(asset: ScadaResource): SymbolDefinition {
    const cached = validatedSymbols.get(asset.id)
    if (cached && cached.revision === asset.revision) return cached.symbol
    const symbol = validateSymbolDefinition({
        ...asset.content,
        code: asset.code,
        name: asset.name,
        assetVersion: { id: asset.id, revision: Number(asset.revision) }
    })
    validatedSymbols.set(asset.id, { revision: asset.revision, symbol })
    return symbol
}
function compositionSaved(assets: ScadaResource[]) {
    savedSymbols.value = assets.filter(asset => asset.kind === 'SYMBOL' && asset.content.industrialSymbol === undefined).map(symbolDefinition)
    emit('assets', assets)
}
/**
 * CAD 分步表单识别出的新图元：按 code 对比全局目录，只写缺失或内容变化的项。
 *
 * 内置图元（不带 `custom_` 前缀）不可写，这里直接跳过；写入后把整份图元清单
 * 回填 `savedSymbols`，`applyDocument` 的 `validateScene` 才能立即认出新 code。
 */
async function saveCadSymbols(definitions: SymbolDefinition[]): Promise<SymbolDefinition[]> {
    const writable = definitions.filter((definition) => definition.code.startsWith('custom_'))
    if (!writable.length) return []
    let assets = await api.getGlobalSymbols()
    for (const definition of writable) {
        const current = assets.find((asset) => asset.code === definition.code)
        if (current?.content.industrialSymbol) { throw new Error(`3D: ${definition.code}`) }
        const content = symbolContent(definition)
        if (current && sameSymbolContent(current.content, content)) continue
        assets = await api.saveGlobalSymbol({
            ...(current ? { id: current.id } : {}),
            expectedRevision: current?.revision ?? '0',
            code: definition.code,
            name: definition.name ?? definition.code,
            kind: 'SYMBOL',
            content
        })
    }
    savedSymbols.value = assets.filter((asset) => asset.kind === 'SYMBOL' && asset.content.industrialSymbol === undefined).map(symbolDefinition)
    emit('assets', assets)
    return savedSymbols.value.filter((symbol) => writable.some((definition) => definition.code === symbol.code))
}
function symbolContent(definition: SymbolDefinition): Record<string, unknown> {
    const content = { ...definition } as Record<string, unknown>
    delete content.code
    delete content.name
    delete content.assetVersion
    delete content.component
    return content
}
function sameSymbolContent(left: Record<string, unknown>, right: Record<string, unknown>): boolean {
    const keys = ['category', 'width', 'height', 'parts', 'ports', 'signals', 'equipmentType'] as const
    return keys.every((key) => JSON.stringify(left[key]) === JSON.stringify(right[key]))
}
function recognizeCad(input: Record<string, unknown>): Promise<Record<string, unknown>> {
    return api.agentStructuredOutput({ agentCode: 'cadRecognition', input })
}
const registryVersion = ref(0)
const unsubscribe = subscribeRegistry(() => registryVersion.value++)
let releasePlugins: (() => void) | undefined
const knownSymbols = new Map<string, SymbolDefinition>()
// 工业图元也是插件（属性/事件贡献在插件里，几何在数据库里）：
// catalog 就是宿主按 DB 资产注入的图元定义，换租户/换图库时要先释放再重新装配。
watch(
    () => [props.plugins, props.catalog] as [CanvasPlugin[] | undefined, SymbolDefinition[]],
    ([plugins, catalog]) => {
        releasePlugins?.()
        const industrial = industrialSymbolsPlugin(catalog)
        releasePlugins = acquirePlugins([
            ...(industrial ? [industrial] : []),
            FBD_PLUGIN,
            ...(plugins ?? []).map(toRaw)
        ])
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
        [...props.catalog, ...savedSymbols.value].map((symbol): [string, SymbolDefinition] => [symbol.code, symbol])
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
        const { component: _implementation, template, ...rest } = symbol
        const definition: SymbolDefinition = {
            ...rest,
            code,
            signals: [],
            ...(template ? { template: { ...template, parameters: template.parameters ?? [] } } : {})
        }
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
    applyDocument,
    markSaved,
    run,
    setBackground,
    add,
    update,
    select,
    toggleConnect,
    connectMany,
    remove,
    duplicate,
    undo,
    redo,
    save,
    open,
    exportSvg,
    exportSymbol
} = useDrawingWorkspace(t, () => catalog.value, props.managed, te)
const connectionBatch = ref<'add' | 'remove'>()
watch(editing, (enabled) => {
    if (!enabled) {
        connectionBatch.value = undefined
    }
})

function openConnectionBatch(action: 'add' | 'remove') {
    connecting.value = false
    sourceId.value = ''
    error.value = ''
    connectionBatch.value = action
}

function disconnectMany(ids: string[]) {
    return run([{ op: 'disconnect', ids }])
}

const interactions = useDrawingInteractionEvents({
    active: () => !editing.value,
    scene: () => scene.value,
    dispatch: (type, nodeId, value) => dispatchEvent({ type, nodeId, value })
})
watch(
    () => props.document,
    (document) => {
        connectionBatch.value = undefined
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

const dataConnectionsOpen = ref(false)
const dataflow = useDataflow(scene, () => props.readings)
const baseDisplayScene = computed<DrawingScene>(() =>
    editing.value || !props.managed
        ? scene.value
        : {
            ...scene.value,
            shapes: (scene.value.shapes ?? []).map((shape) => {
                // 显示条件与点位绑定无关：事件写入状态就能隐藏任意图元/形状。
                const conditionHidden = !matchesVisibleWhen(
                    shape.visibleWhen,
                    props.runtimeState,
                    props.formValues
                )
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
                                    ? reading.text ?? ''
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
                // 数据连线的目标由计算投影负责，避免先拼入“未绑定”再覆盖计算结果。
                if (scene.value.connections.some((line) => line.kind === 'data' && line.to.node === node.id)) {
                    return node
                }
                const reading = props.readings?.[node.id]
                // 读数可能只有状态没有文本（未格式化或取值失败），缺文本时不要拼出 "undefined"。
                const text =
                    reading?.status === 'good'
                        ? reading.text ?? ''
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
                    ...(matchesVisibleWhen(node.visibleWhen, props.runtimeState, props.formValues)
                        ? {}
                        : { runtimeHidden: true }),
                    state: reading?.state ?? 'offline',
                    // 接口取值脚本产出的派生变量：随节点一起交给模板/HTML 求值。
                    ...(reading?.variables ? { variables: reading.variables } : {}),
                    // 图表图元要整段数据；模板图元只接受 JSON 标量，避免出现 [object Object]。
                    ...(nodeSymbol(node, catalog.value).chart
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
const displayScene = computed(() => {
    if (editing.value) return baseDisplayScene.value
    const projected = dataflowPresentation(baseDisplayScene.value, dataflow.result.value, (status) => t('runtime.' + status))
    return { ...projected, nodes: projected.nodes.map(node => {
        if (node.symbol !== 'button-submit') return node
        const key = String(node.config?.modelStateKey ?? '')
        const value = key ? props.runtimeState[key] : node.value
        if (!key && value == null) return node
        return { ...node, config: { ...node.config, submitted: value === true || value === 1 || value === 'true' } }
    }) }
})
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
// 画布始终吃满剩余空间，表单不占布局列。
const cadLayout = computed(
    () => props.layout === 'cad' || (props.layout !== 'standard' && Boolean(props.initialCategory))
)
const paletteOpen = ref(true)
// 自动适配只分两种情况：
//   - 设计态（编辑）：铺满可视区（cover），页面四周的舞台留白不浪费，需要整页检查时仍可点「适应画布」；
//   - 运行态（首屏驾驶舱、发布页、移动端首页）：**整页可见**（contain）。
// 运行态沿用 cover 会把竖版画面（如 1080×1920 驾驶舱）按长边放大后裁掉大半，
// 屏幕上只剩标题条和第一行卡片 —— 「首页显示不全」的实际症状就是这样。
// 运行态的画布是给别人看的业务画面，不能要求他去点「适应画布」才看得见底部。
// 底图画面是「一张图纸」，不是自适应页面：编辑态也整页可见。沿用 cover 会按
// 长边放大后从左上裁掉标题栏和半张图 —— 用户看到的是「导入后只有局部」，会以为
// 又一次导入失败。普通页面继续 cover，舞台留白不浪费。
const canvasFitMode = computed<'cover' | 'contain'>(() =>
    props.managed && editing.value && !displayScene.value.backgroundImage ? 'cover' : 'contain'
)
// 选择、删除与模式切换共同决定浮动表单生命周期，不占用画布网格列。
const propertiesOpen = ref(false)
const propertiesVisible = computed(
    () => editing.value && propertiesOpen.value && Boolean(selected.value || selectedShape.value)
)
/**
 * 从调色板放下图元时不要顺手弹属性面板。
 *
 * 面板是浮层，正好压在画布右半边：整页级图元（1400×840 的左树右表）落进去，
 * 看上去就是「放了一颗，但只露出左边一条」。作者这一刻要看的是**它放下来了没有**，
 * 而不是立刻改它的名称。单击画布上已有对象（`openNode`）仍照常弹面板。
 */
let suppressInspectorOnce = false
watch(
    [() => selected.value?.id ?? selectedShape.value?.id, editing],
    ([id, isEditing]) => {
        if (suppressInspectorOnce) {
            suppressInspectorOnce = false
            propertiesOpen.value = false
            return
        }
        propertiesOpen.value = Boolean(id && isEditing)
    },
    { immediate: true }
)
function addFromPalette(code: string) {
    suppressInspectorOnce = true
    add(code)
}
function openNode(id: string) {
    if (!id || !editing.value || connecting.value) return
    if (selectedId.value !== id) select(id)
    propertiesOpen.value = true
}
const inputFile = ref<HTMLInputElement>()
// 指令框用 el-dialog（v-model 控制显隐）：原生 `<dialog>.showModal()` 与组件库的
// 遮罩、焦点陷阱、Esc 关闭各有一套，混着重叠会出两层遮罩。
const commandOpen = ref(false)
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
    selected.value ? nodeSymbol(selected.value, catalog.value) : undefined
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

/**
 * 属性写回。值由面板控件按类型给全（数字是 number、开关是 boolean、JSON 是原文），
 * 这里只做「原文 → 配置值」的最后一步校验，不再从 DOM 事件里反推控件类型。
 */
function setProperty(property: PropertyContribution, raw: unknown) {
    if (!selected.value || !editing.value) return
    let value: unknown = raw
    if (property.kind === 'json') {
        // JSON 属性在面板里是文本：解析失败原样留在框里，只把错误报到面板，不写坏配置。
        try {
            value = JSON.parse(String(raw ?? ''))
        } catch {
            error.value = property.label + '：' + t('errors.invalidJson')
            return
        }
    } else if (property.kind === 'number') {
        // 空串/非法字符经 Number 会变 NaN，写进配置后校验通不过，直接忽略这次输入。
        const text = String(raw ?? '').trim()
        if (text === '' || !Number.isFinite(Number(text))) return
        value = Number(text)
    }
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
            state: props.managed ? reading?.state ?? 'offline' : node.state,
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

/** 当前选中的是符号图元还是基本形状：字段补丁走同一个入口，上层不再分支。 */
function applyPatch(patch: Record<string, unknown>) {
    if (!editing.value) return
    if (selectedShape.value) {
        updateShape(patch)
        return
    }
    if (selected.value) {
        update(patch)
    }
}

/**
 * 铺满画布：把选中图元的几何一次算清——左上角归零 + 等比缩放（留边而不是裁切）。
 * 缩放倍数受 scene 校验上限 8 约束；图元定义本身太小就只能留边，
 * 因此属性面板同时提示「先放大图元定义尺寸」，不让用户以为是按钮失效。
 */
function fillCanvas() {
    if (!editing.value) return
    const symbol = definition.value
    if (!selected.value || !symbol) return
    const scale = Math.min(scene.value.width / symbol.width, scene.value.height / symbol.height)
    update({ x: 0, y: 0, scale: Math.round(Math.min(8, Math.max(0.25, scale)) * 1e4) / 1e4 })
}

/** 装饰同时挂在两类对象上，因此单独一个入口，避免工具条与属性面板各写一遍。 */
function applyDecoration(decoration: DrawingNode['decoration']) {
    applyPatch({ decoration })
}

const selectionLabel = computed(
    () =>
        selected.value?.label ??
        (selectedShape.value ? t('shapes.' + selectedShape.value.kind) : t('properties'))
)

/** 顶部入口和表单内导航共享当前页签，重复点击同一入口仍能切回。 */
const inspectorTab = ref('basic')
function openProperties(tab: string) {
    inspectorTab.value = tab
    propertiesOpen.value = true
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
    // 本包的 local 词条优先（带 en），其余分类键交给 kernel 的同一份词典：
    // `page` / `fbd` / 中文键（库里那条 `页面`）在调色板与图元工坊里必须同名。
    if (te('categories.' + value)) return t('categories.' + value)
    return dictionaryCategoryLabel(value)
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
    // 拖放同样不弹属性面板：面板浮在落点旁边，会盖住刚放下的那颗。
    suppressInspectorOnce = true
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
    commandOpen.value = true
}

function applyCommands() {
    try {
        if (run(JSON.parse(commandText.value))) {
            commandOpen.value = false
        }
    } catch {
        error.value = t('errors.invalidJson')
    }
}

function keydown(event: KeyboardEvent) {
    const target = event.target as HTMLElement
    if (!editing.value || props.sceneView === '3d') {
        return
    }
    // Esc 是全局取消：焦点停在工具条按钮上也要能结束连线，
    // 否则用键盘点过「连线」后再也退不出来；输入框/弹窗里的 Esc 仍归控件自己。
    if (
        event.key === 'Escape' &&
        !target.closest('input, textarea, select, dialog, [contenteditable]')
    ) {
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
</script>

<template>
    <section class="industrial-library" :class="{ managed, 'runtime-mode': managed && !editing, 'is-fill': fill }"
        tabindex="0" :aria-label="t('title')" @keydown="keydown">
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
                <ElButton size="small" @click="inputFile?.click()">{{ t('open') }}</ElButton>
                <ElButton size="small" @click="exportSvg">{{ t('exportSvg') }}</ElButton>
                <ElButton size="small" @click="save">{{ t('save') }}</ElButton>
            </div>
        </header>
        <div v-if="error" class="drawing-error" role="alert">
            <span>{{ t('errorTitle') }} · {{ error }}</span>
            <ElButton text size="small" :aria-label="t('close')" :title="t('close')" @click="error = ''">×</ElButton>
        </div>
        <div v-if="dataflow.error.value" class="drawing-error" role="alert">{{ te(dataflow.error.value) ?
            t(dataflow.error.value) : dataflow.error.value }}</div>
        <Teleport v-if="editing && sceneView === '2d'" :to="drawingActionHost ?? 'body'" :disabled="!drawingActionHost">
            <CanvasAgentTools :scene="scene" :catalog="catalog" :selected-id="selectedId"
                :apply-document="applyDocument"
                :saved-scene="props.savedIndustrialScene === null ? undefined : (props.savedIndustrialScene ?? props.industrialScene)"
                :saved-mapping="props.industrialMapping" :save-symbols="saveCadSymbols"
                :recognize="recognizeCad" @scene="emit('industrial-scene', $event)"
                @mapping="emit('industrial-mapping', $event)" />
        </Teleport>
        <div class="drawing-workspace" :class="{
            'palette-collapsed': cadLayout && !paletteOpen,
            'cad-layout': cadLayout,
            'selection-open': Boolean(editing && (selected || selectedShape))
        }">
            <aside v-if="editing || !managed" class="symbol-palette"
                :class="{ 'is-collapsed': cadLayout && !paletteOpen }">
                <template v-if="paletteOpen || !cadLayout">
                    <SymbolToolbar :groups="categoryGroups" :catalog="catalog" :total="catalog.length"
                        :active-category="category" :filter="filter" :summary="activeCategorySummary"
                        :all-categories="categories" :editing="editing" :collapsible="cadLayout"
                        @update:filter="filter = $event" @select="selectCategory" @add="addFromPalette"
                        @drag="drag"
                        @collapse="paletteOpen = false" />
                    <component v-for="component in contributions.leftPanel" :key="slotComponentKey(component)"
                        :is="component" :scene="scene" :editing="editing" />
                </template>
                <PanelRail v-else-if="cadLayout" class="palette-rail" horizontal :expand-label="t('expandPalette')"
                    :summary="collapsedSummary" @expand="paletteOpen = true" />
            </aside>
            <main class="drawing-main">
                <Teleport v-if="editing && sceneView === '2d'" :to="drawingActionHost ?? 'body'" :disabled="!drawingActionHost">
                    <div class="composition-actions">
                        <ElButton size="small" :disabled="!selectedId" @click="compositionDialog?.open(false)">
                            {{ t('composition.selection') }}
                        </ElButton>
                        <ElButton size="small" :disabled="!scene.nodes.length && !scene.shapes?.length"
                            @click="compositionDialog?.open(true)">
                            {{ t('composition.all') }}
                        </ElButton>
                    </div>
                </Teleport>
                <CompositionSaveDialog ref="compositionDialog" :scene="scene" :catalog="catalog"
                    :selected-id="selectedId" @saved="compositionSaved" />
                <DrawingToolbar v-if="!managed || editing" :managed="Boolean(managed)" :editing="editing"
                    :can-undo="Boolean(past.length)" :can-redo="Boolean(future.length)" :connecting="connecting"
                    :can-copy="Boolean(selected || selectedShape)" :can-remove="Boolean(selected || selectedShape)"
                    :scene="scene" :selected-id="selectedId" :contributions="contributions.toolbar" :compact="cadLayout"
                    :property-tab="inspectorTab" :properties-open="propertiesVisible" @open-properties="openProperties"
                    @edit="changeMode('edit')" @preview="preview" @undo="undo" @redo="redo" @connect="toggleConnect"
                    @batch-connect="openConnectionBatch('add')" @batch-disconnect="openConnectionBatch('remove')"
                    @data-connections="dataConnectionsOpen = !dataConnectionsOpen" @duplicate="duplicate"
                    @remove="remove" @fit="canvas?.fit()" @zoom-in="canvas?.zoom(1.25)" @zoom-out="canvas?.zoom(0.8)"
                    @commands="showCommands" @add-shape="addShape" @background="setBackground" />
                <div v-if="(!managed || editing) && canvasHint && !hintDismissed" class="canvas-hintbar" role="status">
                    <span class="hint-dot" aria-hidden="true" />
                    <span class="hint-text">{{ canvasHint }}</span>
                    <ElButton class="hint-close" text size="small" :aria-label="t('close')" :title="t('close')"
                        @click="hintDismissed = true">
                        ×
                    </ElButton>
                </div>
                <div class="canvas-stage" @dragover.prevent @drop.prevent="drop">
                    <DrawingCanvas ref="canvas" :scene="displayScene" :document-key="documentKey"
                        :selected-id="selectedId" :editing="editing" :label="t('title')" :catalog="catalog"
                        :highlight-node="highlightNode" :show-fill="!editing" :page-data="pageData"
                        :form-values="formValues" :readings="readings" :fit-mode="canvasFitMode"
                        :component-renderer="componentRenderer" @event="dispatchEvent"
                        @select="select" @open="openNode" @change="run" @request="emit('request', $event)" />
                    <div v-if="!scene.nodes.length && !scene.shapes?.length && !scene.backgroundImage" class="canvas-empty">
                        {{ t('emptyHint') }}
                    </div>
                    <FloatingPropertyForm v-if="editing && dataConnectionsOpen" :title="t('dataConnections')"
                        :close-label="t('close')" :move-label="t('capabilities.moveForm')"
                        @close="dataConnectionsOpen = false">
                        <DataConnections :scene="scene" :result="dataflow.result.value" :apply="run" />
                    </FloatingPropertyForm>
                    <FloatingPropertyForm v-if="propertiesVisible && !dataConnectionsOpen" class="object-properties"
                        :title="selectionLabel" :close-label="t('close')" :move-label="t('capabilities.moveForm')"
                        @close="propertiesOpen = false">
                        <SelectionInspector :key="(selectedShape?.id ?? selected?.id ?? '') + ':inspector'"
                            :node="selected" :shape="selectedShape" :definition="definition" :properties="properties"
                            :editing="editing" :api-assets="apiAssets" :screens="screens" :flows="flows"
                            :scripts="scripts" :inspector-components="contributions.inspector"
                            :symbol-label="symbolLabel" :initial-tab="inspectorTab" @select-tab="inspectorTab = $event"
                            @update="update" @update-shape="updateShape" @decoration="applyDecoration"
                            @set-list-property="setListProperty" @set-property="setProperty" @fill-canvas="fillCanvas"
                            @export-symbol="exportSymbol">
                            <template v-if="$slots.binding" #binding="slotProps">
                                <slot name="binding" v-bind="slotProps" />
                            </template>
                        </SelectionInspector>
                        <component v-for="component in contributions.rightPanel" :key="slotComponentKey(component)"
                            :is="component" :scene="scene" :node="selected" :editing="editing" />
                    </FloatingPropertyForm>
                    <CanvasNavigation v-if="managed && !editing" :zoom-out-label="t('zoomOut')"
                        :zoom-in-label="t('zoomIn')" :fit-label="t('fit')" :show-fit="Boolean(managed) && !editing"
                        @zoom-out="canvas?.zoom(0.8)" @zoom-in="canvas?.zoom(1.25)" @fit="canvas?.fit()" />
                </div>
                <DrawingStatusBar v-if="!managed || editing" :object-count="objectCount"
                    :connection-count="connectionCount" :connected="connected" :editing="editing"
                    :startup-view-name="startupViewName" @startup="emit('startup')" />
            </main>
        </div>
        <RuntimeReadings v-if="managed && !editing && runtimePoints.length" :points="runtimePoints" :readings="readings"
            :highlight-node="highlightNode" />
        <ConnectionBatchDialog v-if="editing && connectionBatch" :action="connectionBatch" :scene="scene"
            :catalog="catalog" :selected-id="selectedId" :error="error" :add="connectMany" :remove="disconnectMany"
            @closed="connectionBatch = undefined" />
        <ElDialog v-model="commandOpen" class="command-dialog" :title="t('commands')"
            :aria-label="t('commands')" width="min(640px, 90vw)" append-to-body>
            <p>{{ t('commandsHint') }}</p>
            <ElInput v-model="commandText" type="textarea" :rows="14" resize="vertical" spellcheck="false"
                :aria-label="t('commands')" :class="{ 'is-invalid': Boolean(error) }" />
            <p v-if="error" class="command-error" role="alert">{{ error }}</p>
            <template #footer>
                <ElButton @click="commandOpen = false">{{ t('cancel') }}</ElButton>
                <ElButton type="primary" @click="applyCommands">{{ t('apply') }}</ElButton>
            </template>
        </ElDialog>
    </section>
</template>

<style src="./workbench.css" scoped />
<!-- 主题令牌是非 scoped 的全局契约：:root 深色基线 + .light 白天皮肤。 -->
<style src="@scada-widgets/graphics/scada-theme.css" />
