<script setup lang="ts">
import { provide } from 'vue'
const props = withDefaults(defineProps<{ modelValue?: string | number | boolean | null | object; disabled?: boolean }>(), { modelValue: '', disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: unknown]; change: [value: unknown] }>()
provide('bui-radio-group', { get modelValue() { return props.modelValue }, get disabled() { return props.disabled }, select(value: unknown) {
  emit('update:modelValue', value); emit('change', value)
} })
</script>

<template><div class="bui-radio-group"><slot /></div></template>
