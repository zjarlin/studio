<script setup lang="ts">
import { onActivated, onBeforeUnmount, onDeactivated, onMounted, ref, watch } from 'vue'
import { App, Group, Path, Rect, Text, DragEvent, type IUI } from 'leafer-ui'
import {
  EditorEvent,
  EditorMoveEvent,
  EditorRotateEvent,
  EditorScaleEvent
} from '@leafer-in/editor'
import { INDUSTRIAL_SYMBOLS, findSymbol, symbolPalette, type SymbolDefinition } from './catalog.mjs'
import {
  connectionPath,
  type DrawingCommand,
  type DrawingNode,
  type DrawingScene
} from './scene.mjs'

const props = withDefaults(
  defineProps<{
    scene: DrawingScene
    selectedId: string
    editing: boolean
    label: string
    catalog?: SymbolDefinition[]
    /** 运行态才画位号量程的填充刻度：设计态不画，避免把预览当成真实读数。 */
    showFill?: boolean
    /** 高亮图元（报警定位）：只画一层描边，不改节点状态也不写文档。 */
    highlightNode?: string
  }>(),
  { catalog: () => INDUSTRIAL_SYMBOLS, showFill: false, highlightNode: '' }
)
const emit = defineEmits<{
  select: [id: string]
  change: [commands: DrawingCommand[]]
}>()
const surface = ref<HTMLDivElement>()
let app: App | undefined
let world: Group | undefined
let observer: ResizeObserver | undefined
let rebuilding = false
const objects = new Map<string, Group>()
const connectors = new Map<string, Path>()

function nodeGeometry(node: DrawingNode, group: Group) {
  return {
    ...node,
    x: group.x ?? node.x,
    y: group.y ?? node.y,
    scale: group.scaleX ?? node.scale,
    rotation: group.rotation || 0
  }
}

function updateConnections() {
  if (rebuilding) {
    return
  }
  const current = {
    ...props.scene,
    nodes: props.scene.nodes.map((node) => nodeGeometry(node, objects.get(node.id)!))
  }
  for (const line of current.connections) {
    connectors.get(line.id)?.set({ path: connectionPath(current, line, props.catalog) })
  }
}

function commitGeometry() {
  if (rebuilding || !props.editing) {
    return
  }
  const commands: DrawingCommand[] = []
  for (const node of props.scene.nodes) {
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
      commands.push({ op: 'update', id: node.id, patch })
    }
  }
  if (commands.length) {
    emit('change', commands)
  }
}

// 位号量程的填充刻度：在图元左侧画一条竖向刻度条，按比例从底部填充。
// 只画比例，不解释量程来源；无量程的节点没有该字段，因此不会出现假刻度。
function fillBar(node: { fillFraction?: number }) {
  const fraction = node.fillFraction
  if (!props.showFill || typeof fraction !== 'number' || !Number.isFinite(fraction)) {
    return undefined
  }
  const ratio = Math.min(1, Math.max(0, fraction))
  const height = 96 * ratio
  const group = new Group({ x: 8, y: 16, hittable: false })
  group.add(new Rect({ width: 6, height: 96, fill: '#ffffff18' }))
  if (height > 0) {
    group.add(new Rect({ width: 6, height, y: 96 - height, fill: '#38bdf8' }))
  }
  return group
}

function draw() {
  if (!world || !app) {
    return
  }
  rebuilding = true
  app.editor.cancel()
  world.clear()
  objects.clear()
  connectors.clear()
  world.add(
    new Rect({
      width: props.scene.width,
      height: props.scene.height,
      fill: '#0f1b28',
      hittable: false
    })
  )
  const grid: string[] = []
  for (let x = 0; x <= props.scene.width; x += 40) {
    grid.push(`M ${x} 0 L ${x} ${props.scene.height}`)
  }
  for (let y = 0; y <= props.scene.height; y += 40) {
    grid.push(`M 0 ${y} L ${props.scene.width} ${y}`)
  }
  world.add(
    new Path({ path: grid.join(' '), stroke: '#ffffff08', strokeWidth: 1, hittable: false })
  )
  for (const line of props.scene.connections) {
    const connector = new Path({
      path: connectionPath(props.scene, line, props.catalog),
      stroke: '#38bdf8',
      strokeWidth: 5,
      strokeJoin: 'round',
      hittable: false
    })
    connectors.set(line.id, connector)
    world.add(connector)
  }
  for (const node of props.scene.nodes) {
    const palette = symbolPalette(node.state)
    const colors = Object.fromEntries(
      Object.entries(palette).map(([key, value]) => [key, value === 'none' ? undefined : value])
    )
    const group = new Group({
      id: node.id,
      x: node.x,
      y: node.y,
      scaleX: node.scale,
      scaleY: node.scale,
      rotation: node.rotation,
      editable: props.editing,
      hitChildren: false
    })
    group.add(new Rect({ width: 128, height: 154, fill: '#00000000' }))
    for (const part of findSymbol(node.symbol, props.catalog).parts) {
      if (part.text !== undefined) {
        group.add(
          new Text({
            text: part.text,
            x: 0,
            y: part.y! - part.fontSize!,
            width: 128,
            fontSize: part.fontSize,
            textAlign: 'center',
            fill: colors[part.fill]
          })
        )
      } else {
        group.add(
          new Path({
            path: part.d,
            fill: colors[part.fill],
            stroke: colors[part.stroke!],
            strokeWidth: part.strokeWidth,
            strokeCap: 'round',
            strokeJoin: 'round'
          })
        )
      }
    }
    const bar = fillBar(node as { fillFraction?: number })
    if (bar) {
      group.add(bar)
    }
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
    // 高亮描边画在图元下方，保证不遮挡图元本身的颜色与刻度。
    if (props.highlightNode && props.highlightNode === node.id) {
      group.add(
        new Rect({
          x: -6,
          y: -6,
          width: 140,
          height: 140,
          fill: '#00000000',
          stroke: '#f59e0b',
          strokeWidth: 3,
          cornerRadius: 6,
          hittable: false
        })
      )
    }
    objects.set(node.id, group)
    world.add(group)
  }
  app.editor.visible = props.editing
  select(props.selectedId)
  rebuilding = false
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

function fit() {
  if (!app?.tree || !surface.value || !surface.value.clientWidth) {
    return
  }
  const { clientWidth: width, clientHeight: height } = surface.value
  const scale = Math.min((width - 32) / props.scene.width, (height - 32) / props.scene.height)
  app.tree.zoomLayer.set({
    scaleX: scale,
    scaleY: scale,
    x: (width - props.scene.width * scale) / 2,
    y: (height - props.scene.height * scale) / 2
  })
}

function zoom(factor: number) {
  const layer = app?.tree?.zoomLayer
  if (!layer || !surface.value) {
    return
  }
  const scale = Math.max(0.15, Math.min(4, (layer.scaleX ?? 1) * factor))
  const ratio = scale / (layer.scaleX ?? 1)
  layer.set({
    scaleX: scale,
    scaleY: scale,
    x: surface.value.clientWidth / 2 + ((layer.x ?? 0) - surface.value.clientWidth / 2) * ratio,
    y: surface.value.clientHeight / 2 + ((layer.y ?? 0) - surface.value.clientHeight / 2) * ratio
  })
}

function point(clientX: number, clientY: number) {
  const bounds = surface.value!.getBoundingClientRect()
  return world!.getInnerPoint({ x: clientX - bounds.left, y: clientY - bounds.top })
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
      stroke: '#38bdf8',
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
    app.editor.on(event, updateConnections)
  }
  app.on(DragEvent.END, () => queueMicrotask(commitGeometry))
  observer = new ResizeObserver(fit)
  observer.observe(surface.value!)
  draw()
  fit()
})
onActivated(() => {
  app?.start()
  requestAnimationFrame(fit)
})
onDeactivated(() => app?.stop())
watch(() => props.scene, draw)
watch(() => props.editing, draw)
watch(
  () => props.selectedId,
  (id) => {
    if (app?.editor.list[0]?.id !== id) {
      select(id)
    }
  }
)
onBeforeUnmount(() => {
  observer?.disconnect()
  app?.destroy()
})
// 高亮与填充刻度只影响展示，但需要重画才能看到变化。
watch(() => [props.highlightNode, props.showFill], draw)
defineExpose({ fit, zoom, point, redraw: draw })
</script>

<template>
  <div ref="surface" class="drawing-surface" role="application" :aria-label="label" />
</template>

<style scoped>
.drawing-surface {
  position: absolute;
  inset: 0;
  overflow: hidden;
}
</style>
