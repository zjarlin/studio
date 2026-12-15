<script setup lang="ts">
import { identifierOptions } from '@scada-editor/graphics/identifier-options'
import IndustrialLibrary from '@scada-editor/graphics/IndustrialLibrary.vue'
import { useDrawingRuntimeEvents } from '@scada-editor/graphics/useDrawingRuntimeEvents.ts'
import { useI18n } from '@scada-host/host/i18n.ts'
import { runApiLogic } from '@scada-host/project-assets/api-logic.ts'
import { ScadaProjectApiService, disposeApiPolling, type ApiBindings, type ApiNodeValue } from '@scada-host/project-assets/api-polling.ts'
import { scadaClient, type ScadaResource, type VariableReading } from '@scada-host/workspace/desktop.ts'
import {
    ASSET_LIMIT_BYTES,
    drawingContentKind,
    type DrawingContentKind,
    measureContent,
    withDrawingContent
} from '@scada-host/workspace/screen-content.mjs'
import type { ScadaViewState } from '@scada-host/workspace/view-store.ts'
import {
    normalizeShapeInputValue,
    type ShapeInput
} from '@scada-kernel/graphics/input.mjs'
import type { FormValuesByNode } from '@scada-kernel/graphics/runtime-state.d.mts'
import { createFormStore, createRuntimeState } from '@scada-kernel/graphics/runtime-state.mjs'
import {
    drawingReadings,
    mergeEngineering,
    type DrawingObservation,
    type DrawingReading
} from '@scada-kernel/graphics/runtime.mjs'
import type { DrawingScene } from '@scada-kernel/graphics/scene.mjs'
import { fetchDataBindings, resourceFields } from '@scada-kernel/project-assets/data-binding.mjs'
import type { IndustrialScene } from '@scada-kernel/protocol/industrial-scene-dsl.mjs'
import type { ScadaAction } from '@scada-kernel/types/scada.ts'
import AssetChanges from '@scada-symbols/graphics/asset-history/AssetChanges.vue'
import AssetReferences from '@scada-symbols/graphics/asset-history/AssetReferences.vue'
import { mergeGlobalSymbols } from '@scada-symbols/graphics/symbol-library/global-symbols.ts'
import { PAGE_WIDGET_SYMBOLS, pageSourceOptions, isBuiltinPageSource, resolveColumns, resolveQueryFields } from '@scada-widgets/plugins/page-widgets/page-widgets.mjs'
import { EMBEDDED_SCREEN } from '@scada-widgets/plugins/page-widgets/embedded-screen.ts'
import { validateSymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { CanvasEventType } from '@zjarlin/canvas-kernel/events/event-map'
import type { CanvasPlugin, EventPayload, NodeDataRequest } from '@zjarlin/canvas-kernel/plugin/types'
import { bindScopedService, useService } from '@zjarlin/cordis-ext/frontend/vue'
import { useVisibilityPolling } from '@zjarlin/ui-foundation/vue/visibility-polling'
import { ElMessage, ElMessageBox } from 'element-plus'
import { defineAsyncComponent, h, computed, nextTick, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import {
    ScadaAssetService,
    ScadaPageDataService,
    ScadaRuntimeService,
    type AssetVersionView,
    type ScadaActionOutcome
} from '../../shared/index.ts'
import { SECURITY_SCOPES } from '../capabilities/security-scope/security-scope.mjs'
import { componentEvent } from '../published-pages/component-events.mjs'
import DrawingBindingDialog from './DrawingBindingDialog.vue'
import { collectLayoutChildren, layoutChildRequest } from './layoutWidgets'
import { SCREEN_ANCESTORS } from './screen-context.ts'
import { createPageDataStore, seedPageWidgets, toCanvasPageData } from './pageDataProvider'

// Three.js 与 3D 图元只在切到 3D 时加载，2D 画面不背这部分首屏体积。
const IndustrialWorkbench = defineAsyncComponent(
    () => import('@scada-3d/views/scada/text-to-3d/industrial/IndustrialWorkbench.vue')
)
const IndustrialViewport = defineAsyncComponent(
    () => import('@scada-3d/views/scada/text-to-3d/industrial/IndustrialViewport.vue')
)

// 图元动作仍由宿主执行，JVM 校验租户隔离和操作权限。
async function executePluginActions(actions: ScadaAction[]) {
    if (!running2d.value) { return }
    const context = {
        viewId: props.viewId,
        sequence: loadSequence,
        poll: pollSequence
    }
    try {
        for (const action of actions) {
            if (
                !running2d.value ||
                disposed ||
                loading.value ||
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
                await runtimeService.action({
                    type: action.type,
                    scriptCode: action.scriptCode,
                    value: action.value ?? null
                })
            } else if (action.type === 'RUN_FLOW' && action.flowKey) {
                await runtimeService.action({
                    type: action.type,
                    flowKey: action.flowKey,
                    value: action.value ?? null
                })
            } else if (action.type === 'OPEN_SCREEN' && action.screenKey) {
                emit('screen', action.screenKey)
                return
            } else if (action.type === 'HTTP_REQUEST') {
                if (!action.apiKey) {
                    await runtimeService.action({ type: action.type, target: action.target, value: action.value ?? null })
                    continue
                }
                const params = action.value ?? {}
                if (typeof params !== 'object' || Array.isArray(params)) throw new Error('接口参数必须是对象')
                const logic = action.expression?.trim() || apiAssets.value.find(api => api.code === action.apiKey)?.logic
                const ctx = logic ? JSON.parse(JSON.stringify({ viewId: props.viewId, state: drawingState.value,
                    forms: formValues.value, readings: readings.value })) : undefined
                const current = () => !disposed && running2d.value && props.viewId === context.viewId && loadSequence === context.sequence && pollSequence === context.poll
                const data = await projectApi.invokeSymbolApi(action.apiKey, params)
                if (!current()) return
                if (logic && !(data instanceof Blob)) {
                    const { variables } = await runApiLogic(logic, { data, body: JSON.stringify(data) ?? '', vars: { ...params, ctx } })
                    if (!current()) return
                    const patch = variables.state
                    if (patch !== undefined) {
                        if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('state 必须是画面状态键值表')
                        runtimeState.merge(patch as Parameters<typeof runtimeState.merge>[0])
                    }
                }
            } else if (['WRITE_DEVICE', 'SET_VARIABLE'].includes(action.type)) {
                await runtimeService.action({
                    type: action.type,
                    target: action.target,
                    value: action.value ?? null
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
    viewId: string
    mode: 'edit' | 'run'
    /** 发布页面直接提供不可变快照，不回读资产草稿。 */
    publishedState?: ScadaViewState
    plugins?: CanvasPlugin[]
    /** 告警定位后的图元高亮：只影响展示，不写入文档。 */
    highlightNode?: string
    /** 调色板初始分类：页面设计器直接聚焦「页面」控件。 */
    initialCategory?: string
    /** 宿主连接状态：透传到画布状态栏。 */
    connected?: boolean
    /** 启动画面名称：状态栏可点击进入启动画面设置。 */
    startupViewName?: string
    /** 宿主是否提供画面资产变更历史；没有时隐藏引用/版本入口。 */
    assetHistory?: boolean
    /** 是否支持按「设备 + 点位」绑定。 */
    deviceBinding?: boolean
    /** 组件图元的整层渲染偏好：`dom` 强制 DOM，`auto` 保留表单安全边界。 */
    componentRenderer?: 'auto' | 'dom'
    /** 工作台指定要编辑或运行的场景；未指定的发布页和嵌入画面仍使用 2D。 */
    sceneView?: '2d' | '3d'
}>()
const running2d = computed(() => props.mode === 'run' && props.sceneView !== '3d')
const running3d = computed(() => props.mode === 'run' && props.sceneView === '3d')
const { t } = useI18n()
const runtimeService = useService(ScadaRuntimeService)
const assetService = useService(ScadaAssetService)
const pageDataService = useService(ScadaPageDataService)
const projectApi = useService(ScadaProjectApiService)
// 页面控件数据提供者：把画布控件上抛的取数/动作请求转成真实接口调用。
const pageDataStore = createPageDataStore(pageDataService)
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
    sceneContent: [kind: DrawingContentKind]
    mode: [value: 'edit' | 'run']
    device: [id: string]
    restored: []
    screen: [key: string]
    request: [request: unknown]
    'component-event': [event: { nodeId: string; event: string; args: unknown[] }]
    startup: []
}>()

// 每个子画面拥有独立的运行器；引用链仅沿当前嵌套分支传递。
const ancestors = useService(SCREEN_ANCESTORS, { optional: true }) ?? (() => [])
const path = () => [...ancestors(), props.viewId]
bindScopedService(SCREEN_ANCESTORS, path)
const draftChild = defineAsyncComponent(() => import('./ProjectDrawing.vue'))
const releasedChild = defineAsyncComponent(() => import('../published-pages/PublishedPage.vue'))
bindScopedService(EMBEDDED_SCREEN, (child: { screen: string }) => {
    if (path().includes(child.screen)) return h('p', { role: 'alert' }, '子画面存在循环引用')
    if (props.publishedState) return h(releasedChild, { screen: child.screen, embedded: true })
    return h(draftChild, { viewId: child.screen, mode: 'run', plugins: props.plugins,
        onScreen: (key: string) => emit('screen', key), onRequest: (request: unknown) => emit('request', request),
        onComponentEvent: (event: { nodeId: string; event: string; args: unknown[] }) => emit('component-event', event) })
})

function dispatchEvent(type: CanvasEventType, nodeId: string, value?: unknown) {
    if (!running2d.value) { return }
    editor.value?.dispatch({ type, nodeId, value })
}

async function saveCurrent(): Promise<boolean> {
    try {
        const current = editor.value?.document()
        if (!current) {
            error.value = t('scada.drawingUnavailable')
            return false
        }
        return await save(current)
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        return false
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
/**
 * 分类维护面板关闭后刷新筛选栏的下拉。
 *
 * 走 `category` 请求而不是整画面 reload：只重取选项，不动当前查询条件、
 * 不重建画布，用户刚筛出来的列表不会被打回第一页。
 */
async function refreshFilterCategories() {
    const targets = [
        ...(document.value?.nodes ?? []),
        ...layoutChildren.value
    ].filter((node) => node.symbol === PAGE_WIDGET_SYMBOLS.filterBar)
    for (const node of targets) {
        await pageDataStore.handle({ nodeId: node.id, kind: 'category', params: {} })
    }
}

// `revision` 在下面声明：`defineExpose` 的对象字面量在 setup 执行到这里时就被求值，
// 直接写 `savedRevision: revision` 会撞上 TDZ（`Cannot access 'revision' before initialization`），
// 整个首页画面因此挂载失败。改为 getter，访问时才读，声明位置不必前置。
defineExpose({
    getSavedRevision: () => revision.value,
    get savedRevision() {
        return revision
    },
    dispatch: dispatchEvent,
    save: saveCurrent,
    openDrawingFile,
    downloadDrawing,
    exportDrawingSvg,
    refreshFilterCategories,
    // 运行态表单值的只读快照。宿主在画布外放「提交」按钮时不必再从 DOM 抓值，
    // 也能在排障时直接确认「仓库里到底有没有这份值」。
    runtimeFormValues: () => formValues.value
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
bindScopedService(identifierOptions, async (kind, source, nodeId) => {
    if (kind === 'nodes' || kind === 'tables') {
        return (draft.value?.nodes ?? []).filter(node => node.id !== nodeId &&
            (kind !== 'tables' || node.symbol === PAGE_WIDGET_SYMBOLS.assetTable))
            .map(node => ({ value: node.id, label: node.label || node.id }))
    }
    if (kind === 'resources') {
        const options = pageSourceOptions()
        const resources = await runtimeService.resources()
        return [...options, ...resources.map(item => ({ value: item.code, label: item.label }))]
    }
    const fields = isBuiltinPageSource(source) ? [...resolveColumns(source), ...resolveQueryFields(source)]
        : resourceFields(await runtimeService.resourceMetadata(source))
    return fields.map((item: { key: string; label: string }) => ({ value: item.key, label: item.label }))
})
/**
 * 画面随图纸一起保存的 3D 场景，界面上可配置（图元→设备族映射、CAD 覆盖、自然语言生成），
 * 也可由页面助手（`convert_drawing_to_3d` / `preview_industrial_scene`）产出。
 * 与图纸同源但不同文档：保存时作为 `industrialScene` 一并提交，读取时回填。
 */
const industrialScene = shallowRef<IndustrialScene>()
/** 存下来时的那一份，用于判断是否有未保存的 3D 修改。 */
const savedIndustrialScene = shallowRef<IndustrialScene>()
/**
 * 「图元 → 设备族」的覆盖项：2D→3D 是语义映射，映射本身也是画面配置的一部分，
 * 要能配、能存、下次打开还在。只存与默认值不同的项。
 */
const industrialMapping = shallowRef<Record<string, string>>({})
const savedIndustrialMapping = shallowRef<Record<string, string>>({})
const industrialDirty = computed(
    () =>
        JSON.stringify(industrialScene.value) !== JSON.stringify(savedIndustrialScene.value) ||
        JSON.stringify(normalizeMapping(industrialMapping.value)) !==
        JSON.stringify(normalizeMapping(savedIndustrialMapping.value))
)
/** 空映射与「没配过」等价：不因为多了一个 `{}` 就认为有改动。 */
function normalizeMapping(value: Record<string, string> | undefined): Record<string, string> {
    return value && Object.keys(value).length ? value : {}
}
/**
 * 保存前先算总大小：后端 `ScadaAssetStore.validateSize` 卡 4 MiB，
 * 工业 DSL 自己的文档上限是 2 MiB。超了让用户先精简，
 * 而不是等一次请求失败回来、图纸改动也白费。
 */
function assertSavable(content: Record<string, unknown>): void {
    const measured = measureContent(content)
    if (measured.overLimit) {
        throw new Error(
            t('scada.drawingTooLarge', {
                size: (measured.total / 1024 / 1024).toFixed(2),
                limit: ASSET_LIMIT_BYTES / 1024 / 1024
            })
        )
    }
    if (measured.overHint) {
        // 只提示不拦截：后端 4 MiB 才是硬限，2 MiB 是 DSL 生成侧的建议值。
        console.warn('3D 场景较大', (measured.scene / 1024 / 1024).toFixed(2), 'MiB')
    }
}
const revision = ref('')
const loading = ref(false)
const saving = ref(false)
const drawingDirty = ref(false)
const error = ref('')
// 画面级运行态：事件 SET_STATE 写入，图元显示条件读取。切画面/重载时清空，
// 否则上一张画面的弹窗状态会带到新画面。
const runtimeState = createRuntimeState()
const drawingState = ref<Record<string, boolean | number | string | null>>({})
const stopState = runtimeState.subscribe((values) => {
    drawingState.value = values
})
onBeforeUnmount(stopState)
// 运行态表单仓库：只在运行态创建。设计态建一份等于给编辑器加个会丢的状态，
// 而发布快照只含画面文档——用户填的值永远不落盘，换画面即丢弃。
let formStore: ReturnType<typeof createFormStore> | undefined
let stopForm: (() => void) | undefined
const formValues = ref<FormValuesByNode>({})

function disposeFormStore() {
    stopForm?.()
    stopForm = undefined
    formStore = undefined
    formValues.value = {}
}

function createFormState() {
    disposeFormStore()
    if (!running2d.value) { return }
    formStore = createFormStore()
    // 快照交给画布做显隐判定：matchesVisibleWhen 是纯函数，不直接读仓库。
    stopForm = formStore.subscribe((snapshot) => {
        formValues.value = snapshot
    })
}

// 切画面、换模式、换了文档都要归零：上一张表单的值不能带进新画面。
watch([() => props.viewId, running2d, document], createFormState)
onBeforeUnmount(disposeFormStore)
const runtimeErrors = ref<string[]>([])
const inputVisible = ref(false)
const inputSubmitting = ref(false)
const referencesVisible = ref(false)
const inputRequest = ref<{
    shapeId: string
    input: ShapeInput
    value?: unknown
    viewId: string
    sequence: number
}>()
const inputValue = ref<string | number | boolean>('')

function requestShapeInput(request: { shapeId: string; input: ShapeInput; value?: unknown }) {
    if (!running2d.value) { return }
    inputRequest.value = {
        ...request,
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
    [document, running3d],
    async ([scene, in3d]) => {
        if (!scene || in3d) { return }
        // 设计态同样取数：页面控件所见即所得，搭出来就能看到真实数据。
        // 变更类动作仍只在运行态执行（handlePageRequest 拦截 action）。
        // 布局内部子控件跟随画面一起登记，首次出现时取一次数。
        // 子控件状态在登记时就置为空快照：渲染期间不能再同步写状态，否则会触发递归更新。
        const children = collectLayoutChildren(scene.nodes ?? [])
        // 登记 + 首取是同一个动作：`seedPageWidgets` 内部按来源发一次 `select`，
        // 同来源的表格已经被这次 select 取过，再对子控件逐个 `ensure` 会让每张表多打一次 `/page`。
        await seedPageWidgets(pageDataStore, scene.nodes ?? [], children)

    },
    { immediate: true }
)

async function handlePageRequest(request: NodeDataRequest) {
    if (!request?.nodeId || running3d.value) { return }
    // 运行态表单提交：值先并入 formStore，让仍在显示的图元立刻读到最新值，
    // 再把整份请求上抛给宿主。表单提交是业务动作，宿主决定写哪个接口。
    if (request.kind === 'submit' && request.params?.source === 'form') {
        const values = request.params.values
        try {
            if (values && typeof values === 'object' && !Array.isArray(values)) {
                formStore?.merge(request.nodeId, values as Record<string, unknown>)
            }
        } catch (cause) {
            ElMessage.error(cause instanceof Error ? cause.message : String(cause))
            return
        }
        emit('request', { action: 'form-submit', viewId: props.viewId, request })
        return
    }
    // 布局内部子控件的请求改写成子控件 ID，走同一套页面控件处理。
    const layoutRequest = layoutChildRequest(request)
    if (layoutRequest) {
        if (request.kind === 'action') {
            if (!running2d.value) { return }
            await pageDataStore.runAction(layoutRequest)
            return
        }
        await pageDataStore.handle(layoutRequest)
        return
    }
    // 取数类请求（查询/重置/刷新/翻页）设计态也执行，用于所见即所得预览；
    // 变更类动作只在运行态执行，避免设计态误改业务数据。
    if (request.kind === 'action') {
        if (!running2d.value) { return }
        await pageDataStore.runAction(request)
        return
    }
    await pageDataStore.handle(request)
}

// 资产动作（新增/编辑/删除/提交）由 pageDataProvider 直接调用业务接口；
// 其余自定义动作在这里上抛给上层，便于页面挂接自己的业务流程。
//
// 上抛的是完整请求（含 `params.payload`），不只是动作名：宿主需要知道「打开哪一类
// 分类维护」这类细节。只发字符串会把 payload 丢掉，宿主只能靠猜。
pageDataStore.onAction((request) => {
    if (!running2d.value) {
        return
    }
    emit('request', {
        action: String(request.params?.action ?? 'page-widget-action'),
        request
    })
})

/**
 * 画布事件回流：表单图元每次值变化都会发 CHANGE（value.source === 'form'），
 * 这里写进运行态仓库；其它事件仍由 IndustrialLibrary 的采集动作处理。
 */
function handleCanvasEvent(payload: EventPayload) {
    if (!running2d.value || payload.type !== 'CHANGE' || !payload.nodeId) { return }
    const component = componentEvent(payload)
    if (component) emit('component-event', component)
    const value = payload.value as { source?: unknown; values?: unknown } | undefined
    if (value?.source !== 'form') return
    if (!value.values || typeof value.values !== 'object' || Array.isArray(value.values)) return
    try {
        formStore?.merge(payload.nodeId, value.values as Record<string, unknown>)
    } catch (cause) {
        ElMessage.error(cause instanceof Error ? cause.message : String(cause))
    }
}

async function submitShapeInput() {
    const current = inputRequest.value
    if (
        !current ||
        inputSubmitting.value ||
        !running2d.value ||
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
            !running2d.value ||
            props.viewId !== current.viewId ||
            loadSequence !== current.sequence
        )
            return
        inputSubmitting.value = true
        const result: ScadaActionOutcome = await runtimeService.action({
            type: 'WRITE_INPUT',
            screenCode: props.viewId,
            shapeId: current.shapeId,
            value,
            security: {
                scope: SECURITY_SCOPES.POINT,
                action: 'write',
                target: `${props.viewId}:${current.shapeId}`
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
/**
 * 接口资产内容里的调用逻辑源码。形状不对就当没写：
 * 一个字段写坏的资产不该让整屏图元都报「调用逻辑应为对象」（保存侧已经拦过）。
 */
function apiLogicSource(content: unknown): string {
    if (!content || typeof content !== 'object') return ''
    const logic = (content as { logic?: unknown }).logic
    if (!logic || typeof logic !== 'object') return ''
    const source = (logic as { source?: unknown }).source
    return typeof source === 'string' ? source.trim() : ''
}

// 事件检查器只拿接口摘要；完整配方留在资产库，运行态由后端按修订读取。
// 调用逻辑是例外：它是「怎么加工响应」的声明，图元取值要在前端跑一遍，
// 所以把源码一起带出来（只读，跟着资产修订一起刷新）。
const apiAssets = computed(() =>
    resources.value
        .filter((asset) => asset.kind === 'API')
        .map((asset) => ({ code: asset.code, name: asset.name, logic: apiLogicSource(asset.content) }))
)
// 事件动作的资产引用候选：作者看不见标识，只能从当前租户已有的同类资产里选。
// 清单按 kind 过滤；标识由资产库统一派生，这里只负责呈现。
// 画面额外要求「有图纸」：运行态按图画面板查找（没有图纸的画面打不开），
// 把打不开的画面放进候选等于让作者选一个必然失败的引用。
const assetChoice = (kind: ScadaResource['kind'], usable: (asset: ScadaResource) => boolean = () => true) =>
    resources.value
        .filter((asset) => asset.kind === kind && usable(asset))
        .map((asset) => ({ code: asset.code, name: asset.name }))
const screens = computed(() => assetChoice('SCREEN', (asset) => Boolean(asset.content?.scadaDrawing)))
const flows = computed(() => assetChoice('FLOW'))
const scripts = computed(() => assetChoice('SCRIPT'))
/**
 * 图元目录只来自宿主下发的资产：内置图元已是库里的全局 SYMBOL 行
 * （`/iot/scada-asset/state` 与发布快照都会带上），前端不再内置任何几何。
 *
 * `assetVersion` 只给项目图元（`custom_*`）附加：它用于保存时的版本固定，
 * 内置图元是只读的，后端明确拒绝它们携带资产版本。
 */
const CUSTOM_SYMBOL_PREFIX = 'custom_'
const catalog = computed(() =>
    resources.value
        .filter((asset) => asset.kind === 'SYMBOL' && asset.content.industrialSymbol === undefined)
        .map((asset) =>
            validateSymbolDefinition({
                ...asset.content,
                code: asset.code,
                name: asset.name,
                ...(asset.code.startsWith(CUSTOM_SYMBOL_PREFIX)
                    ? { assetVersion: { id: asset.id, revision: Number(asset.revision) } }
                    : {})
            })
        )
)
// 2D 图纸与 3D 场景任一处未保存都算脏：宿主据此阻止切画面/重载。
const anyDirty = computed(() => drawingDirty.value || industrialDirty.value)
watch(anyDirty, (value) => emit('dirty', value), { immediate: true })
watch(saving, (value) => emit('saving', value), { immediate: true })
const screenAsset = computed(() =>
    resources.value.find((asset) => asset.kind === 'SCREEN' && asset.code === props.viewId)
)
const variableValues = ref<VariableReading[]>([])
const observations = ref<Record<string, DrawingObservation[]>>({})
const now = ref(Date.now())
// 读数新鲜度每秒刷新一次；页面隐藏时暂停，避免后台标签页持续重算整屏读数。
useVisibilityPolling({
    callback: () => {
        now.value = Date.now()
    },
    intervalMs: 1000
})
// 运行期读数只带值/质量/告警；量程在资产内容里，先补上再交给运行态解析，
// 这样位号量程才能驱动图元填充刻度。
const mergedValues = computed(() => mergeEngineering(variableValues.value, resources.value))
const readings = computed<Record<string, DrawingReading>>(() => {
    const scene = draft.value ?? document.value
    if (!scene) {
        return {}
    }
    return drawingReadings(scene, observations.value, now.value, mergedValues.value, apiValues.value)
})
useDrawingRuntimeEvents({
    active: () => running2d.value && !loading.value && !!document.value,
    context: () => props.viewId,
    scene: () => draft.value ?? document.value,
    readings: () => (document.value ? readings.value : {}),
    dispatch: dispatchEvent
})
// 画面里处于告警的图元：位号告警或画面告警值命中，供运行态提示。
const alarmed = computed(() =>
    Object.entries(readings.value)
        .filter(([, reading]) => reading.alarm)
        .map(([id, reading]) => ({ id, state: reading.alarm as string }))
)
// 图元的接口取值：按节点收集（接口标识 + 字段路径 + 有效期），运行态统一轮询。
const apiBindings = computed(() => {
    const scene = draft.value ?? document.value
    const result: ApiBindings = {}
    for (const node of [...(scene?.nodes ?? []), ...(scene?.shapes ?? [])]) {
        const api = node.binding?.api
        // 只把取值方式传下去：有效期由读数侧判，请求侧不关心。
        // 调用逻辑来自接口资产（不是节点配置），按 code 现查：同一个接口挂多个图元共用一份逻辑。
        if (api) {
            result[node.id] = {
                code: api.code,
                path: api.path,
                script: api.script,
                logic: apiAssets.value.find((asset) => asset.code === api.code)?.logic
            }
        }
    }
    return result
})
const apiValues = ref<Record<string, ApiNodeValue>>({})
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
watch([() => props.viewId, running2d], () => {
    inputVisible.value = false
    inputRequest.value = undefined
})
let disposed = false

async function load(confirm = true) {
    if (confirm && (editor.value?.dirty || industrialDirty.value)) {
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
        const state = props.publishedState ?? (await scadaClient.scadaViews({
            id: props.viewId,
            action: 'read-drawing'
        }))
        if (!state.document || !state.revision) {
            throw new Error(t('scada.drawingUnavailable'))
        }
        // HTTP 宿主读取图纸时已返回同一修订的资产，避免再次下载整个资产集。
        // 仅在桌面或其他宿主未随图纸返回资产时补取；空数组也是有效结果。
        const assets = state.assets ?? (await scadaClient.scadaViews({ action: 'assets' })).assets ?? []
        if (current === loadSequence && !disposed) {
            document.value = state.document
            draft.value = state.document
            industrialScene.value = state.industrialScene
            savedIndustrialScene.value = state.industrialScene
            industrialMapping.value = { ...(state.industrialMapping ?? {}) }
            savedIndustrialMapping.value = { ...(state.industrialMapping ?? {}) }
            revision.value = state.revision
            resources.value = assets
            emit('sceneContent', drawingContentKind(state.document, state.industrialScene))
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

async function save(scene: DrawingScene): Promise<boolean> {
    if (saving.value || !revision.value) {
        return false
    }
    saving.value = true
    error.value = ''
    try {
        const scene3d = industrialScene.value
        // 按「真正要提交的那份画面内容」量体积：图元、变量绑定、页面控件都算在内，
        // 只量图纸 + 3D 会低估，等到服务端 4 MiB 拒绝时用户已经白改一遍。
        // CanvasAgentTools 上抛的本来就只有「与默认值不同的项」，直接落库即可。
        const mapping = industrialMapping.value
        assertSavable(
            withDrawingContent(screenAsset.value?.content, scene, {
                industrialScene: scene3d,
                industrialMapping: Object.keys(mapping).length ? mapping : null
            })
        )
        const state = await scadaClient.scadaViews({
            id: props.viewId,
            action: 'save-drawing',
            document: scene,
            // 没生成/没读到场景时**省略**该字段（不是传 null）：宿主保持服务端已有的 3D，
            // 免得「这台宿主不知道 3D」把别人存好的场景抹掉。
            industrialScene: scene3d,
            industrialMapping: Object.keys(mapping).length ? mapping : null,
            expectedRevision: revision.value
        })
        if (!state.revision) {
            throw new Error(t('scada.drawingUnavailable'))
        }
        revision.value = state.revision
        // 宿主不回传场景（旧 IPC 实现）时按已提交的这份算已保存，避免界面永久显示未保存。
        const stored = state.industrialScene ?? scene3d
        industrialScene.value = stored
        savedIndustrialScene.value = stored
        const storedMapping = state.industrialMapping ?? mapping
        industrialMapping.value = { ...storedMapping }
        savedIndustrialMapping.value = { ...storedMapping }
        editor.value?.markSaved(scene)
        emit('sceneContent', drawingContentKind(state.document ?? scene, stored))
        if (state.assets) resources.value = state.assets
        await changes.value?.reload()
        return true
    } catch (cause) {
        error.value = cause instanceof Error ? cause.message : String(cause)
        return false
    } finally {
        saving.value = false
    }
}

async function restoreVersion(changeId: string) {
    const viewId = props.viewId
    const current = screenAsset.value
    if (
        !current ||
        loading.value ||
        saving.value ||
        drawingDirty.value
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
        viewId !== props.viewId ||
        current.id !== screenAsset.value?.id ||
        drawingDirty.value ||
        saving.value
    )
        return
    saving.value = true
    error.value = ''
    try {
        const version: AssetVersionView = await assetService.version(changeId, current.id)
        if (
            version.assetId !== current.id ||
            version.kind !== 'SCREEN' ||
            version.code !== current.code ||
            version.content.id !== current.code
        ) {
            throw new Error(t('scada.assetUnavailable'))
        }
        if (
            viewId !== props.viewId ||
            current.id !== screenAsset.value?.id ||
            drawingDirty.value
        )
            return
        const state = await scadaClient.scadaViews({
            action: 'restore-screen',
            id: current.code,
            expectedRevision: current.revision,
            content: version.content
        })
        if (viewId !== props.viewId) return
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
    if (disposed || current !== pollSequence || !running2d.value) {
        return
    }
    const ids = deviceIds.value
    const apis = apiBindings.value
    const sources = Object.fromEntries(
        [...(draft.value?.nodes ?? []), ...(draft.value?.shapes ?? [])]
            .flatMap((node) => node.binding?.source ? [[node.id, node.binding.source]] : [])
    )
    const [results, runtime, apiEntries, sourceEntries] = await Promise.all([
        Promise.allSettled(
            ids.map((id) => runtimeService.latestObservations(id))
        ),
        scadaClient
            .scadaViews({ action: 'runtime' })
            .then((value) => ({ values: value.values ?? [], errors: value.errors ?? [] }))
            .catch((cause) => ({
                values: [] as VariableReading[],
                errors: [String(cause.message ?? cause)]
            })),
        projectApi.fetchApiValues(apis),
        fetchDataBindings(sources, runtimeService.bindingPorts())
    ])
    if (disposed || current !== pollSequence) {
        return
    }
    observations.value = Object.fromEntries(
        results.map((result, index) => [ids[index], result.status === 'fulfilled' ? result.value : []])
    )
    apiValues.value = { ...apiEntries, ...sourceEntries }
    variableValues.value = runtime.values
    runtimeErrors.value = runtime.errors.concat(
        results.flatMap((result, index) =>
            result.status === 'rejected'
                ? [`#${ids[index]}: ${String(result.reason?.message ?? result.reason)}`]
                : []
        )
    )
    now.value = Date.now()
}

// 数据轮询交给统一节奏管理：隐藏/停用停表、恢复补一轮，旧序号的 in-flight 结果仍由 poll 守卫丢弃。
const polling = useVisibilityPolling({
    callback: () => poll(pollSequence),
    intervalMs: 2000,
    enabled: () => running2d.value && !!document.value,
    immediate: false
})
watch(
    () => props.viewId,
    () => {
        void load(false)
    },
    { immediate: true }
)
watch(
    [running2d, deviceIds, apiBindings],
    () => {
        observations.value = {}
        apiValues.value = {}
        variableValues.value = []
        runtimeErrors.value = []
        // 递增序号让上一轮 in-flight 结果作废；refresh 由统一轮询节奏防重叠。
        pollSequence++
        polling.refresh()
    },
    { immediate: true }
)
onBeforeUnmount(() => {
    disposed = true
    loadSequence++
    pollSequence++
    // 调用逻辑的沙箱 iframe 与消息监听属于全局单例：图纸卸载不拆就会在切画面后越积越多。
    disposeApiPolling()
})
</script>

<template>
    <section class="project-drawing" :aria-busy="loading || saving">
        <ElAlert v-if="error" type="error" :closable="false" :title="error">
            <ElButton :disabled="saving || loading" @click="load()">{{ t('scada.reload') }}</ElButton>
            <span v-if="document">{{ t('scada.drawingFailureHint') }}</span>
        </ElAlert>
        <ElAlert v-if="runtimeErrors.length" type="warning" :closable="false" :title="runtimeErrors.join(' · ')" />
        <ElAlert v-if="running2d && alarmed.length" type="error" :closable="false" class="drawing-alarms" :title="alarmed
            .map((item) => item.id + ' ' + t('scada.drawingAlarmBadge', { state: item.state }))
            .join(' · ')
            " />
        <template v-if="document && !loading">
            <!-- 隐藏的 2D 编辑器保留撤销栈，但不能跟着 3D 启动图元动作和计时器。 -->
            <IndustrialLibrary v-show="sceneView !== '3d'" ref="editor" :document="document"
                :document-key="props.viewId" :catalog="catalog" :plugins="props.plugins" managed :mode="running2d ? 'run' : 'edit'"
                :saving="saving" :readings="readings" :runtime-state="drawingState" :form-values="formValues"
                :api-assets="apiAssets" :screens="screens" :flows="flows" :scripts="scripts"
                :highlight-node="props.highlightNode" :initial-category="props.initialCategory ?? ''"
                :connected="connected" :startup-view-name="startupViewName" :page-data="canvasPageData"
                :industrial-scene="industrialScene" :saved-industrial-scene="savedIndustrialScene ?? null"
                :industrial-mapping="industrialMapping"
                :component-renderer="componentRenderer" :scene-view="sceneView"
                @action="executePluginActions" @event="handleCanvasEvent"
                @input="requestShapeInput" @save="save" @assets="resources = mergeGlobalSymbols(resources, $event)"
                @change="draft = $event" @dirty="drawingDirty = $event" @mode="emit('mode', $event)"
                @industrial-scene="industrialScene = $event" @industrial-mapping="industrialMapping = $event"
                @request="handlePageRequest" @startup="emit('startup')">
                <template #binding="{ node, update, editing }">
                    <DrawingBindingDialog v-if="node" :key="node.id" :node="node" :update="update" :editing="editing"
                        :variables="resources.filter((asset) => asset.kind === 'VARIABLE')" :apis="apiAssets"
                        :device-binding="props.deviceBinding" @device="emit('device', $event)" />
                </template>
            </IndustrialLibrary>
            <template v-if="running3d">
                <IndustrialViewport v-if="industrialScene?.equipment.length || industrialScene?.pipelines.length"
                    :document="industrialScene" selected-id="" :label="t('scada.sceneView3d')" @error="error = $event" />
                <ElEmpty v-else class="flex-1" :description="t('scada.sceneView3dEmpty')" />
            </template>
            <IndustrialWorkbench v-else-if="sceneView === '3d'" :model-value="industrialScene" :assets="resources" embedded
                @update:model-value="industrialScene = $event" />
        </template>
        <ElEmpty v-else :description="t(loading ? 'scada.loading' : 'scada.drawingUnavailable')" />
        <ElDialog v-model="inputVisible" :title="t('scada.shapeInputTitle')" width="520px" destroy-on-close>
            <template v-if="inputRequest">
                <ElSlider v-if="inputRequest.input.mode === 'slider'" v-model="inputValue"
                    :min="inputRequest.input.minimum" :max="inputRequest.input.maximum" :step="inputRequest.input.step"
                    :vertical="inputRequest.input.direction === 'vertical'" :height="inputRequest.input.direction === 'vertical'
                        ? inputRequest.input.travel + 'px'
                        : undefined
                        " :style="inputRequest.input.direction === 'horizontal'
                            ? { width: inputRequest.input.travel + 'px' }
                            : undefined
                            " show-input />
                <ElInputNumber v-else-if="inputRequest.input.valueType === 'number'" v-model="inputValue"
                    :min="inputRequest.input.minimum" :max="inputRequest.input.maximum"
                    :step="inputRequest.input.step" />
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
        <ElDialog v-if="props.assetHistory !== false" v-model="referencesVisible" :title="t('scada.assetReferences')"
            width="min(720px, 94vw)">
            <template v-if="screenAsset">
                <AssetReferences :assets="resources" :asset-id="screenAsset.id" :disabled="loading || saving" />
                <AssetChanges ref="changes" :asset-id="screenAsset.id" :current-revision="screenAsset.revision"
                    :disabled="loading || saving || drawingDirty" @restore="restoreVersion" />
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

.project-drawing>.industrial-library {
    flex: 1;
    min-height: 0;
}

.project-drawing>.industrial-workbench {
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
