<script setup lang="ts">
import { ref, watch } from 'vue'
import { Group, Path, Rect, Text } from 'leafer-ui'
import { INDUSTRIAL_SYMBOLS, findSymbol, symbolPalette, type SymbolDefinition } from './catalog.mjs'
import ScadaCanvas from '../../../../canvas-kernel/ui/src/core/ScadaCanvas.vue'
import {
  connectionPath,
  type DrawingCommand,
  type DrawingNode,
  type DrawingScene
} from './scene.mjs'

// 画布底座只提供 App/world/editor/缩放/坐标与生命周期；图元与连线语义全部留在这里。
// 这是底座的第一个消费者，公开 props/emits/expose 与底座抽取前完全一致。
type ScadaCanvasHandle = InstanceType<typeof ScadaCanvas>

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
const canvas = ref<ScadaCanvasHandle>()
// 底座持有的按 id 索引对象表；render 回调把同一实例交回，供 updateConnections/commitGeometry 读取。
let objects = new Map<string, Group>()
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

// 底座负责重建守卫、编辑器取消/可见性与选中恢复；这里只负责图元与连线的实际绘制。
function draw() {
  canvas.value?.render((world, registry) => {
    objects = registry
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
  })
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
// 高亮与填充刻度只影响展示，但需要重画才能看到变化。
watch(() => [props.highlightNode, props.showFill], draw)
defineExpose({ fit, zoom, point, redraw: draw })
</script>

<template>
  <ScadaCanvas
    ref="canvas"
    :width="scene.width"
    :height="scene.height"
    :editing="editing"
    :label="label"
    :selected-id="selectedId"
    @ready="draw"
    @select="(id) => emit('select', id)"
    @reshape="updateConnections"
    @commit="commitGeometry"
  />
</template>
