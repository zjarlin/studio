<script setup lang="ts">
const props = withDefaults(defineProps<{ modelValue?: unknown[]; disabled?: boolean }>(), { modelValue: () => [], disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: unknown[]]; change: [value: unknown[]] }>()
function toggle(value: unknown, checked: boolean) {
  const current = [...props.modelValue]
  const next = checked ? [...current.filter((item) => item !== value), value] : current.filter((item) => item !== value)
  emit('update:modelValue', next)
  emit('change', next)
}
</script>

<template>
  <div class="bui-checkbox-group">
    <slot :toggle="toggle" :values="modelValue" />
  </div>
</template>
