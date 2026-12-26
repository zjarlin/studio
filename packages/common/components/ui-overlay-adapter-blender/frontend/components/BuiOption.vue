<script setup lang="ts">
import { getCurrentInstance, inject, onBeforeUnmount, onMounted, watchEffect } from 'vue'

const props = withDefaults(defineProps<{ value?: string | number | boolean | null | object; label?: string | number; disabled?: boolean }>(), {
  value: '', label: '', disabled: false
})
const slots = defineSlots<{ default?: () => unknown }>()
const group = inject<{ label: string } | null>('bui-option-group', null)
const select = inject<{
  addOption: (option: Record<string, unknown>) => void
  removeOption: (id: number) => void
} | null>('bui-select', null)
const id = getCurrentInstance()?.uid ?? Math.random()

function slotText(): string {
  const nodes = slots.default?.() ?? []
  const text = (node: any): string => {
    if (node == null) return ''
    if (typeof node === 'string' || typeof node === 'number') return String(node)
    if (Array.isArray(node)) return node.map(text).join('')
    if (node.children && typeof node.children === 'object') return text(node.children)
    if (Array.isArray(node.children)) return node.children.map(text).join('')
    return ''
  }
  return text(nodes).trim()
}

const option = {
  id,
  get value() { return props.value },
  get label() { return String(props.label || slotText() || props.value) },
  get disabled() { return props.disabled },
  get group() { return group?.label ?? '' }
}

onMounted(() => select?.addOption(option))
onBeforeUnmount(() => select?.removeOption(id))
watchEffect(() => { void props.value; void props.label; void props.disabled })
</script>

<template><span class="bui-select__shadow"><slot>{{ label }}</slot></span></template>
