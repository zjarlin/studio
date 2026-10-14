<script setup lang="ts">
import type { Component } from 'vue'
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
defineProps<{
  nodes: ComponentNode[]
  viewport: { x: number; y: number; scale: number }
  editing: boolean
}>()
const emit = defineEmits<{ event: [payload: EventPayload] }>()
function dispatch(payload: EventPayload, nodeId: string) {
  emit('event', { ...payload, nodeId })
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
      @click="dispatch({ type: 'CLICK' }, item.node.id)"
      @dblclick="dispatch({ type: 'DOUBLE_CLICK' }, item.node.id)"
      @pointerdown="dispatch({ type: 'POINTER_DOWN' }, item.node.id)"
      @pointerup="dispatch({ type: 'POINTER_UP' }, item.node.id)"
      @pointerenter="dispatch({ type: 'ENTER' }, item.node.id)"
      @pointerleave="dispatch({ type: 'LEAVE' }, item.node.id)"
    >
      <component
        :is="item.component"
        :node="item.node"
        :config="item.node.config"
        :editing="editing"
        @event="dispatch($event, item.node.id)"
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
