<script setup lang="ts">
import {
    EditorEvent,
    EditorMoveEvent,
    EditorRotateEvent,
    EditorScaleEvent
} from '@leafer-in/editor'
import {
    App,
    DragEvent,
    Group,
    PointerEvent,
    MoveEvent,
    ZoomEvent,
    type IUI,
    type IUIEvent
} from 'leafer-ui'
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { CANVAS_EVENT_TYPES, toCanvasEvent, type CanvasEventType } from '../events/event-map.mjs'
import { canvasPalette, detectCanvasTheme } from '../theme/canvas-theme.mjs'
import type { CanvasEventPayload, CanvasSurfaceHandle } from './types.ts'
import { useCanvasViewport, type CanvasViewportLayer } from './useCanvasViewport.ts'
import { fitCanvasView, focusCanvasView } from './viewport.mjs'

// 通用 Leafer 画布底座：只负责 App / world / editor / 缩放 / 坐标 / 生命周期 / ResizeObserver。
// 它不认识图元、连线、量程等任何业务概念；上层通过 render 回调把自己的元素画进 world，
// 并自行负责派生图形（如连线）重算与几何提交。
// 浏览器与 Electron 共用同一份实现，且与 DOM 布局无关（Leafer 只画 canvas）。
const props = withDefaults(
    defineProps<{
        /** 世界坐标系尺寸，用于 fit 居中。 */
        width: number
        height: number
        /** role="application" 的 aria-label。 */
        label: string
        /** 是否允许编辑器选中与变换；同时决定 editor.visible 与对象的 editable。 */
        editing: boolean
        /** 当前选中的对象 id，供上层与画布同步选中态。 */
        selectedId?: string
        /**
         * 自动适配策略（挂载与 ResizeObserver 时生效）：
         * contain 保留整页并留白；cover 铺满视口并从左上对齐（超出部分可平移查看）；
         * width 只按宽度铺满。显式调用 fit() 始终是 contain，用于「适应画布」。
         */
        fitMode?: 'contain' | 'cover' | 'width'
        fitGap?: number
    }>(),
    { selectedId: '', fitMode: 'contain' }
)

const emit = defineEmits<{
    /** 编辑器选中变化；id 为空表示取消选中。 */
    select: [id: string]
    /** 编辑器 Move/Scale/Rotate：几何在视觉上变了，提示上层重算派生图形。 */
    reshape: []
    /** 一次拖拽结束，提示上层提交几何。 */
    commit: []
    /** App 与 world 已就绪，上层应在此渲染自己的元素。 */
    ready: []
    /** 运行态图元事件；设计态不派发，动作语义由宿主或插件解释。 */
    viewport: [value: { x: number; y: number; scale: number }]
    event: [payload: CanvasEventPayload]
    /** 设计态双击图元：宿主打开属性面板，不把双击当成运行期动作。 */
    open: [nodeId: string]
}>()

const surface = ref<HTMLDivElement>()
let app: App | undefined
const editorStroke = canvasPalette(detectCanvasTheme()).accent
let world: Group | undefined
let observer: ResizeObserver | undefined
let rebuilding = false
let lastViewport = ''
// 原生缩放、平移和程序化 fit/zoom 共同驱动组件层。
function emitViewport() {
    const layer = app?.tree.zoomLayer
    if (!layer) return
    const value = {
        x: layer.x ?? 0,
        y: layer.y ?? 0,
        scale: layer.scaleX ?? 1
    }
    const key = `${value.x},${value.y},${value.scale}`
    if (key !== lastViewport) {
        lastViewport = key
        emit('viewport', value)
    }
}
const objects = new Map<string, Group>()

function worldGroup() {
    return world
}

function getObject(id: string) {
    return objects.get(id)
}

function resolveNodeId(target: IUI | undefined) {
    let current = target
    while (current && current !== world) {
        if (current.id && objects.get(current.id) === current) {
            return current.id
        }
        current = current.parent as IUI | undefined
    }
    return ''
}

function dispatch(
    type: CanvasEventType,
    nodeId: string,
    value?: unknown,
    pointer?: { x: number; y: number }
) {
    if (props.editing || !nodeId || !CANVAS_EVENT_TYPES.includes(type)) {
        return
    }
    emit('event', { type, nodeId, value, pointer })
}

function onNativeEvent(event: IUIEvent) {
    const type = toCanvasEvent(event.type ?? '')
    const nodeId = resolveNodeId(event.target as IUI | undefined)
    if (!type || !nodeId) {
        return
    }
    if (props.editing) {
        // 设计态点击打开宿主表单；关闭后点击同一个对象也能重开，不派发业务事件。
        if (type === 'CLICK' || type === 'DOUBLE_CLICK') {
            emit('open', nodeId)
        }
        return
    }
    const pointer = world ? event.getInnerPoint?.(world) : undefined
    dispatch(type, nodeId, undefined, pointer)
}

// 一次受守卫的重建：清空与重画由 renderer 负责，底座负责取消当前编辑器会话、
// 恢复 editor.visible 与选中态，并在重建期间屏蔽 self-noise 事件。
function render(renderer: (world: Group, objects: Map<string, Group>) => void) {
    if (!app || !world) {
        return
    }
    rebuilding = true
    try {
        app.editor.cancel()
        renderer(world, objects)
        app.editor.visible = props.editing
        select(props.selectedId)
    } finally {
        rebuilding = false
    }
}

function select(id: string) {
    if (!app) {
        return
    }
    const target = objects.get(id)
    if (target && props.editing) {
        app.editor.select(target)
    } else {
        app.editor.cancel()
    }
}

function applyFit(mode: 'contain' | 'cover' | 'width') {
    if (!app?.tree || !surface.value || !surface.value.clientWidth) {
        return
    }
    const { clientWidth: width, clientHeight: height } = surface.value
    // 具体的缩放/偏移计算在 viewport.mjs 的纯函数里，测试可直接校验三种模式。
    const view = fitCanvasView({
        viewportWidth: width,
        viewportHeight: height,
        contentWidth: props.width,
        contentHeight: props.height,
        mode,
        gap: props.fitGap
    })
    app.tree.zoomLayer.set({ scaleX: view.scale, scaleY: view.scale, x: view.x, y: view.y })
    emitViewport()
}

/** 用户动作「适应画布」：始终回到整页居中，不跟随自动适配策略。 */
function fit() {
    applyFit('contain')
}

/** 把世界坐标里的矩形聚焦到视口中央；业务层只提供几何，不重复算缩放/平移。 */
function focus(bounds: { x: number; y: number; width: number; height: number }, options?: { gap?: number; maxScale?: number }) {
    if (!app?.tree || !surface.value || !surface.value.clientWidth) return
    const view = focusCanvasView({
        viewportWidth: surface.value.clientWidth,
        viewportHeight: surface.value.clientHeight,
        bounds,
        gap: options?.gap,
        maxScale: options?.maxScale
    })
    app.tree.zoomLayer.set({ scaleX: view.scale, scaleY: view.scale, x: view.x, y: view.y })
    emitViewport()
}

/** 挂载与容器尺寸变化时的自动适配；不由用户按钮触发。 */
function autoFit() {
    applyFit(props.fitMode)
}

const {
    panning,
    zoom,
    onWheel,
    onPointerDown,
    stop: stopViewport
} = useCanvasViewport({
    layer: () => app?.tree?.zoomLayer as CanvasViewportLayer | undefined,
    surface: () => surface.value,
    onViewport: emitViewport
})

function point(clientX: number, clientY: number) {
    const bounds = surface.value!.getBoundingClientRect()
    return world!.getInnerPoint({
        x: clientX - bounds.left,
        y: clientY - bounds.top
    })
}

onMounted(() => {
    app = new App({
        view: surface.value!,
        tree: { type: 'design' },
        editor: {
            editSize: 'scale',
            lockRatio: true,
            flipable: false,
            skewable: false,
            multipleSelect: false,
            // 图元设置了 dragBounds 时，拖动过程中就限制在页面内，不等松手再回弹。
            dragLimitAnimate: false,
            stroke: editorStroke,
            pointSize: 8
        }
    })
    world = new Group()
    app.tree!.add(world)
    app.editor.on(EditorEvent.SELECT, () => {
        if (rebuilding) {
            return
        }
        const selected = app!.editor.list[0] as IUI | undefined
        emit('select', selected?.id || '')
    })
    for (const event of [EditorMoveEvent.MOVE, EditorScaleEvent.SCALE, EditorRotateEvent.ROTATE]) {
        app.editor.on(event, () => {
            if (rebuilding) {
                return
            }
            emit('reshape')
        })
    }
    app.on(DragEvent.END, () =>
        queueMicrotask(() => {
            if (rebuilding) {
                return
            }
            emit('commit')
        })
    )
    for (const event of [
        PointerEvent.TAP,
        PointerEvent.DOUBLE_TAP,
        PointerEvent.DOWN,
        PointerEvent.UP,
        PointerEvent.ENTER,
        PointerEvent.LEAVE
    ]) {
        app.on(event, onNativeEvent)
    }
    observer = new ResizeObserver(autoFit)
    observer.observe(surface.value!)
    emit('ready')
    autoFit()
    for (const event of [MoveEvent.MOVE, ZoomEvent.ZOOM]) {
        app.on(event, () => queueMicrotask(emitViewport))
    }
})
onActivated(() => {
    app?.start()
    requestAnimationFrame(autoFit)
})
onDeactivated(() => app?.stop())
watch(
    () => props.editing,
    (editing) => {
        if (!app) {
            return
        }
        app.editor.visible = editing
        for (const object of objects.values()) {
            object.editable = editing
        }
    }
)
watch(
    [() => props.fitMode, () => props.fitGap],
    () => autoFit()
)
watch(
    () => props.selectedId,
    (id) => {
        if (app?.editor.list[0]?.id !== id) {
            select(id)
        }
    }
)
onBeforeUnmount(() => {
    stopViewport()
    observer?.disconnect()
    app?.destroy()
})

const handle = {
    fit,
    focus,
    zoom,
    point,
    world: worldGroup,
    render,
    dispatch,
    select,
    objects,
    getObject
} satisfies CanvasSurfaceHandle
defineExpose(handle)
</script>

<template>
    <!-- .drawing-surface 是宿主 E2E 与工作台依赖的稳定锚点（绝对铺满父容器）。 -->
    <div ref="surface" class="drawing-surface" :class="{ 'is-panning': panning }" role="application" :aria-label="label"
        @wheel="onWheel" @pointerdown.capture="onPointerDown" />
</template>

<style scoped>
.drawing-surface {
    position: absolute;
    inset: 0;
    overflow: hidden;
}

.drawing-surface.is-panning {
    cursor: grabbing;
}
</style>
