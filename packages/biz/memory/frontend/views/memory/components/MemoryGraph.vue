<script setup lang="ts">
import { UiButton, UiAlert, UiEmpty } from '@zjarlin/ui-overlay'
/**
 * 记忆关系图：确定性布局 + 缩放/拖拽。
 *
 * 为什么是 SVG 而不是画布库：旧插件就是 SVG，节点上限 200，交互只有
 * 「缩放、拖拽、点开条目」。为这点需求引入力导向库，会把「相同输入相同坐标」
 * 换成随机种子，也会把键盘可达性（每个节点是 `<g role="button">`）丢掉。
 *
 * 缩放用 `viewBox` 而不是 CSS transform：文字与描边一起缩，视觉一致；
 * 拖拽节点只改本地坐标，不回写后端（图谱是读模型）。
 */
import { computed, reactive, ref } from 'vue'
import type { MemoryEdge, MemoryNode } from '@zjarlin/memory-ui/shared'
import { layoutGraph, SCENE_HEIGHT, SCENE_WIDTH } from '../public'
import type { GraphDrag, GraphSurface } from '../public'

defineOptions({ name: 'MemoryGraph' })

const props = defineProps<{
  nodes: readonly MemoryNode[]
  edges: readonly MemoryEdge[]
  truncated: boolean
}>()
const emit = defineEmits<{ select: [nodeId: string] }>()

const surface = reactive<GraphSurface>({ view: { x: 0, y: 0, w: SCENE_WIDTH, h: SCENE_HEIGHT }, moved: {} })
const svgRef = ref<SVGSVGElement | null>(null)
const drag = ref<GraphDrag | null>(null)

const layout = computed(() => {
  const base = layoutGraph(props.nodes, props.edges)
  const positions = new Map<string, { x: number; y: number }>()
  for (const node of props.nodes) {
    const moved = surface.moved[node.id]
    const point = moved ?? base.get(node.id) ?? { x: SCENE_WIDTH / 2, y: SCENE_HEIGHT / 2 }
    positions.set(node.id, point)
  }
  return positions
})

const edgesOf = computed(() => props.edges
  .map((edge) => {
    const source = layout.value.get(edge.source)
    const target = layout.value.get(edge.target)
    return source === undefined || target === undefined ? null : { edge, source, target }
  })
  .filter((item): item is { edge: MemoryEdge; source: { x: number; y: number }; target: { x: number; y: number } } => item !== null))

const nodesOf = computed(() => props.nodes.map((node) => ({
  node,
  point: layout.value.get(node.id) ?? { x: SCENE_WIDTH / 2, y: SCENE_HEIGHT / 2 },
  label: [...node.title].slice(0, 16).join(''),
})))

const viewBox = computed(() => `${surface.view.x} ${surface.view.y} ${surface.view.w} ${surface.view.h}`)

function zoom(factor: number): void {
  const { view } = surface
  const width = Math.min(3200, Math.max(160, view.w * factor))
  const height = width * 0.75
  surface.view = {
    x: view.x + (view.w - width) / 2,
    y: view.y + (view.h - height) / 2,
    w: width,
    h: height,
  }
}

function reset(): void {
  surface.view = { x: 0, y: 0, w: SCENE_WIDTH, h: SCENE_HEIGHT }
  surface.moved = {}
}

function toScene(event: PointerEvent): { x: number; y: number } {
  const svg = svgRef.value
  if (svg === null) return { x: 0, y: 0 }
  const point = new DOMPoint(event.clientX, event.clientY)
  const matrix = svg.getScreenCTM()
  if (matrix === null) return { x: 0, y: 0 }
  const scene = point.matrixTransform(matrix.inverse())
  return { x: scene.x, y: scene.y }
}

function onPointerDown(event: PointerEvent, nodeId?: string): void {
  if (event.button !== 0) return
  const at = toScene(event)
  const current = nodeId === undefined ? null : layout.value.get(nodeId) ?? null
  drag.value = current === null || nodeId === undefined
    ? { kind: 'pan', id: '', startX: at.x, startY: at.y, originX: surface.view.x, originY: surface.view.y, moved: false }
    : { kind: 'node', id: nodeId, startX: at.x, startY: at.y, originX: current.x, originY: current.y, moved: false }
  ;(event.currentTarget as Element).setPointerCapture?.(event.pointerId)
}

function onPointerMove(event: PointerEvent): void {
  const state = drag.value
  if (state === null) return
  const at = toScene(event)
  const dx = at.x - state.startX
  const dy = at.y - state.startY
  if (Math.abs(dx) + Math.abs(dy) > 3) state.moved = true
  if (state.kind === 'node') {
    surface.moved = { ...surface.moved, [state.id]: { x: state.originX + dx, y: state.originY + dy } }
  } else {
    surface.view = { ...surface.view, x: state.originX - dx, y: state.originY - dy }
  }
}

function onPointerUp(nodeId?: string): void {
  const state = drag.value
  drag.value = null
  if (state === null) return
  if (!state.moved && nodeId !== undefined) emit('select', nodeId)
}

function onWheel(event: WheelEvent): void {
  event.preventDefault()
  zoom(event.deltaY < 0 ? 0.9 : 1.1)
}

defineExpose({ zoomIn: () => zoom(0.8), zoomOut: () => zoom(1.25), reset })
</script>

<template>
  <div class="flex flex-col gap-2">
    <div class="flex flex-wrap items-center gap-2 text-13px text-[var(--el-text-color-secondary)]">
      <span>{{ nodes.length }} 个知识节点 · {{ edges.length }} 条关系</span>
      <div class="flex gap-1">
        <UiButton size="small" @click="zoom(0.8)">放大图谱</UiButton>
        <UiButton size="small" @click="zoom(1.25)">缩小图谱</UiButton>
        <UiButton size="small" @click="reset">重置图谱视图</UiButton>
      </div>
    </div>
    <UiAlert
      v-if="truncated"
      type="info"
      :closable="false"
      title="当前图谱仅展示部分节点，可通过 Wiki 搜索其他条目。"
    />
    <UiEmpty v-if="nodes.length === 0" description="暂无知识节点" />
    <svg
      v-else
      ref="svgRef"
      :viewBox="viewBox"
      class="w-full cursor-grab touch-none rounded-lg border border-[var(--el-border-color)] bg-[var(--el-bg-color-overlay)] select-none"
      role="img"
      aria-label="记忆关系图"
      @pointerdown="onPointerDown($event)"
      @pointermove="onPointerMove"
      @pointerup="onPointerUp()"
      @pointercancel="drag = null"
      @wheel="onWheel"
    >
      <defs>
        <marker
          id="memory-graph-arrow"
          viewBox="0 0 10 10"
          refX="28"
          refY="5"
          markerWidth="6"
          markerHeight="6"
          orient="auto-start-reverse"
        >
          <path d="M 0 0 L 10 5 L 0 10 z" fill="currentColor" />
        </marker>
      </defs>
      <g
        v-for="item in edgesOf"
        :key="item.edge.id"
        class="text-[var(--el-text-color-secondary)]"
      >
        <line
          :x1="item.source.x"
          :y1="item.source.y"
          :x2="item.target.x"
          :y2="item.target.y"
          stroke="currentColor"
          stroke-width="1.5"
          marker-end="url(#memory-graph-arrow)"
        />
        <text
          :x="(item.source.x + item.target.x) / 2"
          :y="(item.source.y + item.target.y) / 2"
          text-anchor="middle"
          fill="currentColor"
          font-size="12"
        >
          {{ item.edge.relation }}
        </text>
      </g>
      <g
        v-for="item in nodesOf"
        :key="item.node.id"
        role="button"
        tabindex="0"
        class="cursor-pointer"
        :aria-label="item.node.title"
        @pointerdown.stop="onPointerDown($event, item.node.id)"
        @pointerup.stop="onPointerUp(item.node.id)"
        @keydown.enter.prevent="emit('select', item.node.id)"
        @keydown.space.prevent="emit('select', item.node.id)"
      >
        <circle
          :cx="item.point.x"
          :cy="item.point.y"
          r="22"
          fill="var(--el-bg-color)"
          stroke="currentColor"
          stroke-width="2"
          class="text-[var(--el-color-primary)]"
        />
        <text
          :x="item.point.x"
          :y="item.point.y + 40"
          text-anchor="middle"
          fill="currentColor"
          font-size="14"
        >
          {{ item.label }}
        </text>
      </g>
    </svg>
  </div>
</template>
