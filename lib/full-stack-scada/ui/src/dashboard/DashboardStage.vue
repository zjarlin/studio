<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { exportSceneSvg, exportSymbolSvg } from '../graphics/scene.mjs'
import type { DrawingScene } from '../graphics/scene.mjs'
import type { DrawingReading } from '../graphics/runtime.mjs'
import type { DashboardDocument, DashboardRect, DashboardWidget } from './dashboard.mjs'
import { chartMarkup } from './charts.mjs'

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
const scale = ref(1)
let observer: ResizeObserver | undefined
let resize: { id: string; origin: DashboardRect; x: number; y: number; corner: number } | undefined

function measure() {
  const width = host.value?.clientWidth ?? 0
  if (width > 0) {
    scale.value = width / props.dashboard.canvas.width
  }
}

onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'undefined' && host.value) {
    observer = new ResizeObserver(measure)
    observer.observe(host.value)
  }
})

onBeforeUnmount(() => {
  observer?.disconnect()
  observer = undefined
})

const canvasStyle = computed(() => ({
  width: `${props.dashboard.canvas.width}px`,
  height: `${props.dashboard.canvas.height}px`,
  background: props.dashboard.canvas.background,
  transform: `scale(${scale.value})`
}))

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

function symbolSvg(widget: DashboardWidget) {
  if (!widget.symbol) return ''
  const reading = props.readings[widget.id]
  // 未绑定、无数据、坏质量、过期都落到离线态，不保留设计色。
  const state = props.mode === 'run' ? (reading?.state ?? 'offline') : 'idle'
  return exportSymbolSvg(widget.symbol, state)
}

function screenSvg(widget: DashboardWidget) {
  const scene = widget.viewId ? props.screens[widget.viewId] : undefined
  if (!scene) return ''
  const readings = widget.viewId && props.mode === 'run' ? props.screenReadings[widget.viewId] : undefined
  const nodes = scene.nodes.map((node) => {
    const reading = readings?.[node.id]
    return reading ? { ...node, state: reading.state } : node
  })
  return exportSceneSvg({ ...scene, nodes })
}

function escapeXml(value: string) {
  return String(value).replace(
    /[&<>"']/g,
    (char) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[char] ?? char
  )
}

function chartSvg(widget: DashboardWidget) {
  const options = props.charts[widget.id] ?? {}
  const result = chartMarkup(widget.chart ?? 'LINE', options)
  const label = widget.label ? `<title>${escapeXml(widget.label)}</title>` : ''
  return `<svg viewBox="${result.viewBox}" preserveAspectRatio="none" width="100%" height="100%" role="img">${label}${result.markup}</svg>`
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

function pointToCanvas(event: PointerEvent) {
  const rect = host.value?.getBoundingClientRect()
  if (!rect) return { x: 0, y: 0 }
  return { x: (event.clientX - rect.left) / (scale.value || 1), y: (event.clientY - rect.top) / (scale.value || 1) }
}

function startDrag(event: PointerEvent, widget: DashboardWidget) {
  if (!props.editing || event.button !== 0) return
  emit('select', widget.id)
  const start = pointToCanvas(event)
  const origin: DashboardRect = [...widget.rect]
  const id = widget.id
  const move = (moveEvent: PointerEvent) => {
    const current = pointToCanvas(moveEvent)
    const next: DashboardRect = [
      Math.round(origin[0] + current.x - start.x),
      Math.round(origin[1] + current.y - start.y),
      origin[2],
      origin[3]
    ]
    emit('rect', { id, rect: next })
  }
  const up = () => {
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}

function startResize(event: PointerEvent, widget: DashboardWidget, corner: number) {
  if (!props.editing) return
  event.stopPropagation()
  const start = pointToCanvas(event)
  const origin: DashboardRect = [...widget.rect]
  resize = { id: widget.id, origin, x: start.x, y: start.y, corner }
  const move = (moveEvent: PointerEvent) => {
    if (!resize) return
    const current = pointToCanvas(moveEvent)
    const dx = current.x - resize.x
    const dy = current.y - resize.y
    const [x, y, width, height] = resize.origin
    const next: DashboardRect =
      resize.corner === 0
        ? [Math.round(x + dx), Math.round(y + dy), Math.round(width - dx), Math.round(height - dy)]
        : resize.corner === 1
          ? [x, Math.round(y + dy), Math.round(width + dx), Math.round(height - dy)]
          : resize.corner === 2
            ? [Math.round(x + dx), y, Math.round(width - dx), Math.round(height + dy)]
            : [x, y, Math.round(width + dx), Math.round(height + dy)]
    // 拖拽不允许把组件缩到不可选中；位置由画布校验决定是否越界。
    emit('rect', { id: resize.id, rect: [next[0], next[1], Math.max(24, next[2]), Math.max(24, next[3])] })
  }
  const up = () => {
    resize = undefined
    window.removeEventListener('pointermove', move)
    window.removeEventListener('pointerup', up)
  }
  window.addEventListener('pointermove', move)
  window.addEventListener('pointerup', up)
}
</script>

<template>
  <div ref="host" class="dashboard-stage" :style="{ aspectRatio: `${dashboard.canvas.width} / ${dashboard.canvas.height}` }">
    <div class="dashboard-canvas" :style="canvasStyle">
      <div class="dashboard-grid" :style="gridStyle"></div>
      <div
        v-for="(widget, index) in dashboard.widgets"
        :key="widget.id"
        class="dashboard-widget"
        :class="{ 'is-selected': editing && widget.id === selectedId, 'is-editing': editing }"
        :style="widgetStyle(widget, index)"
        @pointerdown="startDrag($event, widget)"
      >
        <div v-if="widget.type === 'SYMBOL'" class="widget-symbol" v-html="symbolSvg(widget)"></div>
        <div v-else-if="widget.type === 'SCREEN_REF'" class="widget-screen" v-html="screenSvg(widget)"></div>
        <div v-else-if="widget.type === 'CHART'" class="widget-chart" v-html="chartSvg(widget)"></div>
        <div v-else-if="widget.type === 'METRIC'" class="widget-metric" :data-state="metricState(widget)">
          <span class="widget-metric__label">{{ widget.label }}</span>
          <!-- 读数文本已由绑定语义带上单位，避免重复拼接。 -->
          <strong class="widget-metric__value">{{ metricText(widget) }}</strong>
        </div>
        <div
          v-else-if="widget.type === 'TEXT'"
          class="widget-text"
          :style="{ fontSize: `${widget.size}px`, textAlign: widget.align }"
        >
          {{ widget.text }}
        </div>
        <div v-else class="widget-clock">{{ clockText(widget) }}</div>
        <span v-if="widget.type !== 'SCREEN_REF' && widget.label" class="widget-caption">{{ widget.label }}</span>
        <template v-if="editing && widget.id === selectedId">
          <i class="widget-handle is-nw" @pointerdown="startResize($event, widget, 0)"></i>
          <i class="widget-handle is-ne" @pointerdown="startResize($event, widget, 1)"></i>
          <i class="widget-handle is-sw" @pointerdown="startResize($event, widget, 2)"></i>
          <i class="widget-handle is-se" @pointerdown="startResize($event, widget, 3)"></i>
        </template>
      </div>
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

.dashboard-canvas {
  position: absolute;
  top: 0;
  left: 0;
  transform-origin: top left;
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
}

.dashboard-widget.is-editing {
  cursor: move;
}

.dashboard-widget.is-selected {
  outline: 1.5px solid #3b82f6;
  outline-offset: 2px;
  box-shadow: 0 0 0 4px rgba(59, 130, 246, 0.16);
}

.widget-symbol,
.widget-screen,
.widget-chart {
  width: 100%;
  height: 100%;
}

.widget-symbol :deep(svg),
.widget-screen :deep(svg),
.widget-chart :deep(svg) {
  width: 100%;
  height: 100%;
  display: block;
}

.widget-screen :deep(svg) {
  background: #0b1526;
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

.widget-caption {
  position: absolute;
  bottom: 2px;
  left: 6px;
  font-size: 12px;
  color: #9fb1ce;
}

.widget-handle {
  position: absolute;
  width: 10px;
  height: 10px;
  border: 1px solid #3b82f6;
  border-radius: 2px;
  background: #dbe9ff;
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
