<script setup lang="ts">
import { computed, inject, ref } from 'vue'
const props = defineProps<{ node: Record<string, unknown>; depth: number }>()
const tree = inject<{
  labelKey: string; childrenKey: string; nodeKey: string; defaultExpandAll: boolean;
  currentNode: unknown; select: (node: Record<string, unknown>) => void
}>('bui-tree')!
const open = ref(tree.defaultExpandAll)
const children = computed(() => (props.node[tree.childrenKey] as Record<string, unknown>[] | undefined) ?? [])
const key = computed(() => props.node[tree.nodeKey])
const current = computed(() => tree.currentNode === key.value)
</script>

<template>
  <div>
    <div :class="['bui-tree__node', { 'is-current': current }]" :style="{ paddingLeft: `${depth * 13 + 5}px` }" @click="tree.select(node)">
      <button v-if="children.length" type="button" class="bui-button is-text is-small bui-tree__toggle" @click.stop="open = !open">{{ open ? '▾' : '▸' }}</button>
      <span v-else class="bui-tree__toggle" />
      <span>{{ node[tree.labelKey] }}</span>
    </div>
    <BuiTreeNode v-if="open" v-for="child in children" :key="String(child[tree.nodeKey])" :node="child" :depth="depth + 1" />
  </div>
</template>
