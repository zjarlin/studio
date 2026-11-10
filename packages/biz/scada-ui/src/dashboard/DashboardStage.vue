<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { Frame, Group, Image, Path, Rect, Text } from 'leafer-ui'
import { findSymbol, symbolPalette, type SymbolState } from '../graphics/catalog.mjs'
import {
  isHtmlSymbol,
  resolveSymbolHtml
} from '../../../../common/canvas-kernel/src/template/symbol-runtime.mjs'
import { htmlSymbolDataUrl } from '../../../../common/canvas-kernel/src/template/html-symbol.mjs'
import { connectionPath, type DrawingNode, type DrawingScene } from '../graphics/scene.mjs'
import type { DrawingReading } from '../graphics/runtime.mjs'
import CanvasSurface from '../../../../common/canvas-kernel/src/core/CanvasSurface.vue'
import type { DashboardDocument, DashboardRect, DashboardWidget } from './dashboard.mjs'
import { chartMarkup } from './charts.mjs'

// 大屏渲染分三层，浏览器与 Electron 共用同一份实现：
//   1) Leafer world：SYMBOL / SCREEN_REF / CHART 三类「图形」组件，与组态画面共用同一套图元解释；
//   2) DOM overlay：METRIC / TEXT / CLOCK 三类「文本」组件，保留原字号与字体度量；
//   3) 编辑叠加线：选中边框与四角手柄的命中区（DOM），驱动 Leafer 编辑器与几何提交。
// 为什么文本走 overlay：Leafer 文本会随 world 缩放重新做字体度量，字号/换行会变；
// overlay 用与旧实现完全相同的 canvasStyle transform，字体渲染与缩放行为逐像素保持一致。
type CanvasSurfaceHandle = InstanceType<typeof CanvasSurface>

const props = withDefaults(
  defineProps<{
    dashboard: DashboardDocument
    mode?: 'edit' | 'run'
    selectedId?: string
    now?: number
    /** 组件读数：SYMBOL 取运行状态，METRIC 取数值文本。 */
    readings?: Record<string, DrawingReading>
    /** 组件图表数据，直接交给图表面板；未提供时显示空态。 */
    charts?: Record<string, Record<string, unknown>>
    /** 组态画面场景：画面引用组件按节点实时状态渲染。 */
    screens?: Record<string, DrawingScene>
    /** 画面内节点读数，由宿主用组态运行态同一套语义解析后注入。 */
    screenReadings?: Record<string, Record<string, DrawingReading>>
    editing?: boolean
  }>(),
  {
    mode: 'run',
    selectedId: '',
    now: 0,
    readings: () => ({}),
    charts: () => ({}),
    screens: () => ({}),
    screenReadings: () => ({}),
    editing: false
  }
)
const emit = defineEmits<{
  select: [id: string]
  rect: [payload: { id: string; rect: DashboardRect }]
}>()

const host = ref<HTMLElement>()
const canvas = ref<CanvasSurfaceHandle>()
const scale = ref(1)
let observer: ResizeObserver | undefined
let redraw = 0
// Leafer 侧「组件 id → 组件 group」；手柄命中区读它反算世界坐标，避免自定义拖拽。
let objects = new Map<string, Group>()

function measure() {
  const width = host.value?.clientWidth ?? 0
  if (width > 0) {
    scale.value = width / props.dashboard.canvas.width
  }
}

const worldWidth = computed(() => props.dashboard.canvas.width)
const worldHeight = computed(() => props.dashboard.canvas.height)

/** overlay 与旧的 .dashboard-canvas 同尺寸同缩放，文本组件的位置与字号因此逐像素不变。 */
function overlayStyle() {
  return {
    width: `${worldWidth.value}px`,
    height: `${worldHeight.value}px`,
    transform: `scale(${scale.value})`
  }
}

const gridStyle = computed(() => {
  const step = props.dashboard.canvas.grid
  return {
    backgroundImage: `linear-gradient(rgba(59,130,246,.10) 1px, transparent 1px), linear-gradient(90deg, rgba(59,130,246,.10) 1px, transparent 1px)`,
    backgroundSize: `${step}px ${step}px`
  }
})

function widgetStyle(widget: DashboardWidget, index: number) {
  const [x, y, width, height] = widget.rect
  return {
    left: `${x}px`,
    top: `${y}px`,
    width: `${width}px`,
    height: `${height}px`,
    zIndex: index + 1
  }
}

/** 文本类组件保留 DOM 渲染（见文件头注释），其余走 Leafer。 */
function isOverlayWidget(widget: DashboardWidget) {
  return widget.type === 'METRIC' || widget.type === 'TEXT' || widget.type === 'CLOCK'
}

const overlayWidgets = computed(() =>
  props.dashboard.widgets
    .map((widget, index) => ({ widget, index }))
    .filter((entry) => isOverlayWidget(entry.widget))
)

const selectedOverlay = computed(() =>
  overlayWidgets.value.find((entry) => entry.widget.id === props.selectedId)
)

// 文本组件不在 Leafer world 里，选中时不能把它的 id 交给底座（底座会因查不到对象而 cancel）。
// 因此底座的 selectedId 只在「当前选中的是图形组件」时透传。
const canvasSelectedId = computed(() => {
  const widget = props.dashboard.widgets.find((item) => item.id === props.selectedId)
  return widget && !isOverlayWidget(widget) ? props.selectedId : ''
})

function onCanvasSelect(id: string) {
  // 文本组件的选中由 overlay 维护；这里只在 Leafer 选中变化时向上汇报，
  // 且选中被清空（'' ）时不覆盖仍在选中文本组件的宿主状态。
  if (!id && selectedOverlay.value) return
  emit('select', id)
}

function symbolState(widget: DashboardWidget): SymbolState {
  if (props.mode !== 'run') return 'idle'
  // 未绑定、无数据、坏质量、过期都落到离线态，不保留设计色。
  return props.readings[widget.id]?.state ?? 'offline'
}

/** 运行态节点状态覆盖：命中 screenReadings 时替换节点 state，其余保持画面上的设计态。 */
function screenNodes(viewId: string | undefined, scene: DrawingScene): DrawingNode[] {
  if (!viewId || props.mode !== 'run') return scene.nodes
  const readings = props.screenReadings[viewId]
  if (!readings) return scene.nodes
  return scene.nodes.map((node) => {
    const reading = readings[node.id]
    return reading ? { ...node, state: reading.state } : node
  })
}

function escapeXml(value: string) {
  return String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char] ?? char
  )
}

/** 图表过渡：chartMarkup() 仍输出 SVG 串，直接作为 Image 贴到 world 上。 */
function chartImage(widget: DashboardWidget) {
  const result = chartMarkup(widget.chart ?? 'LINE', props.charts[widget.id] ?? {})
  const label = widget.label ? `<title>${escapeXml(widget.label)}</title>` : ''
  // 过渡方案：SHAPE 仍是 SVG 字符串，没有真实可编辑几何；后续切片再改成 Leafer 原生图元。
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${result.viewBox}" preserveAspectRatio="none" width="100%" height="100%">${label}${result.markup}</svg>`
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`
}

/** 图元取色：与 graphics/DrawingCanvas.vue 完全相同的 symbolPalette 映射。 */
function paletteColors(state: SymbolState) {
  const palette = symbolPalette(state)
  return Object.fromEntries(
    Object.entries(palette).map(([key, value]) => [key, value === 'none' ? undefined : value])
  )
}

/**
 * 图元解释的唯一路径：把 catalog 里一个 symbol 的 parts 按状态色画进给定 group。
 * SYMBOL 组件与画面节点共用它——与 graphics/DrawingCanvas.vue 的取色与循环完全一致。
 */
function paintSymbolParts(group: Group, symbol: string, state: SymbolState) {
  const colors = paletteColors(state)
  const definition = findSymbol(symbol)
  // HTML 图元与 DrawingCanvas 同一条路径：排版快照当图片绘制。
  if (isHtmlSymbol(definition)) {
    const { html } = resolveSymbolHtml(definition, {})
    if (html) {
      group.add(
        new Image({
          url: htmlSymbolDataUrl({
            html,
            width: definition.width,
            height: definition.height,
            palette: symbolPalette(state)
          }),
          x: 0,
          y: 0,
          width: definition.width,
          height: definition.height,
          objectFit: 'contain'
        })
      )
    }
    return
  }
  for (const part of definition.parts) {
    if (part.text !== undefined) {
      group.add(
        new Text({
          text: part.text,
          x: 0,
          y: part.y! - part.fontSize!,
          width: 128,
          fontSize: part.fontSize,
          textAlign: 'center',
          fill: colors[part.fill ?? 'none']
        })
      )
    } else {
      group.add(
        new Path({
          path: part.d,
          fill: colors[part.fill ?? 'none'],
          stroke: colors[part.stroke ?? 'none'],
          strokeWidth: part.strokeWidth,
          strokeCap: 'round',
          strokeJoin: 'round'
        })
      )
    }
  }
}

/**
 * 把画面的一个节点画进给定父级——与 DrawingCanvas.vue 相同的图元解释路径
 * （symbolPalette 取色 + findSymbol(...).parts 循环 + 128 基准 + 标签），不另写一套。
 */
function addSceneNode(parent: Group, node: DrawingNode, editing: boolean) {
  const group = new Group({
    id: node.id,
    x: node.x,
    y: node.y,
    scaleX: node.scale,
    scaleY: node.scale,
    rotation: node.rotation,
    editable: editing,
    hitChildren: false
  })
  group.add(new Rect({ width: 128, height: 154, fill: '#00000000' }))
  paintSymbolParts(group, node.symbol, node.state)
  group.add(
    new Text({
      text: node.label,
      x: -16,
      y: 132,
      width: 160,
      fontSize: 13,
      textAlign: 'center',
      fill: '#d8e7f0'
    })
  )
  parent.add(group)
  return group
}

function drawSymbol(world: Group, widget: DashboardWidget, editing: boolean) {
  if (!widget.symbol) return undefined
  const [x, y, width, height] = widget.rect
  // rect → 元素几何：图元按 128×128 设计，非等比 rect 直接用 scaleX/scaleY 拉伸。
  const group = new Group({
    id: widget.id,
    x,
    y,
    scaleX: width / 128,
    scaleY: height / 128,
    editable: editing,
    hitChildren: false
  })
  // 与 DrawingCanvas 一致：整块 128×128 透明底保证图元任意位置都可点选、整块可拖拽。
  group.add(new Rect({ width: 128, height: 128, fill: '#00000000' }))
  paintSymbolParts(group, widget.symbol, symbolState(widget))
  world.add(group)
  return group
}

function sceneGrid(scene: DrawingScene) {
  const path: string[] = []
  for (let x = 0; x <= scene.width; x += 40) {
    path.push(`M ${x} 0 L ${x} ${scene.height}`)
  }
  for (let y = 0; y <= scene.height; y += 40) {
    path.push(`M 0 ${y} L ${scene.width} ${y}`)
  }
  return path.join(' ')
}

// 画面套画面：Frame 是带裁剪的嵌套子世界，被引用画面按 scene.width → rect 宽等比缩放进 rect。
function drawScreenRef(world: Group, widget: DashboardWidget, editing: boolean) {
  const scene = widget.viewId ? props.screens[widget.viewId] : undefined
  if (!scene) return undefined
  const [x, y, width, height] = widget.rect
  const frame = new Frame({
    id: widget.id,
    x,
    y,
    width,
    height,
    overflow: 'hide',
    fill: '#0b1526',
    editable: editing,
    hitChildren: false
  })
  const inner = new Group({ scaleX: width / scene.width, scaleY: height / scene.height })
  frame.add(inner)
  inner.add(new Rect({ width: scene.width, height: scene.height, fill: '#0f1b28' }))
  inner.add(new Path({ path: sceneGrid(scene), stroke: '#ffffff08', strokeWidth: 1, hittable: false }))
  for (const line of scene.connections) {
    inner.add(
      new Path({
        path: connectionPath(scene, line),
        stroke: '#38bdf8',
        strokeWidth: 5,
        strokeJoin: 'round',
        hittable: false
      })
    )
  }
  for (const node of screenNodes(widget.viewId, scene)) {
    addSceneNode(inner, node, editing)
  }
  world.add(frame)
  return frame
}

// CHART 过渡：把图表 SVG 串当成 Image 贴到 world 上，几何就是 rect。
function drawChart(world: Group, widget: DashboardWidget, editing: boolean) {
  const [x, y, width, height] = widget.rect
  const image = new Image({
    id: widget.id,
    url: chartImage(widget),
    x,
    y,
    width,
    height,
    editable: editing
  })
  world.add(image as unknown as Group)
  return image as unknown as Group
}

/** 底座负责重建守卫与编辑器状态；这里只负责把组件画进 world，并填充 id → group 表。 */
function draw() {
  canvas.value?.render((world, registry) => {
    objects = registry
    world.clear()
    objects.clear()
    world.add(
      new Rect({
        width: worldWidth.value,
        height: worldHeight.value,
        fill: props.dashboard.canvas.background,
        hittable: false
      })
    )
    for (const widget of props.dashboard.widgets) {
      if (isOverlayWidget(widget)) continue
      const group =
        widget.type === 'SYMBOL'
          ? drawSymbol(world, widget, props.editing)
          : widget.type === 'SCREEN_REF'
            ? drawScreenRef(world, widget, props.editing)
            : widget.type === 'CHART'
              ? drawChart(world, widget, props.editing)
              : undefined
      if (group) {
        objects.set(widget.id, group)
      }
    }
  })
}

// Vue 响应式变化后合并成一次重画，避免一帧里重复重建 world。
function scheduleDraw() {
  redraw += 1
  queueMicrotask(() => {
    redraw -= 1
    if (redraw === 0) draw()
  })
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && host.value) {
    observer = new ResizeObserver(() => {
      measure()
      scheduleDraw()
    })
    observer.observe(host.value)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = undefined
})

// 宿主回写文档（新增/删除组件、改几何、切换画面）后重画 world；重画是幂等的，编辑器会话由底座守卫。
watch(
  () => [
    props.dashboard,
    props.mode,
    props.readings,
    props.charts,
    props.screens,
    props.screenReadings,
    props.editing
  ],
  scheduleDraw
)

/** 从 Leafer 元素回读几何，按组件类型换算回 rect。 */
function rectOf(widget: DashboardWidget, object: Group): DashboardRect {
  const [x, y, width, height] = widget.rect
  const scaleX = object.scaleX ?? 1
  const scaleY = object.scaleY ?? 1
  if (widget.type === 'SYMBOL') {
    return [Math.round(object.x ?? x), Math.round(object.y ?? y), Math.round(128 * scaleX), Math.round(128 * scaleY)]
  }
  if (widget.type === 'SCREEN_REF' && widget.viewId && props.screens[widget.viewId]) {
    const scene = props.screens[widget.viewId]
    return [
      Math.round(object.x ?? x),
      Math.round(object.y ?? y),
      Math.round(scene.width * scaleX),
      Math.round(scene.height * scaleY)
    ]
  }
  return [Math.round(object.x ?? x), Math.round(object.y ?? y), Math.round(width * scaleX), Math.round(height * scaleY)]
}

// 几何提交：Leafer 元素回读 → 与编辑前的 rect 比较，只在几何真的变了才发 rect。
function commitGeometry() {
  if (!props.editing) return
  for (const widget of props.dashboard.widgets) {
    const object = canvas.value?.getObject(widget.id)
    if (!object || isOverlayWidget(widget)) continue
    const next = rectOf(widget, object)
    const [x, y, width, height] = widget.rect
    if (next.some((value, index) => Math.abs(value - [x, y, width, height][index]) > 0.5)) {
      // 与旧实现同一条语义：四元素 [x,y,w,h]，宽高不小于 24，整数。
      emit('rect', { id: widget.id, rect: [next[0], next[1], Math.max(24, next[2]), Math.max(24, next[3])] })
    }
  }
}

// 文本组件点击选中：Leafer 编辑器管不到 overlay，这里直接向上汇报选中。
function selectOverlay(id: string) {
  emit('select', id)
}

function pointToCanvas(event: PointerEvent) {
  const bounds = host.value?.getBoundingClientRect()
  if (!bounds) return { x: 0, y: 0 }
  return {
    x: (event.clientX - bounds.left) / (scale.value || 1),
    y: (event.clientY - bounds.top) / (scale.value || 1)
  }
}

// 文本组件的四角手柄：命中区在 DOM 上（像素级手感），换算成世界坐标后仍走同一条 emit('rect')，
// 与旧实现的取整和 24px 下限一致。
let resizing: { id: string; origin: DashboardRect; x: number; y: number; corner: number } | undefined

function startResize(event: PointerEvent, widget: DashboardWidget, corner: number) {
  if (!props.editing) return
  event.stopPropagation()
  const start = pointToCanvas(event)
  const origin: DashboardRect = [...widget.rect]
  resizing = { id: widget.id, origin, x: start.x, y: start.y, corner }
  const move = (moveEvent: PointerEvent) => {
    if (!resizing) return
    const current = pointToCanvas(moveEvent)
    const dx = current.x - resizing.x
    const dy = current.y - resizing.y
    const [x, y, width, height] = resizing.origin
    const next: DashboardRect =
      resizing.corner === 0
        ? [Math.round(x + dx), Math.round(y + dy), Math.round(width - dx), Math.round(height - dy)]
        : resizing.corner === 1
          ? [x, Math.round(y + dy), Math.round(width + dx), Math.round(height - dy)]
          : resizing.corner === 2
            ? [Math.round(x + dx), y, Math.round(width - dx), Math.round(height + dy)]
            : [x, y, Math.round(width + dx), Math.round(height + dy)]
    // 拖拽不允许把组件缩到不可选中；位置由画布校验决定是否越界。
    emit('rect', { id: resizing.id, rect: [next[0], next[1], Math.max(24, next[2]), Math.max(24, next[3])] })
  }
  const up = () => {
    resizing = undefined
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function metricText(widget: DashboardWidget) {
  const reading = props.readings[widget.id]
  if (!reading || reading.status !== 'good' || reading.text === undefined) return '--'
  return reading.text
}

function metricState(widget: DashboardWidget) {
  const reading = props.readings[widget.id]
  if (props.mode !== 'run') return 'idle'
  if (!reading || reading.status === 'unbound') return 'offline'
  if (reading.status !== 'good') return 'offline'
  return reading.state
}

function clockText(widget: DashboardWidget) {
  const value = new Date(props.now || Date.now())
  const pad = (input: number) => String(input).padStart(2, '0')
  const time = `${pad(value.getHours())}:${pad(value.getMinutes())}:${pad(value.getSeconds())}`
  return widget.format === 'time' ? time : `${value.getFullYear()}-${pad(value.getMonth() + 1)}-${pad(value.getDate())} ${time}`
}

defineExpose({ draw, fit: () => canvas.value?.fit() })
</script>

<template>
  <div
    ref="host"
    class="dashboard-stage"
    :style="{ aspectRatio: `${dashboard.canvas.width} / ${dashboard.canvas.height}` }"
  >
    <!-- 1) Leafer 世界：SYMBOL / SCREEN_REF / CHART；底座负责 App、缩放与编辑器。 -->
    <!-- selectedId 只透传图形组件的选中：文本组件不在 world 里，交给 overlay 自己渲染选中框。 -->
    <CanvasSurface
      ref="canvas"
      :width="dashboard.canvas.width"
      :height="dashboard.canvas.height"
      :label="dashboard.title || 'dashboard'"
      :editing="editing"
      :selected-id="canvasSelectedId"
      @ready="draw"
      @select="onCanvasSelect"
      @commit="commitGeometry"
    />
    <!-- 2) DOM overlay：METRIC / TEXT / CLOCK 与编辑叠加线；与旧 .dashboard-canvas 同尺寸同缩放。 -->
    <div class="dashboard-overlay" :class="{ 'is-editing': editing }" :style="overlayStyle()">
      <div class="dashboard-grid" :style="gridStyle"></div>
      <div
        v-for="entry in overlayWidgets"
        :key="entry.widget.id"
        class="dashboard-widget"
        :class="{ 'is-selected': editing && entry.widget.id === selectedId, 'is-editing': editing }"
        :style="widgetStyle(entry.widget, entry.index)"
        @pointerdown="editing && selectOverlay(entry.widget.id)"
      >
        <div v-if="entry.widget.type === 'METRIC'" class="widget-metric" :data-state="metricState(entry.widget)">
          <span class="widget-metric__label">{{ entry.widget.label }}</span>
          <!-- 读数文本已由绑定语义带上单位，避免重复拼接。 -->
          <strong class="widget-metric__value">{{ metricText(entry.widget) }}</strong>
        </div>
        <div
          v-else-if="entry.widget.type === 'TEXT'"
          class="widget-text"
          :style="{ fontSize: `${entry.widget.size}px`, textAlign: entry.widget.align }"
        >
          {{ entry.widget.text }}
        </div>
        <div v-else class="widget-clock">{{ clockText(entry.widget) }}</div>
      </div>
      <!-- 3) 编辑叠加线：Leafer 的选中态在 canvas 上，DOM 只补四角手柄的命中区。 -->
      <template v-if="editing && selectedOverlay">
        <div
          class="dashboard-widget is-handle-host"
          :style="widgetStyle(selectedOverlay.widget, selectedOverlay.index)"
        >
          <i
            class="widget-handle is-nw"
            data-corner="0"
            @pointerdown="startResize($event, selectedOverlay.widget, 0)"
          ></i>
          <i
            class="widget-handle is-ne"
            data-corner="1"
            @pointerdown="startResize($event, selectedOverlay.widget, 1)"
          ></i>
          <i
            class="widget-handle is-sw"
            data-corner="2"
            @pointerdown="startResize($event, selectedOverlay.widget, 2)"
          ></i>
          <i
            class="widget-handle is-se"
            data-corner="3"
            @pointerdown="startResize($event, selectedOverlay.widget, 3)"
          ></i>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
/* 大屏边界统一深色；挂载到 body 的浮层由宿主继承主题。 */
.dashboard-stage {
  position: relative;
  width: 100%;
  overflow: hidden;
  border-radius: 10px;
  border: 1px solid rgba(35, 52, 81, 0.9);
  background: #0a1020;
}

/* overlay 承接文本组件与编辑叠加线；pointer-events:none 让 Leafer 画布拿到图形组件的命中。 */
.dashboard-overlay {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: top left;
  pointer-events: none;
}

/* 编辑态：文本控件的区域可命中，用于选中与拖动四角手柄；运行态整体不吃事件。 */
.dashboard-overlay.is-editing .dashboard-widget {
  pointer-events: auto;
  cursor: move;
}

.dashboard-overlay.is-editing .dashboard-widget.is-handle-host {
  pointer-events: none;
}

.dashboard-grid {
  position: absolute;
  inset: 0;
  pointer-events: none;
}

.dashboard-widget {
  position: absolute;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
  /* 文本控件在编辑态需要接收指针以选中/拖手柄；运行态不吃事件，避免挡住画布。 */
  pointer-events: none;
}

.dashboard-widget.is-editing {
  cursor: move;
}

.dashboard-widget.is-selected {
  outline: 1.5px solid #3b82f6;
  outline-offset: 2px;
  box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.16);
}

/* 手柄宿主层：不画自身内容，只承载四角命中区。 */
.dashboard-widget.is-handle-host {
  overflow: visible;
  pointer-events: none;
}

.widget-metric {
  display: flex;
  flex-direction: column;
  gap: 4px;
  width: 100%;
  padding: 10px 14px;
  border: 1px solid rgba(59, 130, 246, 0.22);
  border-radius: 8px;
  background: linear-gradient(180deg, rgba(28, 48, 82, 0.72), rgba(12, 22, 40, 0.72));
}

.widget-metric__label {
  font-size: 13px;
  color: #9fb1ce;
}

.widget-metric__value {
  font-size: 30px;
  font-weight: 500;
  color: #eaf2ff;
  font-variant-numeric: tabular-nums;
}

.widget-metric[data-state='alarm'] .widget-metric__value {
  color: #f5a524;
}

.widget-metric[data-state='offline'] .widget-metric__value {
  color: #6c809f;
}

.widget-text {
  width: 100%;
  color: #dbe9ff;
  white-space: pre-wrap;
}

.widget-clock {
  font-size: 26px;
  color: #dbe9ff;
  font-variant-numeric: tabular-nums;
}

/* 手柄命中区保持旧实现的视觉与手感（10px 方块、外溢 5px）。 */
.widget-handle {
  position: absolute;
  width: 10px;
  height: 10px;
  border: 1px solid #3b82f6;
  border-radius: 2px;
  background: #dbe9ff;
  pointer-events: auto;
}

.widget-handle.is-nw {
  top: -5px;
  left: -5px;
  cursor: nwse-resize;
}

.widget-handle.is-ne {
  top: -5px;
  right: -5px;
  cursor: nesw-resize;
}

.widget-handle.is-sw {
  bottom: -5px;
  left: -5px;
  cursor: nesw-resize;
}

.widget-handle.is-se {
  bottom: -5px;
  right: -5px;
  cursor: nwse-resize;
}
</style>
