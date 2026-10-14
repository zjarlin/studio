<script setup lang="ts">
import { onBeforeUnmount, type Component } from 'vue'
import type { EventPayload, SymbolNodeView } from '../plugin/types.d.mts'

interface ComponentNode {
  node: SymbolNodeView
  component: Component
  x: number
  y: number
  scale: number
  rotation: number
  width: number
  height: number
}
const props = defineProps<{
  nodes: ComponentNode[]
  viewport: { x: number; y: number; scale: number }
  editing: boolean
}>()
const emit = defineEmits<{ event: [payload: EventPayload] }>()
let unmounted = false
onBeforeUnmount(() => {
  unmounted = true
})
function dispatch(payload: EventPayload, item: ComponentNode) {
  // 旧组件卸载时发出的事件不能落到已删除或替换的节点上。
  if (unmounted || props.editing || !props.nodes.includes(item)) {
    return
  }
  emit('event', { ...payload, nodeId: item.node.id })
}
</script>

<template>
  <div
    class="component-layer"
    :style="{
      transform: `translate(${viewport.x}px, ${viewport.y}px) scale(${viewport.scale})`
    }"
  >
    <div
      v-for="item in nodes"
      :key="item.node.id"
      class="component-node"
      :style="{
        width: item.width + 'px',
        height: item.height + 'px',
        pointerEvents: editing ? 'none' : 'auto',
        transform: `translate(${item.x}px, ${item.y}px) rotate(${item.rotation}deg) scale(${item.scale})`
      }"
      @click="dispatch({ type: 'CLICK' }, item)"
      @dblclick="dispatch({ type: 'DOUBLE_CLICK' }, item)"
      @pointerdown="dispatch({ type: 'POINTER_DOWN' }, item)"
      @pointerup="dispatch({ type: 'POINTER_UP' }, item)"
      @pointerenter="dispatch({ type: 'ENTER' }, item)"
      @pointerleave="dispatch({ type: 'LEAVE' }, item)"
    >
      <component
        :is="item.component"
        :node="item.node"
        :config="item.node.config"
        :editing="editing"
        @event="dispatch($event, item)"
      />
    </div>
  </div>
</template>

<style scoped>
.component-layer {
  position: absolute;
  inset: 0;
  transform-origin: 0 0;
  pointer-events: none;
}
.component-node {
  position: absolute;
  transform-origin: 0 0;
}
</style>
