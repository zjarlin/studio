<script setup lang="ts">
import { onBeforeUnmount, type Component } from 'vue'
import type { EventPayload, NodeDataRequest, SymbolNodeView } from '../plugin/types.d.mts'

interface ComponentNode {
  node: SymbolNodeView
  component: Component
  x: number
  y: number
  scale: number
  rotation: number
  width: number
  height: number
  /** 宿主注入的页面数据；设计态同样可读，便于所见即所得。 */
  data?: Record<string, unknown>
  /** 鼠标事件是否交给组件：设计态为 false，组件内部仍可渲染只读预览。 */
  interactive?: boolean
}
const props = defineProps<{
  nodes: ComponentNode[]
  viewport: { x: number; y: number; scale: number }
  editing: boolean
}>()
const emit = defineEmits<{
  event: [payload: EventPayload]
  request: [request: NodeDataRequest]
}>()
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

/**
 * 页面控件的事件绑定必须在「组件实例」上声明：vue 模板里写 `@request` 时，
 * 因为 button/form 自带同名原生 DOM 事件（request），Vue 会把它登记成 DOM 监听，
 * 组件内部 emit('request') 就被静默吞掉——控件看着能点，宿主却收不到。
 * 用 v-bind 的 onXxx 写法可以确保 Vue 按组件 emit 处理。
 */
function listeners(item: ComponentNode) {
  return {
    // 事件名必须同时满足 Vue 的 onXxx 约定与组件 Kebab/Pascal 解析：这里显式给全名，
    // 避免模板编译器把 `@request` 当成原生 DOM request 监听而吞掉组件 emit。
    onEvent: (payload: EventPayload) => dispatch(payload, item),
    onRequest: (request: Omit<NodeDataRequest, 'nodeId'>) => requestData(request, item)
  }
}

// 取数请求只承载参数；鉴权、接口调用和错误提示由宿主完成，组件不直接访问网络。
function requestData(request: Omit<NodeDataRequest, 'nodeId'>, item: ComponentNode) {
  if (unmounted || !props.nodes.includes(item)) {
    return
  }
  emit('request', { ...request, nodeId: item.node.id, params: { ...request.params } })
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
      :data-component-node="item.node.id"
      :data-component-symbol="item.node.symbol"
      :style="{
        width: item.width + 'px',
        height: item.height + 'px',
        pointerEvents: editing && item.interactive !== true ? 'none' : 'auto',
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
        :data="item.data"
        :editing="editing"
        v-bind="listeners(item)"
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
