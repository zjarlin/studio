<script setup lang="ts">
import { computed } from 'vue'
interface CascadeNode { label?: string; value?: unknown; children?: CascadeNode[]; disabled?: boolean; [key: string]: unknown }
const props = withDefaults(defineProps<{
  modelValue?: unknown
  options?: CascadeNode[]
  props?: Record<string, unknown>
  placeholder?: string
  disabled?: boolean
  clearable?: boolean
  filterable?: boolean
  separator?: string
  showAllLevels?: boolean
  ariaLabel?: string
}>(), { modelValue: undefined, options: () => [], props: () => ({}), placeholder: '请选择', disabled: false, clearable: true, separator: ' / ', showAllLevels: true })
const emit = defineEmits<{ 'update:modelValue': [value: unknown]; change: [value: unknown] }>()
const field = computed(() => ({ value: String(props.props.value ?? 'value'), label: String(props.props.label ?? 'label'), children: String(props.props.children ?? 'children'), leaf: props.props.leaf, emitPath: props.props.emitPath !== false }))

interface FlatOption { id: string; label: string; path: unknown[]; leaf: boolean; disabled: boolean }
const flat = computed<FlatOption[]>(() => {
  const result: FlatOption[] = []
  const walk = (nodes: CascadeNode[], parent: unknown[], labels: string[]) => nodes.forEach((node, index) => {
    const value = node[field.value.value]
    const label = String(node[field.value.label] ?? value ?? '')
    const path = [...parent, value]
    const children = node[field.value.children] as CascadeNode[] | undefined
    const id = JSON.stringify([...path, index])
    result.push({ id, label: [...labels, label].join(props.separator), path, leaf: !children?.length, disabled: node.disabled === true })
    if (children?.length) walk(children, path, [...labels, label])
  })
  walk(props.options, [], [])
  return result
})
const current = computed(() => {
  const value = props.modelValue
  if (value == null || value === '') return ''
  if (Array.isArray(value)) {
    const option = flat.value.find((item) => item.path.length === value.length && item.path.every((part, index) => part === value[index]))
    return option?.id ?? ''
  }
  return flat.value.find((item) => item.path.at(-1) === value)?.id ?? ''
})
const display = computed(() => flat.value.find((item) => item.id === current.value)?.label ?? '')
function change(event: Event) {
  const option = flat.value.find((item) => item.id === (event.target as HTMLSelectElement).value)
  if (!option) return
  const next = field.value.emitPath || (field.value.leaf && option.path.length > 1)
    ? (field.value.emitPath ? option.path : option.path.at(-1))
    : option.path
  emit('update:modelValue', next)
  emit('change', next)
}
function clear() { emit('update:modelValue', undefined); emit('change', undefined) }
</script>

<template>
  <div class="bui-cascader el-cascader">
    <div class="bui-input__wrapper" style="position:relative;padding-right:20px">
      <select class="bui-input__inner" :value="current" :disabled="disabled" :aria-label="ariaLabel || placeholder" @change="change">
        <option value="" disabled>{{ display || placeholder }}</option>
        <option v-for="option in flat" :key="option.id" :value="option.id" :disabled="option.disabled">{{ option.label }}</option>
      </select>
      <button v-if="clearable && display" type="button" class="bui-button is-text is-small" style="position:absolute;right:1px" aria-label="清除" @click="clear">×</button>
    </div>
  </div>
</template>
