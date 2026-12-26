<script setup lang="ts">
import { computed, provide, ref, watch } from 'vue'
import BuiTreeNode from './BuiTreeNode.vue'
const props = withDefaults(defineProps<{
  data?: Record<string, unknown>[]
  nodeKey?: string
  props?: Record<string, string>
  defaultExpandAll?: boolean
  currentKey?: unknown
  currentNodeKey?: unknown
  highlightCurrent?: boolean
  expandOnClickNode?: boolean
}>(), { data: () => [], nodeKey: 'id', props: () => ({ label: 'label', children: 'children' }), defaultExpandAll: false, highlightCurrent: false, expandOnClickNode: true })
const emit = defineEmits<{ 'node-click': [data: Record<string, unknown>]; 'current-change': [data: Record<string, unknown>] }>()
const current = ref(props.currentNodeKey ?? props.currentKey)
watch(() => props.currentNodeKey ?? props.currentKey, (value) => { current.value = value })
provide('bui-tree', {
  labelKey: props.props.label ?? 'label', childrenKey: props.props.children ?? 'children', nodeKey: props.nodeKey,
  get defaultExpandAll() { return props.defaultExpandAll },
  get currentNode() { return current.value },
  select(node: Record<string, unknown>) { current.value = node[props.nodeKey]; emit('node-click', node); emit('current-change', node) }
})
const nodes = computed(() => props.data ?? [])
</script>

<template><div class="bui-tree"><BuiTreeNode v-for="node in nodes" :key="String(node[nodeKey ?? 'id'])" :node="node" :depth="0" /></div></template>
