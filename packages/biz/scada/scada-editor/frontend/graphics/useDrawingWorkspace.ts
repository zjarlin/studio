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
import { onBeforeRouteLeave } from 'vue-router'

type Translator = (key: string) => string

// getRandomValues 在内网 HTTP 页面也可用，避免 randomUUID 的安全上下文限制。
function newId(prefix: string) {
    const bytes = crypto.getRandomValues(new Uint8Array(12))
    return prefix + '-' + Array.from(bytes, (value) => value.toString(16).padStart(2, '0')).join('')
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

    function add(code: string, position?: { x: number; y: number }) {
        if (!editing.value) {
            return
        }
        const offset = (scene.value.nodes.length % 5) * 24
        const id = newId('node')
        const definition = findSymbol(code, catalog())
        const command: DrawingCommand = {
            op: 'add',
            node: {
                id,
                symbol: code,
                ...(definition.composition ? { symbolSnapshot: JSON.parse(JSON.stringify(definition)) } : {}),
                // 项目图元没有 symbols.<code> 词条，默认名称取图元自己的名称。
                label: defaultSymbolLabel(code, findSymbol(code, catalog()), t, hasKey),
                x: Math.round(position?.x ?? 180 + offset),
                y: Math.round(position?.y ?? 140 + offset)
            }
        }
        if (run([command])) {
            selectedId.value = id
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
        const fromPorts = nodeSymbol(from, catalog()).ports
        const toPorts = nodeSymbol(to, catalog()).ports
        const fromPort = fromPorts.find((port) => port.id === 'out') || fromPorts[0]
        const toPort = toPorts.find((port) => port.id === 'in') || toPorts[0]
        if (!fromPort || !toPort) {
            showError(new DrawingError('missingPort'))
            return
        }
        const changed = run([
            {
                op: 'connect',
                id: newId('line'),
                from: { node: from.id, port: fromPort.id },
                to: { node: to.id, port: toPort.id }
            }
        ])
        if (changed) {
            connecting.value = false
            sourceId.value = ''
        }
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
        if (!selected.value) {
            return
        }
        const id = newId('node')
        const node = {
            ...selected.value,
            id,
            x: selected.value.x + 32,
            y: selected.value.y + 32
        }
        if (run([{ op: 'add', node }])) {
            selectedId.value = id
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
