import {
    DrawingError,
    applyDrawingCommands,
    emptyScene,
    exportSceneSvg,
    exportSymbolSvg,
    nodeSymbol,
    validateScene,
    type DrawingCommand,
    type DrawingNode,
    type DrawingScene,
    type DrawingShape,
    type ShapeKind
} from '@scada-kernel/graphics/scene.mjs'
import { defaultSymbolLabel, repairSymbolLabel } from '@scada-kernel/graphics/symbol-label.mjs'
import { findSymbol, type SymbolDefinition } from '@zjarlin/canvas-kernel/catalog/catalog'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef } from 'vue'
import { canvasForSpot, freeSpotOf } from './composition/placement.mjs'
import { onBeforeRouteLeave } from 'vue-router'
import { drawingPorts, type ConnectionPair } from './connections/batch-connections.ts'

type Translator = (key: string) => string

// getRandomValues 在内网 HTTP 页面也可用，避免 randomUUID 的安全上下文限制。
function newId(prefix: string) {
    const bytes = crypto.getRandomValues(new Uint8Array(12))
    return prefix + '-' + Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
}
/**
 * 一个画布对象的**声明尺寸**。
 *
 * 节点本身不存 width/height（几何来自图元定义，随目录更新），形状才有。所以顺序是
 * 「形状自带尺寸 → 目录里的定义 → 调用方给的兜底」。兜底只用于「目录里查不到这个
 * symbol」的坏数据，不能反过来当成通用默认值 —— 那会让大图元的占位被当成小的。
 */
function sizeOf(
    object: { symbol?: string; width?: number; height?: number },
    entries: readonly SymbolDefinition[],
    fallback: { width?: number; height?: number }
) {
    if (Number(object.width) > 0 && Number(object.height) > 0) {
        return { width: Number(object.width), height: Number(object.height) }
    }
    const entry = object.symbol === undefined
        ? undefined
        : entries.find((item) => item.code === object.symbol)
    if (entry !== undefined && Number(entry.width) > 0 && Number(entry.height) > 0) {
        return { width: Number(entry.width), height: Number(entry.height) }
    }
    return {
        width: Number(fallback.width) || 1,
        height: Number(fallback.height) || 1
    }
}

export interface DrawingCanvasHandle {
    fit(): void
    zoom(factor: number): void
    point(x: number, y: number): { x: number; y: number }
    redraw(): void
    /** 画布视口（zoomLayer 的平移与缩放）：浮动工具条按它把世界坐标换算成像素。 */
    viewport?: { x: number; y: number; scale: number }
}

export function useDrawingWorkspace(
    t: Translator,
    catalog: () => SymbolDefinition[],
    managed = false,
    /** i18n 的 te：判断词条是否存在，避免缺词条时把 key 当成名称并打印警告。 */
    hasKey?: (key: string) => boolean
) {
    // 图纸文档只做整体替换（每次编辑都生成新对象），用 shallowRef 避免对递归的
    // JsonValue 配置做深度解包：UnwrapRef 在递归类型上会触发 TS2589。
    const scene = shallowRef<DrawingScene>(emptyScene())
    const canvas = ref<DrawingCanvasHandle>()
    const selectedId = ref('')
    const selected = computed(() => scene.value.nodes.find((node) => node.id === selectedId.value))
    const selectedShape = computed(() =>
        scene.value.shapes?.find((shape) => shape.id === selectedId.value)
    )
    const editing = ref(true)
    const error = ref('')
    const connecting = ref(false)
    const sourceId = ref('')
    // 撤销栈同样只保存整份快照并整体替换，浅引用即可避开递归类型的深度解包。
    const past = shallowRef<DrawingScene[]>([])
    const future = shallowRef<DrawingScene[]>([])
    const saved = ref(JSON.stringify(scene.value))
    const dirty = computed(() => JSON.stringify(scene.value) !== saved.value)

    function showError(cause: unknown) {
        error.value =
            cause instanceof DrawingError
                ? t('errors.' + cause.code)
                : cause instanceof SyntaxError
                    ? t('errors.invalidJson')
                    : cause instanceof Error
                        ? (cause.message.startsWith('fbd.') ? t(cause.message) : cause.message)
                        : String(cause)
        canvas.value?.redraw()
    }

    function replace(next: DrawingScene) {
        past.value = [...past.value.slice(-39), scene.value]
        future.value = []
        scene.value = next
        error.value = ''
        if (![...next.nodes, ...(next.shapes ?? [])].some((node) => node.id === selectedId.value)) {
            selectedId.value = ''
        }
    }

    // 连续输入同一个字段（例如对象名称）只压一次撤销栈：否则「改名成功」四个字
    // 会占四步撤销，用户按一次撤销只退一个字。
    const COALESCE_MILLIS = 1000
    let coalescing: { key: string; at: number } | undefined

    /**
     * @param coalesceKey 连续编辑同一字段时传入相同 key；1 秒内合并为一次历史记录。
     */
    function run(commands: unknown, coalesceKey?: string) {
        if (!editing.value) {
            return false
        }
        try {
            const next = applyDrawingCommands(scene.value, commands, catalog())
            const now = Date.now()
            if (coalesceKey && coalescing?.key === coalesceKey && now - coalescing.at < COALESCE_MILLIS) {
                coalescing.at = now
                scene.value = next
                error.value = ''
                return true
            }
            coalescing = coalesceKey ? { key: coalesceKey, at: now } : undefined
            replace(next)
            return true
        } catch (cause) {
            showError(cause)
            return false
        }
    }

    /**
     * 「加一颗图元」的完整指令批次：落点被画布夹走时，先把画布撑开。
     *
     * 为什么不是无条件撑开：`clampNodePosition` 只在该夹的时候才夹。判据交给内核自己算
     * 一遍（`applyDrawingCommands` 是纯函数，不产生历史记录），落点被挪动才补一条
     * `resize`。这样「拖到边上被贴回界内」还是「画布长大」，与既有手感一致，
     * 而真正装不下的整页图元（1400×840 放进 1440×900）会得到该有的画布。
     *
     * 两条指令必须同一批提交：分两次写有一帧错位，撤销一次也只回退一半。
     */
    function placeCommand(
        node: Pick<DrawingNode, 'id' | 'symbol' | 'x' | 'y'> & Partial<DrawingNode>,
        spot: { x: number; y: number }
    ): DrawingCommand[] {
        const add: DrawingCommand = { op: 'add', node }
        const size = sizeOf(node, catalog(), findSymbol(node.symbol ?? '', catalog()))
        const clampKeeps = (() => {
            try {
                const preview = applyDrawingCommands(scene.value, [add], catalog())
                const placed = preview.nodes.find((item) => item.id === node.id)
                return placed !== undefined && placed.x === spot.x && placed.y === spot.y
            } catch {
                // 校验失败交给 `run()` 报同一条错，这里不吞也不放大。
                return true
            }
        })()
        if (clampKeeps) {
            return [add]
        }
        const canvasSize = canvasForSpot({ spot: { ...spot, ...size }, scene: scene.value })
        if (canvasSize.grown) {
            return [{ op: 'resize', width: canvasSize.width, height: canvasSize.height }, add]
        }
        // 已到 8192 上限：撑不开了，落点只能被夹（`run()` 里仍会照常放下）。
        return [add]
    }

    function add(code: string, position?: { x: number; y: number }) {
        if (!editing.value) {
            return
        }
        const id = newId('node')
        const definition = findSymbol(code, catalog())
        // 落点必须**不和已有图元重叠**。
        //
        // 早先是 `180 + n*24 / 140 + n*24` 的步进：24px 对 128 见方的小图元勉强够，
        // 但对「查询分页表格」(1040×640) 与「左树右表」(1400×840) 等于原地叠加 ——
        // 连点两下只看得见最后一颗，用户会以为「另一个没加上」，而在运行态那就是
        // 「一坨东西强行充当画面」。判据见 `composition/placement.mjs`：矩形相交就
        // 右排，行尾换行。
        const spot = freeSpotOf({
            candidate: position ?? { x: 180, y: 140 },
            size: definition,
            occupied: [...scene.value.nodes, ...(scene.value.shapes ?? [])].map((node) => {
                // 画布节点**不存** width/height（尺寸来自图元定义），所以这里必须按
                // 各自的 symbol 回查目录。用新图元的尺寸兜底会让「大盖小」的判定失效：
                // 早先就是这么写的，于是 1400×840 的左树右表被 1040×640 的表格盖住
                // 仍然算「不重叠」。
                const own = sizeOf(node, catalog(), definition)
                return {
                    x: Number(node.x) || 0,
                    y: Number(node.y) || 0,
                    width: own.width,
                    height: own.height
                }
            }),
            scene: scene.value
        })
        const node: Pick<DrawingNode, 'id' | 'symbol' | 'x' | 'y'> & Partial<DrawingNode> = {
            id,
            symbol: code,
            ...(definition.composition ? { symbolSnapshot: JSON.parse(JSON.stringify(definition)) } : {}),
            // 项目图元没有 symbols.<code> 词条，默认名称取图元自己的名称。
            label: defaultSymbolLabel(code, findSymbol(code, catalog()), t, hasKey),
            x: spot.x,
            y: spot.y
        }
        const commands = placeCommand(node, spot)
        if (run(commands)) {
            selectedId.value = id
            // 画布刚被撑开（装不下这颗图元），旧视口一定看不全 —— 取一次 contain，
            // 让整张新画布（连同刚放下的这颗）一眼可见。作者此刻关心的就是「它加上了吗」。
            if (commands.some((command) => command.op === 'resize')) {
                void nextTick(() => canvas.value?.fit())
            }
        }
    }

    function addShape(kind: ShapeKind, position?: { x: number; y: number }) {
        const id = newId('shape')
        const offset = ((scene.value.shapes?.length ?? 0) % 5) * 24
        const shape = {
            id,
            kind,
            x: Math.round(position?.x ?? 180 + offset),
            y: Math.round(position?.y ?? 140 + offset),
            ...(kind === 'text' ? { text: t('shapes.text'), fill: '#d8e7f0', stroke: 'none' } : {})
        }
        if (run([{ op: 'addShape', shape }])) {
            selectedId.value = id
        }
    }

    function updateShape(patch: Partial<Omit<DrawingShape, 'id' | 'kind'>>) {
        if (selectedShape.value) {
            run([{ op: 'updateShape', id: selectedShape.value.id, patch }])
        }
    }

    function update(patch: Partial<DrawingNode>, coalesceKey?: string) {
        if (selected.value) {
            run([{ op: 'update', id: selected.value.id, patch }], coalesceKey)
        }
    }

    function select(id: string) {
        selectedId.value = id
        if (!connecting.value || !id) {
            return
        }
        if (!sourceId.value || sourceId.value === id) {
            sourceId.value = id
            return
        }
        const from = scene.value.nodes.find((node) => node.id === sourceId.value)
        const to = scene.value.nodes.find((node) => node.id === id)
        if (!from || !to) {
            sourceId.value = id
            return
        }
        const symbols = catalog()
        const fromPort = drawingPorts(from, symbols).from
        const toPort = drawingPorts(to, symbols).to
        if (!fromPort || !toPort) {
            showError(new DrawingError('missingPort'))
            return
        }
        const changed = connectMany([{
            from: { node: from.id, port: fromPort },
            to: { node: to.id, port: toPort }
        }])
        if (changed) {
            connecting.value = false
            sourceId.value = ''
        }
    }

    function connectMany(pairs: readonly ConnectionPair[]) {
        if (!pairs.length) {
            return false
        }
        const commands: DrawingCommand[] = pairs.map((pair) => ({
            op: 'connect',
            id: newId('line'),
            ...pair
        }))
        return run(commands)
    }

    function toggleConnect() {
        if (!editing.value) {
            return
        }
        connecting.value = !connecting.value
        sourceId.value = connecting.value ? selected.value?.id ?? '' : ''
    }

    function remove() {
        if (selectedId.value) {
            run([{ op: 'remove', id: selectedId.value }])
        }
    }

    function duplicate() {
        if (selectedShape.value) {
            const shape = selectedShape.value
            const id = newId('shape')
            if (
                run([
                    {
                        op: 'addShape',
                        shape: { ...shape, id, x: shape.x + 32, y: shape.y + 32 }
                    }
                ])
            ) {
                selectedId.value = id
            }
            return
        }
        // 先收窄成局部常量：`selected.value` 在下面的 map 回调里会被 TS 重新当成可空。
        const current = selected.value
        if (!current) {
            return
        }
        const id = newId('node')
        // 复制同样要走「不重叠」：`+32` 对 1040×640 的页面布局图元等于原地叠一份，
        // 用户看到的是「按了复制没反应」（实际是选中的还是上面那颗）。
        const spot = freeSpotOf({
            candidate: { x: current.x + 32, y: current.y + 32 },
            size: findSymbol(current.symbol, catalog()),
            occupied: [...scene.value.nodes, ...(scene.value.shapes ?? [])].map((object) => {
                const own = sizeOf(object, catalog(), findSymbol(current.symbol, catalog()))
                return {
                    x: Number(object.x) || 0,
                    y: Number(object.y) || 0,
                    width: own.width,
                    height: own.height
                }
            }),
            scene: scene.value
        })
        const node = { ...current, id, x: spot.x, y: spot.y }
        const commands = placeCommand(node, spot)
        if (run(commands)) {
            selectedId.value = id
            if (commands.some((command) => command.op === 'resize')) {
                void nextTick(() => canvas.value?.fit())
            }
        }
    }

    function undo() {
        const previous = past.value.at(-1)
        if (!previous) {
            return
        }
        future.value = [...future.value, scene.value]
        past.value = past.value.slice(0, -1)
        scene.value = previous
        // 属性撤销后对象仍存在时保留选中，浮动表单可以继续编辑。
        if (
            ![...previous.nodes, ...(previous.shapes ?? [])].some(
                (object) => object.id === selectedId.value
            )
        ) {
            selectedId.value = ''
        }
        connecting.value = false
    }

    function redo() {
        const next = future.value.at(-1)
        if (!next) {
            return
        }
        past.value = [...past.value, scene.value]
        future.value = future.value.slice(0, -1)
        scene.value = next
        if (![...next.nodes, ...(next.shapes ?? [])].some((object) => object.id === selectedId.value)) {
            selectedId.value = ''
        }
        connecting.value = false
    }

    function download(content: string, filename: string, type: string) {
        const url = URL.createObjectURL(new Blob([content], { type }))
        const link = document.createElement('a')
        link.href = url
        link.download = filename
        link.click()
        setTimeout(() => URL.revokeObjectURL(url), 1000)
    }

    function save() {
        const content = JSON.stringify(scene.value, null, 2)
        download(content, 'industrial-drawing.scada', 'application/json')
        if (!managed) {
            saved.value = JSON.stringify(scene.value)
        }
    }

    function exportSvg() {
        download(exportSceneSvg(scene.value, catalog()), 'industrial-drawing.svg', 'image/svg+xml')
    }

    function exportSymbol() {
        if (!selected.value) {
            return
        }
        download(
            exportSymbolSvg(selected.value.symbol, selected.value.state, [nodeSymbol(selected.value, catalog())]),
            selected.value.symbol + '.svg',
            'image/svg+xml'
        )
    }

    async function open(file?: File) {
        if (!file) {
            return
        }
        try {
            if (file.size > 2 * 1024 * 1024) {
                throw new Error(t('fileTooLarge'))
            }
            const next = validateScene(repairedLabels(JSON.parse(await file.text())), catalog())
            if (dirty.value && !window.confirm(t('clearConfirm'))) {
                return
            }
            replace(next)
            if (!managed) {
                saved.value = JSON.stringify(next)
            }
            connecting.value = false
            await nextTick()
            canvas.value?.fit()
        } catch (cause) {
            showError(cause)
        }
    }

    function beforeUnload(event: BeforeUnloadEvent) {
        if (dirty.value) {
            event.preventDefault()
            event.returnValue = ''
        }
    }
    onMounted(() => window.addEventListener('beforeunload', beforeUnload))
    onBeforeUnmount(() => window.removeEventListener('beforeunload', beforeUnload))
    onBeforeRouteLeave(() => managed || !dirty.value || window.confirm(t('leaveConfirm')))

    /** 修掉历史图纸里把 i18n key 当名称存下来的 label；用户改过的名称不动。 */
    function repairedLabels(document: DrawingScene) {
        const catalogValue = catalog()
        return {
            ...document,
            nodes: document.nodes.map((node) => ({
                ...node,
                label: repairSymbolLabel(
                    node.label,
                    node.symbol,
                    catalogValue.find((entry) => entry.code === node.symbol),
                    t,
                    hasKey
                )
            }))
        }
    }

    function resetScene(document: DrawingScene) {
        scene.value = validateScene(repairedLabels(document), catalog())
        saved.value = JSON.stringify(scene.value)
        past.value = []
        future.value = []
        selectedId.value = ''
        connecting.value = false
        error.value = ''
        void nextTick(() => canvas.value?.fit())
    }

    /**
     * 改整张画面的底色。`undefined` = 回到「跟随主题」。
     *
     * 单开一条而不是塞进 `run()` 的绘图指令：底色是**图纸属性**，不是图元操作，不该与
     * add/update/remove 共享指令词汇（那套指令会被 AI 与导入文件写出来，一放开就等于
     * 允许外部文件改画布局部外观）。仍然走 `replace()`，所以进撤销栈、会把 `dirty`
     * 置上、保存后 `saved` 才对齐 —— 与其它编辑动作同一套生命周期。
     */
    function setBackground(value: string | undefined) {
        if (!editing.value) return false
        try {
            const { background: _previous, ...rest } = scene.value
            const next = validateScene(
                value === undefined ? rest : { ...rest, background: value },
                catalog()
            )
            coalescing = undefined
            replace(next)
            return true
        } catch (cause) {
            showError(cause)
            return false
        }
    }

    function markSaved(document: DrawingScene) {
        saved.value = JSON.stringify(validateScene(document, catalog()))
    }

    // 导入与 AI 预览确认都作为一次编辑，不能用清空历史的 resetScene。
    function applyDocument(document: unknown) {
        if (!editing.value) return false
        try {
            const next = validateScene(document, catalog())
            coalescing = undefined
            replace(next)
            connecting.value = false
            void nextTick(() => canvas.value?.fit())
            return true
        } catch (cause) {
            showError(cause)
            return false
        }
    }

    return {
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
    }
}
