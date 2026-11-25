<script setup lang="ts">
import CanvasSurface from '@canvas-kernel/core/CanvasSurface.vue'
import {
    FLOW_NODE_CATALOG,
    FLOW_NODE_SIZE,
    connectionPath,
    portPosition,
    type FlowDocument,
    type FlowNode
} from '@scada-kernel/flow/flow-graph.mjs'
import type { CanvasSurfaceHandle } from '@studio/common/components/canvas-kernel/frontend/core/types'
import { Group, Line, Path, Rect, Text } from 'leafer-ui'
import { onBeforeUnmount, ref, watch } from 'vue'

// 流程画布：复用组态画布底座（App/world/editor/缩放/坐标/生命周期），
// 只在这里绘制流程节点与连线。底座不认识流程语义，与画面/大屏共用同一份实现。
// 句柄形状由内核 `core/types.ts` 公开，不从组件反推。

const props = withDefaults(
    defineProps<{
        document: FlowDocument
        selectedId: string
        editing: boolean
        label: string
        /** 正在拖拽中的临时连线：起点节点与端口，以及当前指针世界坐标。 */
        pending?: { nodeId: string; port: string; x: number; y: number } | null
    }>(),
    { pending: null }
)

const emit = defineEmits<{
    select: [id: string]
    /** 节点几何提交：拖拽结束时由上层写入文档。 */
    move: [payload: { nodeId: string; x: number; y: number }]
    /** 从某个输出端口开始拉线。 */
    connectStart: [payload: { nodeId: string; port: string; x: number; y: number }]
    /** 结束拉线，落点可能命中目标端口。 */
    connectEnd: [payload: { x: number; y: number }]
}>()

const canvas = ref<CanvasSurfaceHandle>()
let objects = new Map<string, Group>()

// 世界尺寸由节点范围推导，保证内容始终可见且留出边距。
function worldSize() {
    const nodes = props.document.nodes ?? []
    const width = nodes.reduce((max, node) => Math.max(max, node.positionX + FLOW_NODE_SIZE.width), 0)
    const height = nodes.reduce((max, node) => Math.max(max, node.positionY + FLOW_NODE_SIZE.height), 0)
    return { width: Math.max(960, width + 240), height: Math.max(540, height + 200) }
}

// 节点配色取自目录；连线统一使用中性色，端口按输入/输出区分。
function nodeColors(node: FlowNode) {
    const definition = FLOW_NODE_CATALOG[node.type]
    return {
        accent: definition?.color ?? '#38bdf8',
        label: definition?.label ?? node.type
    }
}

function draw() {
    canvas.value?.render((world, registry) => {
        objects = registry
        world.clear()
        objects.clear()
        const { width, height } = worldSize()
        world.add(new Rect({ width, height, fill: '#0f1b28', hittable: false }))
        const grid: string[] = []
        for (let x = 0; x <= width; x += 40) {
            grid.push(`M ${x} 0 L ${x} ${height}`)
        }
        for (let y = 0; y <= height; y += 40) {
            grid.push(`M 0 ${y} L ${width} ${y}`)
        }
        world.add(new Path({ path: grid.join(' '), stroke: '#ffffff08', strokeWidth: 1, hittable: false }))

        const byId = new Map((props.document.nodes ?? []).map((node) => [node.nodeId, node]))
        for (const connection of props.document.connections ?? []) {
            const from = byId.get(connection.fromNodeId)
            const to = byId.get(connection.toNodeId)
            if (!from || !to) {
                continue
            }
            world.add(
                new Path({
                    path: connectionPath(from, to),
                    stroke: '#64748b',
                    strokeWidth: 2,
                    strokeCap: 'round',
                    hittable: false
                })
            )
        }

        // 拖拽中的临时连线：从起点端口画到指针，便于用户确认落点。
        if (props.pending) {
            const origin = byId.get(props.pending.nodeId)
            if (origin) {
                const start = portPosition(origin, props.pending.port)
                world.add(
                    new Path({
                        path: `M ${start.x} ${start.y} L ${props.pending.x} ${props.pending.y}`,
                        stroke: '#38bdf8',
                        strokeWidth: 2,
                        dashPattern: [6, 4],
                        hittable: false
                    })
                )
            }
        }

        for (const node of props.document.nodes ?? []) {
            const { accent, label } = nodeColors(node)
            const group = new Group({
                id: node.nodeId,
                x: node.positionX,
                y: node.positionY,
                editable: props.editing,
                hitChildren: false
            })
            group.add(
                new Rect({
                    width: FLOW_NODE_SIZE.width,
                    height: FLOW_NODE_SIZE.height,
                    fill: '#16233a',
                    stroke: props.selectedId === node.nodeId ? '#38bdf8' : '#334155',
                    strokeWidth: props.selectedId === node.nodeId ? 2 : 1,
                    cornerRadius: 8
                })
            )
            group.add(
                new Rect({ width: 4, height: FLOW_NODE_SIZE.height, fill: accent, cornerRadius: 2 })
            )
            group.add(
                new Text({
                    text: node.name || label,
                    x: 14,
                    y: 16,
                    width: FLOW_NODE_SIZE.width - 24,
                    fontSize: 13,
                    fill: '#e2e8f0'
                })
            )
            group.add(
                new Text({
                    text: label,
                    x: 14,
                    y: 38,
                    width: FLOW_NODE_SIZE.width - 24,
                    fontSize: 11,
                    fill: '#94a3b8'
                })
            )
            objects.set(node.nodeId, group)
            world.add(group)
        }

        // 端口画在节点之后，保证命中优先于节点本体。
        for (const node of props.document.nodes ?? []) {
            const outputs = FLOW_NODE_CATALOG[node.type]?.outputs ?? []
            const inputs = FLOW_NODE_CATALOG[node.type]?.inputs ?? []
            for (const port of inputs) {
                const point = portPosition(node, port)
                world.add(
                    new Line({
                        id: `${node.nodeId}:${port}`,
                        points: [point.x - 6, point.y, point.x + 6, point.y],
                        stroke: '#94a3b8',
                        strokeWidth: 3,
                        strokeCap: 'round',
                        hittable: true
                    })
                )
            }
            for (const port of outputs) {
                const point = portPosition(node, port)
                world.add(
                    new Line({
                        id: `${node.nodeId}:${port}`,
                        points: [point.x - 6, point.y, point.x + 6, point.y],
                        stroke: accentColor(node),
                        strokeWidth: 3,
                        strokeCap: 'round',
                        hittable: true
                    })
                )
            }
        }
    })
}

function accentColor(node: FlowNode) {
    return FLOW_NODE_CATALOG[node.type]?.color ?? '#38bdf8'
}

// 拖拽结束：从底座持有的对象回读几何，只有位置真的变了才上报，避免噪声写文档。
function commitGeometry() {
    for (const node of props.document.nodes ?? []) {
        const group = objects.get(node.nodeId)
        if (!group) {
            continue
        }
        const x = Math.round(group.x ?? node.positionX)
        const y = Math.round(group.y ?? node.positionY)
        if (x !== node.positionX || y !== node.positionY) {
            emit('move', { nodeId: node.nodeId, x, y })
        }
    }
}

function fit() {
    canvas.value?.fit()
}

function zoom(factor: number) {
    canvas.value?.zoom(factor)
}

watch(() => props.document, draw, { deep: true })
watch(() => props.editing, draw)
watch(() => props.selectedId, draw)
watch(() => props.pending, draw)

onBeforeUnmount(() => {
    objects.clear()
})

defineExpose({ fit, zoom, redraw: draw })
</script>

<template>
    <CanvasSurface ref="canvas" :width="worldSize().width" :height="worldSize().height" :editing="editing"
        :label="label" :selected-id="selectedId" @ready="draw" @select="(id) => emit('select', id)" @reshape="draw"
        @commit="commitGeometry" />
</template>
