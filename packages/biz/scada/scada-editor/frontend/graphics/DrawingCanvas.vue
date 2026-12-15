<script setup lang="ts">
import ComponentLayer from '@canvas-kernel/core/ComponentLayer.vue'
import HtmlLiveLayer from '@canvas-kernel/core/HtmlLiveLayer.vue'
import { canvasIdentityRevision } from '@scada-host/host/identity.ts'
import { useSourceRouteHost, useSourceRouteSnapshot } from '@scada-host/host/source-route.ts'
import { ScadaProjectApiService } from '@scada-host/project-assets/api-polling.ts'
import { blockType } from '@scada-kernel/graphics/fbd/model.mjs'
import type { DrawingReading } from '@scada-kernel/graphics/runtime.mjs'
import { saveHtmlBlob } from '@zjarlin/canvas-kernel/core/html-api-bridge'
import type { HtmlHostAuthPort } from '@zjarlin/canvas-kernel/core/html-auth-bridge'
import { createBrowserHtmlStorageHost, type HtmlStorageScope } from '@zjarlin/canvas-kernel/core/html-storage'
import { normalizeSymbolConfig } from '@zjarlin/canvas-kernel/plugin/config'
import {
    resolveSymbol,
    subscribeRegistry
} from '@zjarlin/canvas-kernel/plugin/registry'
import { hostBuildConfiguration } from '@zjarlin/canvas-kernel/template/build-config'
import {
    htmlLiveDocument,
    htmlSymbolDataUrl,
    htmlSymbolLiveViewport
} from '@zjarlin/canvas-kernel/template/html-symbol'
import {
    hasHtmlScript,
    isHtmlSymbol,
    isLiveVueSymbol,
    resolveSymbolHtml,
    resolveSymbolParts
} from '@zjarlin/canvas-kernel/template/symbol-runtime'
import { useService } from '@zjarlin/cordis-ext/frontend/vue'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import CanvasDataDialog from './CanvasDataDialog.vue'
import { compositionGeometry, compositionLayers } from './composition/render-scene.mjs'
import { isRuntimePageNode, runtimePageStyle, shouldSkipCanvasParts } from './composition/runtime-page.mjs'

import CanvasSurface from '@canvas-kernel/core/CanvasSurface.vue'
import type { DrawingDecoration } from '@scada-kernel/graphics/decoration.mjs'
import { decoratePalette, decoratedFill, decorationBox } from '@scada-kernel/graphics/decoration.mjs'
import type { FormValuesByNode } from '@scada-kernel/graphics/runtime-state.mjs'
import {
    connectionPath,
    nodeSymbol,
    shapePath,
    type DrawingCommand,
    type DrawingNode,
    type DrawingScene,
    type DrawingShape
} from '@scada-kernel/graphics/scene.mjs'
import { resolveSymbolComponent } from '@scada-widgets/graphics/symbol-components.mjs'
import { vueSymbolRuntimeScripts } from '@scada-widgets/graphics/symbol-vue-runtime.mjs'
import { FORM_WIDGET_CODES } from '@scada-widgets/plugins/form-widgets/form-widgets.mjs'
import { PAGE_WIDGET_CODES, resolveCrudLayoutRegions } from '@scada-widgets/plugins/page-widgets/page-widgets.mjs'
import { symbolPalette, type SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import type { CanvasSurfaceHandle } from '@zjarlin/canvas-kernel/core/types'
import {
    CANVAS_EVENT_TYPES,
    type CanvasEventType
} from '@zjarlin/canvas-kernel/events/event-map'
import type {
    EventPayload,
    NodeDataRequest
} from '@zjarlin/canvas-kernel/plugin/types'
import {
    canvasPalette,
    detectCanvasTheme,
    watchCanvasTheme
} from '@zjarlin/canvas-kernel/theme/canvas-theme'
import { appConfig } from '@zjarlin/config-center/host'
import { checkRole } from '@zjarlin/ui-ports/host'
import {
    getTenantId,
    getVisitTenantId,
    hasSession,
    sessionRevision,
    setVisitTenantId
} from '@zjarlin/system-auth/port'
import { Ellipse, Group, Image as LeaferImage, Path, Rect, Text } from 'leafer-ui'
import type { LiveFrame } from './types.ts'

// 画布底座只提供 App/world/editor/缩放/坐标与生命周期；图元与连线语义全部留在这里。
// 句柄形状由内核 `core/types.ts` 公开，组件只用 `InstanceType` 之外的显式契约。

const props = withDefaults(
    defineProps<{
        scene: DrawingScene
        selectedId: string
        editing: boolean
        label: string
        catalog?: SymbolDefinition[]
        /** 运行态才画位号量程的填充刻度：设计态不画，避免把预览当成真实读数。 */
        showFill?: boolean
        /** 高亮图元（告警定位）：只画一层描边，不改节点状态也不写文档。 */
        highlightNode?: string
        /** 宿主注入的页面数据，按节点 ID 提供；页面控件只读消费。 */
        pageData?: Record<string, Record<string, unknown>>
        readings?: Record<string, DrawingReading>
        /**
         * 运行态表单快照（按图元 id）：图元被条件隐藏后再显示时，用它把已填的值放回组件。
         * 只在运行态传入；设计态没有表单仓库。
         */
        formValues?: FormValuesByNode
        /** 自动适配策略：工作台铺满视口用 cover；显式「适应画布」仍回到 contain。 */
        fitMode?: 'contain' | 'cover' | 'width'
        /** 源码图元原生合成可显式关闭；逐帧动画需由宿主明确开启。 */
        sourceRenderer?: 'auto' | 'dom'
        sourceContinuous?: boolean
        /**
         * 组件图元的整层渲染偏好。
         *
         * `dom` 强制组件保留在普通 DOM；`auto` 仍按既有规则让表单图元走 DOM，
         * 其余交给 `ComponentLayer` 探测原生 drawable canvas。这里不直接接受
         * `canvas`：探测失败必须还能回退，不能把用户锁在一条不可用的路径上。
         */
        componentRenderer?: 'auto' | 'dom'
        /** 宿主画面的稳定标识；用于图元私有 Storage 隔离，不使用场景 hash。 */
        documentKey?: string | number
    }>(),
    {
        catalog: () => [],
        showFill: false,
        highlightNode: '',
        pageData: () => ({}),
        formValues: () => ({}),
        fitMode: 'contain',
        componentRenderer: 'auto'
    }
)
const emit = defineEmits<{
    event: [payload: EventPayload]
    select: [id: string]
    open: [id: string]
    change: [commands: DrawingCommand[]]
    request: [request: NodeDataRequest]
}>()
const sourceRoute = useSourceRouteSnapshot()
const htmlLiveLayer = ref<InstanceType<typeof HtmlLiveLayer>>()
const htmlHostAuth: HtmlHostAuthPort = {
    getTenantId,
    getVisitTenantId,
    setVisitTenantId,
    hasSession,
    revision: () => sessionRevision.value,
    canSetVisitTenant: () => checkRole(['super_admin'])
}
const htmlContextKey = computed(() => `${canvasIdentityRevision().value}:${sessionRevision.value}:${String(props.documentKey ?? 'standalone')}`)
const htmlHostStorage = createBrowserHtmlStorageHost()
const stableDocumentKey = computed(() => String(props.documentKey ?? 'standalone'))
/**
 * 图元沙箱存储的命名空间：`租户 / 文档 / 图元`。
 *
 * 三个来源都可能给出**空串**而不是 `undefined`（访问租户、会话里的 `tenantId`、画布身份），
 * 而 `??` 只挡 `null/undefined`：空串会原样传下去，`htmlStorageNamespace` 直接抛错。
 * 那条错误发生在实时 iframe 的构建里，被 `catch` 吞成「这个节点没有活体文档」——
 * 画布上就只剩一个空框，看起来像「多文件图元预览不了」，其实是存储命名空间没建起来。
 * 因此这里用 `||` 逐级兜底，最后落到 `anonymous`：命名空间只用来隔离本地缓存，
 * 缺租户时宁可让它窄一点，也不能让整块图元画不出来。
 */
function htmlStorageScope(node: string): HtmlStorageScope {
    return {
        tenantId: String(getVisitTenantId() || getTenantId() || 'anonymous'),
        documentKey: stableDocumentKey.value,
        symbolId: node
    }
}
const navigateSourceRoute = useSourceRouteHost({
    confirm: async (to) => (await htmlLiveLayer.value?.confirmSourceRoute(to)) !== false
})
const { t: compositionText } = useI18n({
    useScope: 'local', messages: {
        zh: {
            compositionPending: '复合图元为固定外观；实例私有状态与子事件映射尚未接入。',
            issues: '图元加载问题（{count}）',
            reason: { missingDefinition: '固定定义缺失', missingComponent: '宿主组件未注册', cycle: '循环包含', depth: '嵌套超过 8 层', budget: '展开对象超过 500', invalidComposition: '子场景结构无效', missingPort: '连接端点或端口缺失' }
        },
        en: {
            compositionPending: 'Composite symbols show a fixed appearance; private state and child event mapping are not connected.',
            issues: 'Symbol loading issues ({count})',
            reason: { missingDefinition: 'Fixed definition is missing', missingComponent: 'Host component is not registered', cycle: 'Containment cycle', depth: 'Nesting exceeds 8 levels', budget: 'Expansion exceeds 500 objects', invalidComposition: 'Invalid child scene', missingPort: 'Connection endpoint or port is missing' }
        }
    }
})
const canvas = ref<CanvasSurfaceHandle>()
// 画布自己画的底色/网格/标签读不到 CSS 变量，主题在这里跟随宿主（html 上的 light / dark）。
const theme = ref(detectCanvasTheme())
let stopThemeWatch = () => { }
onMounted(() => {
    stopThemeWatch = watchCanvasTheme((next) => {
        theme.value = next
    })
})
const viewport = ref({ x: 0, y: 0, scale: 1 })
const geometryVersion = ref(0)
const registryVersion = ref(0)
const unsubscribeRegistry = subscribeRegistry(() => registryVersion.value++)
// 业务页层：**全部**页面控件（布局、查询栏、表格、树、按钮、表单）都按原生像素渲染，
// 只按画布坐标定位，不跟着 fit 缩放。
//
// 为什么不是只放布局：页面可以由「查询栏 + 分页表格 + 左树 + 按钮」这些独立图元拼出来，
// 那才是 code-in-database 的目标形态（每个控件都是一个可单独配置、可单独复用的图元）。
// 只把布局放进来，等于承认「一页只能是一颗大图元」。而控件被 fit 缩放后，
// Element Plus 的行高会从 41px 掉到 36px，和生成页对不上，所以它们统一放这一层。
const pageLayerCodes = new Set<string>([...PAGE_WIDGET_CODES, ...FORM_WIDGET_CODES])
const composition = computed(() => {
    void registryVersion.value
    return compositionLayers(props.scene, props.catalog, { hasComponent: key => !!resolveSymbolComponent(key) })
})
const unavailableNodes = computed(() => new Set(composition.value.issues.map(issue => issue.nodeId)))
const renderNodes = computed(() => composition.value.layers.flatMap(layer => layer.scene.nodes))
function overlayGeometry(node: DrawingNode) {
    return compositionGeometry(node, objects, composition.value.parents)
}
function nestedHidden(id: string): boolean {
    let parent = composition.value.parents.get(id)
    while (parent) {
        const node = renderNodes.value.find(item => item.id === parent)
        if (node?.runtimeHidden || node?.hidden) return true
        parent = composition.value.parents.get(parent)
    }
    return false
}
function requestData(request: NodeDataRequest) {
    if (!composition.value.parents.has(request.nodeId)) emit('request', request)
}
// 全量可挂载组件节点：先算全量再分成「画布层」与「业务页层」两路，
// 否则先过滤会让 runtimeLayoutNodes 也拿到空集（两边都不渲染）。
const mountedNodes = computed(() => {
    void geometryVersion.value
    void registryVersion.value
    return renderNodes.value.flatMap((node) => {
        if (unavailableNodes.value.has(node.id)) return []
        if (nestedHidden(node.id)) return []
        // 运行态的隐藏对象连组件都不挂载；设计态挂载是为了能透过幽灵选中。
        if (node.runtimeHidden || (!props.editing && (node.hidden || blockType(node)))) return []
        // 两条来源共用一次挂载：
        // - 插件图元直接把 Vue 组件挂在插件定义上；
        // - 资产里的「组件图元」只存组件键，先查目录拿到定义，再解析宿主注册的实现。
        const pluginSymbol = resolveSymbol(node.symbol)
        // 目录查不到时 findSymbol 会抛错，而这里要「安静地不挂载」，所以先自己找一遍。
        const found = node.symbolSnapshot ?? props.catalog.find(item => item.code === node.symbol)
        if (found?.composition) return []
        const registered = pluginSymbol?.component
            ? undefined
            : resolveSymbolComponent(found?.component?.key)
        const component = pluginSymbol?.component ?? registered
        if (!component) return []
        // 插件图元默认只在运行态挂载（设计态只用静态 parts，避免每拖一次就起一套业务组件）；
        // 页面级控件声明 previewComponent，组件图元本身就是所见即所得，两者设计态也预览，
        // 但设计态不接指针事件，节点的选择与拖拽仍由 Leafer 编辑器负责。
        const editable = props.editing
        if (editable && !registered && !pluginSymbol?.previewComponent) return []
        const symbol = pluginSymbol?.component ? pluginSymbol : found
        if (!symbol) return []
        return [
            {
                node: {
                    ...node,
                    config: normalizeSymbolConfig(node.symbol, node.config)
                },
                component,
                ...overlayGeometry(node),
                width: symbol.width,
                height: symbol.height,
                // 表单图元的值来自运行态仓库而不是页面取数：隐藏再显示时组件会重建，
                // 只认 `initialValues` 会把用户填过的内容丢掉。
                data: FORM_WIDGET_CODES.includes(node.symbol)
                    ? ((props.formValues?.[node.id] as { values?: Record<string, unknown> } | undefined)
                        ?.values ?? props.pageData?.[node.id])
                    : props.pageData?.[node.id],
                interactive: !editable && !composition.value.parents.has(node.id)
            }
        ]
    })
})
const componentNodes = computed(() =>
    props.editing
        ? mountedNodes.value
        : mountedNodes.value.filter((item) => (!pageLayerCodes.has(String(item.node.symbol)) || composition.value.parents.has(item.node.id)))
)
// 表单在设计态或组合图元中仍走组件层；同层含表单时保留 DOM，避免原生光栅化接管控件。
// 宿主显式选择 `dom` 时整层强制 DOM；选择 `auto` 时仍保留这条表单安全边界。
function resolveComponentRenderer(nodes: readonly { node: { symbol: string } }[]): 'auto' | 'dom' {
    if (props.componentRenderer === 'dom') return 'dom'
    return nodes.some((item) => FORM_WIDGET_CODES.includes(item.node.symbol)) ? 'dom' : 'auto'
}
const projectApi = useService(ScadaProjectApiService)
const invokeApi = (code: string, variables: Record<string, unknown>, signal: AbortSignal) =>
    projectApi.invokeSymbolApi(code, variables, signal)
const uploadApi = (code: string, form: FormData, variables: Record<string, unknown>, signal: AbortSignal) =>
    projectApi.uploadSymbolApi(code, form, variables, signal)

/**
 * 实时文档缓存：`srcdoc` 只要字符串变了，浏览器就换一个浏览上下文——作者的
 * `requestAnimationFrame` / `setInterval` 全部重来，动画看起来「一直在第一帧」。
 *
 * 所以文档只在**作者侧改动**时重建：源码、节点配置、状态（决定配色）、主题、尺寸。
 * 运行值（读数 / 位号 / 派生变量）不进 key——它们走 `postMessage` 推给脚本，
 * 这也是作者能拿到连续动画的前提。首帧插值仍用当时的运行值，视觉上不缺。
 */
const liveDocuments = new Map<
    string,
    { key: string; document: string; frame: LiveFrame }
>()
/**
 * 实时文档构建失败的节点：这些要退回静态快照，不能两个都不画。
 *
 * 用普通 Set + 版本号而不是 `ref(new Set())`：集合本身要在 computed 里原地增删，
 * 换成响应式代理会每次求值都触发一遍依赖、自己把自己拖成循环。版本号只在
 * 「失败集合真的变了」时加一，`draw()` 监听它重画。
 */
const liveFailures = new Set<string>()
const liveFailureVersion = ref(0)

function markLiveFailure(id: string, failed: boolean) {
    if (failed === liveFailures.has(id)) return
    if (failed) liveFailures.add(id)
    else liveFailures.delete(id)
    liveFailureVersion.value++
}

/**
 * 静态快照加载失败的节点：data URL 里的 SVG 只要有一个字节不合法（未转义的 `&`、
 * 没闭合的元素、未知实体…），浏览器给出的就是 `naturalWidth = 0`，画布上什么都不显示，
 * 而错误只在 devtools 里，用户只看到「图元变白」。
 *
 * 这种时候退回实时 iframe（同一份源码、同一个沙箱），至少还能看见内容。
 * 探测用一张离屏 `Image`，结果按 `url` 缓存：同一份源码只探一次，重画不再等网络。
 */
const snapshotFailures = new Set<string>()
const snapshotFailureVersion = ref(0)

function markSnapshotFailure(id: string, failed: boolean) {
    if (failed === snapshotFailures.has(id)) return
    if (failed) snapshotFailures.add(id)
    else snapshotFailures.delete(id)
    snapshotFailureVersion.value++
}

/**
 * url → 探测状态 + 等结果的节点 id。同一份源码（同主题、同参数）只探一次；
 * 多个节点共用同一张快照时要一起收到结果，否则只有第一个节点能退回 iframe。
 */
const snapshotProbes = new Map<string, { state: 'pending' | 'ok' | 'failed'; nodes: Set<string> }>()

function probeSnapshot(nodeId: string, url: string) {
    if (!url || typeof Image === 'undefined') return
    const known = snapshotProbes.get(url)
    if (known) {
        known.nodes.add(nodeId)
        // 同一个 URL 已经探过：直接套用结论。命中过坏图的节点改回好图时也要复位，
        // 否则它会一直停在 iframe 退路上（同源码同参数，URL 相同就是同一张图）。
        if (known.state !== 'pending') markSnapshotFailure(nodeId, known.state === 'failed')
        return
    }
    const entry: { state: 'pending' | 'ok' | 'failed'; nodes: Set<string> } = {
        state: 'pending',
        nodes: new Set([nodeId])
    }
    snapshotProbes.set(url, entry)
    const settle = (state: 'ok' | 'failed') => {
        if (entry.state !== 'pending') return
        entry.state = state
        for (const id of entry.nodes) markSnapshotFailure(id, state === 'failed')
        if (state === 'failed') {
            console.warn(`[canvas] HTML 图元快照加载失败（${entry.nodes.size} 个节点），改用实时 iframe 渲染`)
        }
    }
    const probe = new Image()
    probe.onload = () => settle('ok')
    probe.onerror = () => settle('failed')
    probe.src = url
}

function liveDocumentFor(
    node: DrawingNode,
    symbol: SymbolDefinition
): { key: string; document: string; frame: LiveFrame } | null {
    const buildConfig = hostBuildConfiguration(appConfig)
    const storageScope = htmlStorageScope(node.id)
    const storageSnapshot = htmlHostStorage.snapshot(storageScope)
    const key = JSON.stringify([
        symbol.html?.source ?? '',
        node.config ?? null,
        node.state ?? '',
        node.decoration?.color ?? '',
        theme.value,
        symbol.width,
        symbol.height,
        buildConfig,
        storageScope,
        storageSnapshot
    ])
    const cached = liveDocuments.get(node.id)
    if (cached && cached.key === key) return cached
    try {
        // 关键：实时文档必须保留脚本。静态快照那条路径的 `resolveSymbolHtml` 会把
        // `<script>` 整块清掉（图片里的脚本本来也跑不了），直接复用就是「拿空壳去开 iframe」。
        const resolved = resolveSymbolHtml(
            symbol,
            node.config,
            {
                value: node.value,
                state: node.state,
                label: node.label,
                fillFraction: node.fillFraction,
                variables: node.variables
            },
            { keepScripts: true }
        )
        if (!resolved.html) throw new Error('HTML 图元求值失败')
        const { document } = htmlLiveDocument({
            html: resolved.html,
            width: symbol.width,
            height: symbol.height,
            palette: decoratePalette(symbolPalette(node.state, theme.value), node.decoration),
            runtimeScripts: vueSymbolRuntimeScripts(resolved.html),
            buildConfig,
            storageSnapshot
        })
        // 整页源码的 iframe 必须真的按设计视口打开：页面脚本里的 `matchMedia('(max-width:660px)')`
        // 与 `innerWidth` 是按 iframe 的真实宽度算的，静态求值 CSS 管不到它们。
        // 128px 的 iframe 会让脚本判定成手机，把 SVG 的 viewBox 切成移动端构图——
        // 那正是「设计态正常、点运行后被裁」的第二条路径。
        const page = htmlSymbolLiveViewport(resolved.html, symbol.width, symbol.height)
        const frame: LiveFrame = page
            ? { width: page.width, height: page.height, scale: page.scale, x: page.x, y: page.y }
            : { width: symbol.width, height: symbol.height, scale: 1, x: 0, y: 0 }
        const entry = { key, document, frame }
        liveDocuments.set(node.id, entry)
        markLiveFailure(node.id, false)
        return entry
    } catch {
        // 构建失败（例如引用了外部资源）不应该让图元消失：记下 id 并清掉缓存，
        // 让 `draw()` 走回静态快照——那条路径能画出至少一个静态外观。
        liveDocuments.delete(node.id)
        markLiveFailure(node.id, true)
        return null
    }
}

// 带 `<script>` 的 HTML 图元必须在真正的浏览上下文里跑，快照图元画不出来。
// 这里只挑出「有脚本」的那些，其余 HTML 图元继续走「排版一帧当图片」的快路径：
// 绝大多数图元没有脚本，不能让它们为一个可选能力付 iframe 的代价。
// Vue 没有静态 HTML，设计态也在沙箱预览；HtmlLiveLayer 会把指针让给 Leafer。
const htmlLiveNodes = computed(() => {
    void geometryVersion.value
    void registryVersion.value
    // 快照坏图后这个节点要改走 iframe：集合变了必须重算，否则它两边都不画。
    void snapshotFailureVersion.value
    const out: Array<{
        id: string
        document: string
        payload: Record<string, unknown>
        x: number
        y: number
        scale: number
        rotation: number
        width: number
        height: number
        frame: LiveFrame
    }> = []
    for (const node of renderNodes.value) {
        if (nestedHidden(node.id) || node.runtimeHidden || node.hidden) continue
        const symbol = node.symbolSnapshot ?? props.catalog.find(item => item.code === node.symbol)
        if (!symbol || !isHtmlSymbol(symbol)) continue
        const fallback = snapshotFailures.has(node.id)
        // 单文件 Vue 与多文件源码包都是「活体」：判据统一走 `isLiveVueSymbol`，
        // 不能只看 `vueSource` —— 多文件图元只为它保留空框静态快照，看起来就是「预览不了」。
        if (!fallback && props.editing && !isLiveVueSymbol(symbol)) continue
        if (!fallback && !hasHtmlScript(symbol)) continue
        const live = liveDocumentFor(node, symbol)
        // 构建失败（例如引用了外部资源）时退回快照路径，让画布上至少有个静态外观。
        if (!live?.document) continue
        out.push({
            id: node.id,
            document: live.document,
            // 脚本读的是同一份运行值，不再传 HTML 字符串——更新只发消息、不重载文档。
            payload: {
                value: node.value ?? null,
                state: node.state ?? 'idle',
                label: node.label ?? '',
                fillFraction: node.fillFraction ?? 0,
                variables: node.variables ?? {},
                componentProps: node.config?.componentProps ?? {},
                sourceRoute: sourceRoute.value.snapshot,
                sourceRouteError: sourceRoute.value.error,
                theme: theme.value
            },
            ...overlayGeometry(node),
            width: symbol.width,
            height: symbol.height,
            frame: live.frame
        })
    }
    // 节点删了就把缓存一起删：文档字符串几十 KB，长期编辑会一直攒着。
    const live = new Set(out.map((item) => item.id))
    for (const id of liveDocuments.keys()) if (!live.has(id)) liveDocuments.delete(id)
    for (const id of [...liveFailures]) if (!live.has(id)) markLiveFailure(id, false)
    return out
})
/**
 * 画布级共享状态：每个节点的当前运行值，按节点 id 索引。
 *
 * 这是「HTML 图元读别的图元」的唯一通路。只放运行值，不放几何——
 * 几何从 Leafer 的 `objects` 里取，走另一条路（见 `onLivePointer`）。
 * 排除自己由接收端处理：脚本读 `scada.latest.peers['x']` 时不需要排除，
 * 保留自己的值反而让「和邻居比大小」这类写法少一个特例。
 */
const sharedPeers = computed(() => {
    const out: Record<string, unknown> = {}
    for (const node of props.scene.nodes) {
        if (nestedHidden(node.id) || node.runtimeHidden || node.hidden) continue
        out[node.id] = {
            value: node.value ?? null,
            state: node.state ?? 'idle',
            label: node.label ?? '',
            fillFraction: node.fillFraction ?? 0
        }
    }
    return out
})

/** 运行态的页面图元（全部页面控件与表单图元）：与画布层同源，只是不走画布缩放。 */
const runtimeLayoutNodes = computed(() =>
    props.editing ? [] : mountedNodes.value.filter((item) => isRuntimePageNode(item.node, pageLayerCodes, composition.value.parents))
)
/**
 * 已经由 DOM 层真正挂载的节点：页面控件在 `.runtime-page-layer`，其余组件在
 * `.component-layer`。静态 parts 只在节点确实有 DOM 实现时跳过；否则旧宿主
 * （认得定义、没有注册 Vue 实现）会既没有 DOM 也没有画布草图，整块空白。
 */
const domMountedIds = computed(
    () => new Set([...componentNodes.value, ...runtimeLayoutNodes.value].map((item) => item.node.id))
)
const runtimePage = computed(() => {
    const items = runtimeLayoutNodes.value
    const byId = new Map(items.map((item) => [item.node.id, item]))
    const { layouts, used } = resolveCrudLayoutRegions(items.map((item) => item.node))
    const slots = new Map<string, Record<string, (typeof items)[number]>>()
    for (const [id, regions] of layouts) {
        const children: Record<string, (typeof items)[number]> = {}
        for (const [name, nodeId] of Object.entries(regions as Record<string, string>)) {
            const child = byId.get(nodeId)
            if (child) {
                children[name] = child
            }
        }
        slots.set(id, children)
    }
    return { roots: items.filter((item) => !used.has(item.node.id)), slots }
})
const renderDisposers: Array<() => void> = []
let renderGeneration = 0
let unmounted = false
function disposeRenderers() {
    // 先使旧回调失效，即使清理过程中抛错也不能再触发动作。
    renderGeneration++
    const errors: unknown[] = []
    const disposers = renderDisposers.splice(0).reverse()
    for (const dispose of disposers) {
        try {
            dispose()
        } catch (error) {
            errors.push(error)
        }
    }
    if (errors.length) {
        throw new AggregateError(errors, '清理图元渲染资源时发生错误')
    }
}
onBeforeUnmount(() => {
    unmounted = true
    stopThemeWatch()
    unsubscribeRegistry()
    disposeRenderers()
})
const dataDialogId = ref('')
const dataDialogHost = ref<HTMLElement>()
const dialogSize = ref({ width: 0, height: 0 })
let dialogObserver: ResizeObserver | undefined
onMounted(() => {
    dialogObserver = new ResizeObserver(([entry]) => {
        if (entry) { dialogSize.value = { width: entry.contentRect.width, height: entry.contentRect.height } }
    })
    if (dataDialogHost.value) { dialogObserver.observe(dataDialogHost.value) }
})
onBeforeUnmount(() => dialogObserver?.disconnect())
watch(() => props.editing, () => { dataDialogId.value = '' })
const dataDialogNodes = computed(() => {
    const object = [...props.scene.nodes, ...(props.scene.shapes ?? [])].find((item) => item.id === dataDialogId.value)
    if (props.editing || !object || object.runtimeHidden || object.hidden || !object.binding?.openOnClick) { return [] }
    return [{
        node: { id: object.id, symbol: 'data-dialog', label: 'label' in object ? object.label : '', config: {} },
        component: CanvasDataDialog, x: 0, y: 0, scale: 1, rotation: 0, ...dialogSize.value,
        data: { reading: props.readings?.[object.id], history: object.binding.source?.kind === 'history' }, interactive: true
    }]
})
function dispatch(payload: EventPayload) {
    if (payload.nodeId && unavailableNodes.value.has(payload.nodeId)) return
    if (unmounted || props.editing || (payload.nodeId && composition.value.parents.has(payload.nodeId))) { return }
    // 私有状态和公开事件映射尚未接入，复合实例不能把子命中冒充祖先动作。
    if (props.scene.nodes.some(node => node.id === payload.nodeId && nodeSymbol(node, props.catalog).composition)) return
    if (payload.type === 'CLICK') {
        const object = [...props.scene.nodes, ...(props.scene.shapes ?? [])].find((item) => item.id === payload.nodeId)
        if (object?.binding?.openOnClick && !('input' in object && object.input)) { dataDialogId.value = object.id }
    }
    emit('event', payload)
}
// 底座持有的按 id 索引对象表；render 回调把同一实例交回，供 updateConnections/commitGeometry 读取。
let objects = new Map<string, Group>()
const connectors = new Map<string, Path>()

function nodeGeometry<T extends DrawingNode | DrawingShape>(node: T, group: Group) {
    return {
        ...node,
        x: group.x ?? node.x,
        y: group.y ?? node.y,
        scale: group.scaleX ?? node.scale,
        rotation: group.rotation || 0
    }
}

function updateConnections() {
    geometryVersion.value++
    const current = {
        ...props.scene,
        nodes: props.scene.nodes.map((node) => nodeGeometry(node, objects.get(node.id)!))
    }
    for (const line of current.connections) {
        connectors.get(line.id)?.set({ path: connectionPath(current, line, props.catalog) })
    }
}

function commitGeometry() {
    if (!props.editing) {
        return
    }
    const commands: DrawingCommand[] = []
    for (const node of [...props.scene.nodes, ...(props.scene.shapes ?? [])]) {
        const group = objects.get(node.id)
        if (!group) {
            continue
        }
        const geometry = nodeGeometry(node, group)
        const patch = {
            x: Math.round(geometry.x * 100) / 100,
            y: Math.round(geometry.y * 100) / 100,
            scale: Math.round(geometry.scale * 1000) / 1000,
            rotation: Math.round(geometry.rotation * 100) / 100
        }
        if (
            Object.entries(patch).some(
                ([key, value]) => Math.abs(node[key as keyof typeof patch] - value) > 0.0001
            )
        ) {
            commands.push({
                op: 'kind' in node ? 'updateShape' : 'update',
                id: node.id,
                patch
            })
        }
    }
    if (commands.length) {
        emit('change', commands)
    }
}

// 位号量程的填充刻度：在图元左侧画一条竖向刻度条，按比例从底部填充。
// 只画比例，不解释量程来源；无量程的节点没有该字段，因此不会出现假刻度。
function fillBar(node: { fillFraction?: number }, chrome: { track: string; accent: string }) {
    const fraction = node.fillFraction
    if (!props.showFill || typeof fraction !== 'number' || !Number.isFinite(fraction)) {
        return undefined
    }
    const ratio = Math.min(1, Math.max(0, fraction))
    const height = 96 * ratio
    const group = new Group({ x: 8, y: 16, hittable: false })
    group.add(new Rect({ width: 6, height: 96, fill: chrome.track }))
    if (height > 0) {
        group.add(new Rect({ width: 6, height, y: 96 - height, fill: chrome.accent }))
    }
    return group
}

// 运行转速：只有 FBD `data:speed`（数据源块绑定位号后经连线喂入）投影出转速时才有值；
// 额定转速只当比例条的分母，采不到就不画，避免把铭牌参数画成实时读数。文字与比例条画在图元上方。
function speedBadge(
    node: { speed?: number; config?: Record<string, unknown> },
    width: number,
    chrome: { track: string; accent: string }
) {
    const speed = node.speed
    if (typeof speed !== 'number' || !Number.isFinite(speed)) {
        return undefined
    }
    const rated = Number(node.config?.speed)
    const ratio =
        Number.isFinite(rated) && rated > 0 ? Math.min(1, Math.max(0, speed / rated)) : undefined
    const group = new Group({ x: 0, y: -22, hittable: false })
    group.add(
        new Text({
            text: `${Math.round(speed)} r/min`,
            width,
            fontSize: 12,
            textAlign: 'center',
            fill: chrome.accent
        })
    )
    if (ratio === undefined) {
        return group
    }
    group.add(new Rect({ y: 14, width, height: 3, fill: chrome.track }))
    if (ratio > 0) {
        group.add(new Rect({ y: 14, width: width * ratio, height: 3, fill: chrome.accent }))
    }
    return group
}

// 装饰层：背景/边框/阴影先于图元本体添加，因此永远画在图元下面；
// 整体透明度写在 Group 上，连标签一起淡出，和导出 SVG 的 <g opacity> 保持一致。
// 编辑态的半透明倍数：隐藏对象仍要能点中，否则「隐藏」变成不可逆操作。
const GHOST_OPACITY = 0.25

function applyDecoration(
    group: Group,
    decoration: DrawingDecoration | undefined,
    width: number,
    height: number,
    ghost = false
) {
    if (!decoration) {
        if (ghost) group.opacity = GHOST_OPACITY
        return
    }
    const { opacity, rect } = decorationBox(decoration, width, height)
    if (rect) {
        group.add(
            new Rect({
                x: rect.x,
                y: rect.y,
                width: rect.width,
                height: rect.height,
                fill: rect.fill,
                stroke: rect.stroke,
                strokeWidth: rect.strokeWidth,
                cornerRadius: rect.cornerRadius,
                ...(rect.dashPattern ? { dashPattern: rect.dashPattern } : {}),
                ...(rect.shadow ? { shadow: rect.shadow } : {}),
                hittable: false
            })
        )
    }
    const effective = (opacity ?? 1) * (ghost ? GHOST_OPACITY : 1)
    if (effective !== 1) {
        group.opacity = effective
    }
}

// 底座负责重建守卫、编辑器取消/可见性与选中恢复；这里只负责图元与连线的实际绘制。
function draw() {
    const chrome = canvasPalette(theme.value)
    // 编辑态把图元移动/缩放限制在页面内；页面外没有网格，也不允许留下无网格的图元。
    const pageBounds = {
        x: 0,
        y: 0,
        width: props.scene.width,
        height: props.scene.height
    }
    const dragLimit = props.editing
        ? { dragBounds: pageBounds, dragBoundsType: 'outer' as const }
        : {}
    canvas.value?.render((rootWorld, registry) => {
        const world = rootWorld
        disposeRenderers()
        objects = registry
        world.clear()
        objects.clear()
        connectors.clear()
        world.add(
            new Rect({
                width: props.scene.width,
                height: props.scene.height,
                // 画面自己声明了底色就用它；没声明时跟随主题（既有画面的行为不变）。
                fill: props.scene.background ?? chrome.canvasBg,
                hittable: false
            })
        )
        // 底图铺在底色之上、网格与对象之下：CAD 整图这类十万级实体不能逐个变成
        // 可编辑对象（场景上限 500），按底图导入后只需要显示，不参与选中与拖拽。
        if (props.scene.backgroundImage !== undefined) {
            world.add(
                new LeaferImage({
                    url: props.scene.backgroundImage,
                    x: 0,
                    y: 0,
                    width: props.scene.width,
                    height: props.scene.height,
                    hittable: false
                })
            )
        }
        // 底图已经是完整图纸时不再铺编辑网格：网格画在底图之上，会横穿管道与文字，
        // 让原本可读的图变成「带坐标纸的截图」。普通空白画面仍保留网格。
        if (props.editing && props.scene.backgroundImage === undefined) {
            const grid: string[] = []
            for (let x = 0; x <= props.scene.width; x += 40) {
                grid.push(`M ${x} 0 L ${x} ${props.scene.height}`)
            }
            for (let y = 0; y <= props.scene.height; y += 40) {
                grid.push(`M 0 ${y} L ${props.scene.width} ${y}`)
            }
            world.add(
                new Path({
                    path: grid.join(' '),
                    stroke: chrome.grid,
                    strokeWidth: 1,
                    hittable: false
                })
            )
            world.add(
                new Rect({
                    width: props.scene.width,
                    height: props.scene.height,
                    stroke: chrome.pageBorder,
                    strokeWidth: 1,
                    strokeAlign: 'inside',
                    hittable: false
                })
            )
        }
        for (const layer of composition.value.layers) {
            const world = layer.parentId ? objects.get(layer.parentId) : rootWorld
            if (!world) continue
            for (const line of layer.scene.connections) {
                if (!props.editing && line.kind === 'data') {
                    continue
                }
                const connector = new Path({
                    path: connectionPath(layer.scene, line, layer.catalog),
                    stroke: line.kind === 'data' ? '#a78bfa' : chrome.accent,
                    strokeWidth: line.kind === 'data' ? 2 : 5,
                    ...(line.kind === 'data' ? { dashPattern: [6, 4] } : {}),
                    strokeJoin: 'round',
                    hittable: false
                })
                connectors.set(line.id, connector)
                world.add(connector)
            }
            for (const shape of layer.scene.shapes ?? []) {
                // runtimeHidden 是运行期产物（显示条件不成立），直接不画；
                // hidden 是设计态开关，编辑时保留半透明幽灵以便重新选中，运行态与导出则完全隐藏。
                if (shape.runtimeHidden || (!props.editing && shape.hidden)) {
                    continue
                }
                const ghost = props.editing && shape.hidden === true
                const group = new Group({
                    id: shape.id,
                    x: shape.x,
                    y: shape.y,
                    scaleX: shape.runtimeScaleX ?? shape.scale,
                    scaleY: shape.runtimeScaleY ?? shape.scale,
                    rotation: shape.rotation,
                    ...(shape.runtimeOrigin
                        ? { around: { ...shape.runtimeOrigin, type: 'percent' as const } }
                        : {}),
                    ...dragLimit,
                    editable: props.editing && !layer.parentId,
                    hitChildren: false
                })
                // 形状的装饰作用于自身矩形：宽高即 shape.width/height，与导出共用同一份求值。
                applyDecoration(group, shape.decoration, shape.width, shape.height, ghost)
                const style = {
                    width: shape.width,
                    height: shape.height,
                    fill: decoratedFill(shape) === 'none' ? undefined : decoratedFill(shape),
                    stroke: shape.stroke === 'none' ? undefined : shape.stroke,
                    strokeWidth: shape.strokeWidth
                }
                const factories = {
                    rectangle: () => new Rect(style),
                    roundedRectangle: () =>
                        new Rect({
                            ...style,
                            cornerRadius: Math.min(16, shape.width / 2, shape.height / 2)
                        }),
                    ellipse: () => new Ellipse(style),
                    line: () =>
                        new Path({
                            path: shapePath(shape),
                            stroke: style.stroke,
                            strokeWidth: shape.strokeWidth
                        }),
                    sector: () => new Path({ path: shapePath(shape), ...style }),
                    polygon: () => new Path({ path: shapePath(shape), ...style }),
                    polyline: () =>
                        new Path({
                            path: shapePath(shape),
                            stroke: style.stroke,
                            strokeWidth: shape.strokeWidth
                        }),
                    bezier: () =>
                        new Path({
                            path: shapePath(shape),
                            stroke: style.stroke,
                            strokeWidth: shape.strokeWidth
                        }),
                    text: () =>
                        new Text({
                            text: shape.text,
                            x: 0,
                            y: 0,
                            width: shape.width,
                            height: shape.height,
                            fontSize: shape.runtimeFontSize ?? shape.fontSize,
                            textAlign: shape.runtimeTextAlignment ?? 'center',
                            verticalAlign: 'middle',
                            // 换行/裁剪/省略号已由共享排版模块决定并写进 text（含换行符），
                            // 画布不再二次排版，避免两处字体度量不一致；这里只贴运行期算出的字号。
                            textWrap: 'none',
                            textOverflow: 'show',
                            fill: style.fill
                        })
                }
                group.add(factories[shape.kind]())
                objects.set(shape.id, group)
                world.add(group)
            }
            for (const node of layer.scene.nodes) {
                if (node.runtimeHidden || (!props.editing && (node.hidden || blockType(node)))) {
                    continue
                }
                // 运行态的页面控件由 `.runtime-page-layer` 用真实 Vue 组件渲染，
                // 画布上再画一份静态 parts 就会变成「一张假图压在表格下面」：
                // 它既没有事件，也把画面背景与图层关系盖住（用户看到的「像一张图元」）。
                // 设计态仍要画：那是未挂载 DOM 时的缩略图与命中区。
                if (shouldSkipCanvasParts(props.editing, node.symbol, pageLayerCodes, domMountedIds.value.has(node.id))) {
                    continue
                }
                const ghost = props.editing && node.hidden === true
                const palette = decoratePalette(symbolPalette(node.state, theme.value), node.decoration)
                const colors = Object.fromEntries(
                    Object.entries(palette).map(([key, value]) => [key, value === 'none' ? undefined : value])
                )
                const paint = (value?: string) =>
                    !value || value === 'none' ? undefined : colors[value] ?? value
                const group = new Group({
                    id: node.id,
                    x: node.x,
                    y: node.y,
                    scaleX: node.runtimeScaleX ?? node.scale,
                    scaleY: node.runtimeScaleY ?? node.scale,
                    rotation: node.rotation,
                    ...(node.runtimeOrigin
                        ? { around: { ...node.runtimeOrigin, type: 'percent' as const } }
                        : {}),
                    ...dragLimit,
                    editable: props.editing && !layer.parentId,
                    hitChildren: false
                })
                const symbol = nodeSymbol(node, layer.catalog)
                // 装饰先于命中区与图元本体：背景永远在最下面，命中区仍覆盖整个图元+标签。
                applyDecoration(group, node.decoration, symbol.width, symbol.height, ghost)
                group.add(
                    new Rect({
                        width: symbol.width,
                        height: symbol.height + 26,
                        fill: '#00000000'
                    })
                )
                const runtime = {
                    value: node.value,
                    state: node.state,
                    label: node.label,
                    fillFraction: node.fillFraction,
                    // 接口取值脚本的派生变量：模板/HTML 里按变量名直接引用。
                    variables: node.variables
                }
                // HTML 图元：排版后截成 SVG 快照，再当一张图绘制——选择、拖拽、缩放、旋转
                // 与导出都走同一条图元路径，不需要给画布加第二套 DOM 叠层。
                // 有脚本的 HTML 图元由 HtmlLiveLayer 用 iframe 实时渲染（脚本只在浏览上下文里能跑），
                // 画布这边只留透明的命中区，避免把静态快照同时画上去变成双层。
                // 有脚本且实时层确实挂上了，才跳过静态快照；构建失败时这里仍要画，
                // 否则「有脚本但没建成」的图元会两边都不画、直接从画布上消失。
                // 判据与 `htmlLiveNodes` 逐条对齐：快照坏图（`snapshotFailures`）的节点即使没有脚本
                // 也改走 iframe，画布这边同样要跳过，否则会多叠一个画不出来的空 Image。
                const liveRendered =
                    !liveFailures.has(node.id) &&
                    (snapshotFailures.has(node.id) ||
                        ((!props.editing || isLiveVueSymbol(symbol)) && hasHtmlScript(symbol)))
                if (isHtmlSymbol(symbol) && !liveRendered) {
                    const { html } = resolveSymbolHtml(symbol, node.config, runtime)
                    const snapshot = html
                        ? htmlSymbolDataUrl({
                            html,
                            width: symbol.width,
                            height: symbol.height,
                            palette: decoratePalette(symbolPalette(node.state, theme.value), node.decoration)
                        })
                        : ''
                    // 坏图不能静默变白：探测一次，失败就交给实时 iframe。
                    probeSnapshot(node.id, snapshot)
                    group.add(
                        snapshot
                            ? new LeaferImage({
                                url: snapshot,
                                x: 0,
                                y: 0,
                                width: symbol.width,
                                height: symbol.height,
                                objectFit: 'contain'
                            })
                            : new Rect({
                                width: symbol.width,
                                height: symbol.height,
                                fill: '#00000000'
                            })
                    )
                }
                // 模板图元按节点参数求值：同一份图元拖两次可以显示不同字号/水位/颜色。
                const parts = symbol.composition || isHtmlSymbol(symbol)
                    ? []
                    : resolveSymbolParts(symbol, node.config, runtime).parts
                for (const part of parts) {
                    if (part.image !== undefined) {
                        group.add(
                            new LeaferImage({
                                url: part.image,
                                x: part.x,
                                y: part.y,
                                width: part.width,
                                height: part.height,
                                objectFit: 'contain'
                            })
                        )
                    } else if (part.text !== undefined) {
                        group.add(
                            new Text({
                                text: part.text,
                                x: (part.x ?? symbol.width / 2) - symbol.width / 2,
                                y: part.y! - part.fontSize!,
                                width: symbol.width,
                                fontSize: part.fontSize,
                                textAlign: 'center',
                                textWrap: 'none',
                                fill: paint(part.fill)
                            })
                        )
                    } else {
                        group.add(
                            new Path({
                                path: part.d,
                                fill: paint(part.fill),
                                stroke: paint(part.stroke),
                                strokeWidth: part.strokeWidth,
                                strokeCap: 'round',
                                strokeJoin: 'round'
                            })
                        )
                    }
                }
                const bar = fillBar(node as { fillFraction?: number }, chrome)
                if (bar) {
                    group.add(bar)
                }
                const speed = speedBadge(
                    node as { speed?: number; config?: Record<string, unknown> },
                    symbol.width,
                    chrome
                )
                if (speed) {
                    group.add(speed)
                }
                group.add(
                    new Text({
                        text: node.label,
                        x: -16,
                        y: symbol.height + 4,
                        width: symbol.width + 32,
                        fontSize: 13,
                        textAlign: 'center',
                        fill: chrome.label
                    })
                )
                // 高亮描边画在图元下方，保证不遮挡图元本身的颜色与刻度。
                if (props.highlightNode && props.highlightNode === node.id) {
                    group.add(
                        new Rect({
                            x: -6,
                            y: -6,
                            width: symbol.width + 12,
                            height: symbol.height + 12,
                            fill: '#00000000',
                            stroke: chrome.highlight,
                            strokeWidth: 3,
                            cornerRadius: 6,
                            hittable: false
                        })
                    )
                }
                const pluginSymbol = resolveSymbol(node.symbol)
                const renderer = symbol.composition || unavailableNodes.value.has(node.id) ? undefined : pluginSymbol?.render
                if (renderer) {
                    const generation = renderGeneration
                    const renderedScene = props.scene
                    const renderedEditing = props.editing
                    const dispose = renderer({
                        group,
                        node: {
                            ...node,
                            config: normalizeSymbolConfig(node.symbol, node.config)
                        },
                        palette,
                        editing: renderedEditing,
                        dispatch: (payload) => {
                            // 重画、退出运行态、切换图纸或注销插件后，异步回调立即失效。
                            if (
                                generation !== renderGeneration ||
                                renderedScene !== props.scene ||
                                renderedEditing ||
                                resolveSymbol(node.symbol) !== pluginSymbol
                            ) {
                                return
                            }
                            dispatch({ ...payload, nodeId: node.id })
                        }
                    })
                    if (dispose) renderDisposers.push(dispose)
                }
                objects.set(node.id, group)
                world.add(group)
            }
        }
        geometryVersion.value++
    })
}

/**
 * iframe 里的指针 → 画布世界坐标。
 *
 * iframe 是独立浏览上下文，指针事件永远不会冒泡到画布，Leafer 的命中测试因此完全收不到
 * 这层图元的点击（实测：点普通图元有 CLICK，点 iframe 图元一个事件都没有）。所以由
 * 桥接脚本把「相对图元左上角的本地像素」回传，这里再做两段换算：
 *   本地像素 → 图元缩放后坐标（除 scale）→ 世界坐标（加 group 的 x/y，再除 viewport 缩放）
 * 只做平移/等比缩放：图元的旋转由 Leafer 在 `group.rotation` 上，旋转过的图元点不准
 * 是已知限制，比「完全没事件」好，也不会算错成别的位置。
 */
function onLivePointer(payload: { id: string; type: string; local: { x: number; y: number } }) {
    const group = objects.get(payload.id)
    if (!group) return
    const node = props.scene.nodes.find((entry) => entry.id === payload.id)
    if (!node) return
    const scale = group.scaleX || 1
    const worldX = (group.x ?? 0) + payload.local.x / scale
    const worldY = (group.y ?? 0) + payload.local.y / scale
    const type = payload.type as CanvasEventType
    if (!CANVAS_EVENT_TYPES.includes(type)) return
    dispatch({ type, nodeId: payload.id, pointer: { x: worldX, y: worldY } })
}

/** 与 ComponentLayer.listeners 同理：布局图元的事件必须按组件 emit 声明，否则被原生 DOM 事件吞掉。 */
function runtimeListeners(item: (typeof componentNodes.value)[number]) {
    return {
        onEvent: (payload: EventPayload) => dispatch({ ...payload, nodeId: item.node.id }),
        onRequest: (request: NodeDataRequest) =>
            emit('request', {
                ...request,
                nodeId: item.node.id,
                params: { ...request.params }
            })
    }
}

function fit() {
    canvas.value?.fit()
}

function zoom(factor: number) {
    canvas.value?.zoom(factor)
}

function point(clientX: number, clientY: number) {
    return canvas.value!.point(clientX, clientY)
}

watch(() => props.scene, draw)
watch(() => props.editing, draw)
watch(() => props.catalog, draw)
// 实时文档从「建成」变「建不成」（或反过来）会改变这个图元走哪条渲染路径，必须重画。
watch(liveFailureVersion, draw)
// 快照坏图 → 实时 iframe：这个集合变了就换渲染路径，必须重画。
watch(snapshotFailureVersion, draw)
watch(registryVersion, draw)
// 高亮与填充刻度只影响展示，但需要重画才能看到变化。
watch(() => [props.highlightNode, props.showFill], draw)
// 宿主切主题（html 上的类变化）时重画，画布与 CSS 令牌同帧换色。
watch(theme, draw)
/**
 * 运行态页面控件的定位：**按图元的声明尺寸铺盒子，再整体 scale**。
 *
 * 为什么不是百分比、也不是把缩放乘进 width/height，见
 * `composition/runtime-page.mjs` 的文件头（两处都是真浏览器里才暴露的单位错误）。
 */
function runtimeNodeStyle(item: (typeof runtimeLayoutNodes.value)[number]) {
    return runtimePageStyle(item, { width: item.width, height: item.height }, viewport.value)
}

// 浮动工具条要按视口换算屏幕坐标；把 viewport 暴露出去，父层不必自己监听事件。
defineExpose({ fit, zoom, point, redraw: draw, viewport })
</script>

<template>
    <details v-if="composition.issues.length" class="composition-issues">
        <summary>{{ compositionText('issues', { count: composition.issues.length }) }}</summary>
        <ul>
            <li v-for="issue in composition.issues" :key="issue.path + issue.reason">{{ issue.path }}: {{
                compositionText('reason.' + issue.reason) }}</li>
        </ul>
    </details>
    <div v-if="composition.layers.length > 1 && !editing" class="composition-runtime-notice" role="status">{{
        compositionText('compositionPending') }}</div>
    <CanvasSurface ref="canvas" :width="scene.width" :height="scene.height" :editing="editing" :label="label"
        :fit-gap="editing ? undefined : 0" :style="editing ? undefined : { backgroundColor: scene.background ?? canvasPalette(theme).canvasBg }"
        :selected-id="selectedId" :fit-mode="fitMode" @ready="draw" @event="dispatch" @viewport="viewport = $event"
        @select="(id) => emit('select', id)" @open="(id) => emit('open', id)" @reshape="updateConnections"
        @commit="commitGeometry" />
    <ComponentLayer v-if="componentNodes.length" :nodes="componentNodes" :renderer="resolveComponentRenderer(componentNodes)"
        :viewport="viewport" :editing="editing" @event="dispatch" @request="requestData" />
    <!-- 带脚本的 HTML 图元：脚本只有放进真正的浏览上下文才会执行。 -->
    <HtmlLiveLayer v-if="htmlLiveNodes.length" ref="htmlLiveLayer" :items="htmlLiveNodes" :viewport="viewport"
        :editing="editing" :peers="sharedPeers" :invoke-api="invokeApi" :upload-api="uploadApi"
        :save-file="saveHtmlBlob" :navigate-source-route="navigateSourceRoute" :host-auth="htmlHostAuth"
        :host-storage="htmlHostStorage" :storage-scope="htmlStorageScope" :context-key="htmlContextKey"
        :renderer="sourceRenderer" :continuous="sourceContinuous" @event="dispatch" @pointer="onLivePointer" />
    <!--
    运行态的页面图元（布局、查询栏、表格、按钮、表单）是「业务页」而不是画布预览：
    跟着 zoomLayer 走会被 fit 缩放，同一套 Element Plus 组件放在这里就比生成页小一圈
    （实测行高 36px vs 41px）。这里把它们从缩放里摘出来，按画布坐标 × 视口缩放定位 ——
    控件本身、配置、取数请求都不变，变化只有「谁来给这块区域定位」。
  -->
    <div v-if="runtimeLayoutNodes.length" class="runtime-page-layer">
        <div class="runtime-page-stage">
            <div v-for="item in runtimePage.roots" :key="item.node.id" class="runtime-page-node"
                :data-component-node="item.node.id" :data-component-symbol="item.node.symbol"
                :style="runtimeNodeStyle(item)">
                <component :is="item.component" :node="item.node" :config="item.node.config" :data="item.data"
                    :editing="editing" v-bind="runtimeListeners(item)">
                    <template v-for="(child, area) in runtimePage.slots.get(item.node.id)" #[area]>
                        <div :data-page-slot="area" :data-component-node="child.node.id"
                            :data-component-symbol="child.node.symbol">
                            <component :is="child.component" :node="child.node" :config="child.node.config"
                                :data="child.data" :editing="editing" v-bind="runtimeListeners(child)" />
                        </div>
                    </template>
                </component>
            </div>
        </div>
    </div>
    <div ref="dataDialogHost" class="runtime-data-dialog-layer" :class="{ 'is-open': dataDialogNodes.length }">
        <ComponentLayer v-if="dataDialogNodes.length" :nodes="dataDialogNodes"
            :renderer="resolveComponentRenderer(dataDialogNodes)" :viewport="{ x: 0, y: 0, scale: 1 }" :editing="false"
            @event="(payload) => { if (payload.value === 'close') dataDialogId = '' }" />
    </div>
</template>

<style scoped>
.composition-issues {
    position: absolute;
    top: 8px;
    left: 8px;
    z-index: 15;
    max-width: min(600px, 90%);
    max-height: 160px;
    overflow: auto;
    padding: 8px;
    background: var(--el-bg-color, #0f1b28);
    color: var(--el-text-color-primary, #d8e7f0);
    font-size: 12px;
}

.composition-runtime-notice {
    position: absolute;
    left: 8px;
    bottom: 8px;
    z-index: 12;
    padding: 4px 8px;
    background: var(--el-bg-color, #0f1b28);
    color: var(--el-text-color-secondary, #d8e7f0);
    font-size: 12px;
    pointer-events: none;
}

.runtime-data-dialog-layer {
    position: absolute;
    inset: 0;
    pointer-events: none;
}

.runtime-data-dialog-layer.is-open {
    z-index: 30;
    pointer-events: auto;
}

/* 运行态的页面图元（布局 / 查询栏 / 表格 / 按钮 / 表单）：按容器像素定位，不参与画布缩放。
   `--scada-runtime-top-inset` 由**宿主**给：画面工作台的运行态在右上角浮一条
   「全屏 / 退出运行」（`RuntimeControls`，top:12px 高 24px），而页面图元的
   工具行天生也在右上角 —— 两者必然叠。实测 1600×1000：「新增」「刷新」落在
   (1441,19)-(1581,51)，浮条占 (1380,12)-(1588,36)，按钮上半截被浮条接管，
   点击落不到控件（Playwright 报 subtree intercepts pointer events），真人点也是
   点一半没反应。浮条是工作台外壳的东西，画布不该反过来假定它存在：发布页
   （`PublishedPage`）与大屏驾驶舱（`LiveScreenCanvas`）根本不放浮条，写死 44px
   只会白缩水，所以只认宿主给的变量，缺省仍是 8px。 */
.runtime-page-layer {
    position: absolute;
    inset: 0;
    padding: 0;
    /* 运行态右上角有一条「全屏 / 退出运行」浮条，页面控件自己的工具行也在右上角。
       约定由宿主给这个变量（工作台给 44px，发布页与大屏不给），控件整体下移避让；
       缺省 0 时行为与发布页一致 —— 画布不该反过来假定浮条存在。 */
    padding-top: var(--scada-runtime-top-inset, 0px);
    overflow: hidden;
    /* 这一层盖住整张画布：让它整体吃事件，画布上其它图元（泵、阀、管线）就再也点不到。
       只有控件自己的矩形接收指针，其余区域透传给下面的 Leafer 画布。 */
    pointer-events: none;
}

.runtime-page-stage {
    position: absolute;
    inset: 0;
}

.runtime-page-node {
    position: absolute;
    box-sizing: border-box;
    /* 变换原点是左上角：`left/top` 给的是图元在世界坐标里的左上角，
       缩放必须从这里长出去，否则会按盒子中心放大、整体偏移。 */
    transform-origin: 0 0;
    pointer-events: auto;
}

/* 表单自己挂到弹层，画布上的空锚点不挡住查询栏与表格。 */
.runtime-page-node[data-component-symbol='page-asset-form'] {
    pointer-events: none;
}

[data-page-slot='content'] {
    flex: 1;
    min-height: 0;
}
</style>
