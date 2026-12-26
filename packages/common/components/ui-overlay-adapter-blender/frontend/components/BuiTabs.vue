<script setup lang="ts">
import { onMounted, provide, reactive } from 'vue'

interface TabPane { id: number; name: string; label: string; disabled: boolean }
const props = withDefaults(defineProps<{ modelValue?: string | number; type?: string; tabPosition?: string; stretch?: boolean }>(), { modelValue: '', type: '', tabPosition: 'top', stretch: false })
const emit = defineEmits<{ 'update:modelValue': [value: string | number]; 'tab-change': [name: string | number]; 'tab-click': [pane: unknown, event: Event] }>()
const panes = reactive<TabPane[]>([])
provide('bui-tabs', {
  addPane(pane: TabPane) { const index = panes.findIndex((item) => item.id === pane.id); if (index >= 0) panes[index] = pane; else panes.push(pane) },
  removePane(id: number) { const index = panes.findIndex((item) => item.id === id); if (index >= 0) panes.splice(index, 1) },
  get active() { return String(props.modelValue) }
})
function select(name: string, event: Event) {
  emit('update:modelValue', name)
  emit('tab-change', name)
  emit('tab-click', panes.find((pane) => pane.name === name), event)
}
onMounted(() => {})
</script>

<template>
  <div class="bui-tabs el-tabs">
    <div class="bui-tabs__header el-tabs__header">
      <button v-for="pane in panes" :key="pane.id" type="button" :class="['bui-tabs__item', 'el-tabs__item', { 'is-active': String(modelValue) === pane.name }]" :disabled="pane.disabled" @click="select(pane.name, $event)">{{ pane.label }}</button>
      <slot name="header" />
    </div>
    <div class="bui-tabs__content"><slot /></div>
  </div>
</template>
