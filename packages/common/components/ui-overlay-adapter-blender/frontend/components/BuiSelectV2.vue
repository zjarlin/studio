<script setup lang="ts">
import BuiSelect from './BuiSelect.vue'
import BuiOption from './BuiOption.vue'

withDefaults(defineProps<{
  modelValue?: string | number | boolean | null | object
  options?: Array<{ label?: string; value?: unknown; disabled?: boolean; [key: string]: unknown }>
  filterable?: boolean
  clearable?: boolean
  multiple?: boolean
  placeholder?: string
  disabled?: boolean
}>(), { modelValue: '', options: () => [], filterable: false, clearable: false, multiple: false, placeholder: '请选择', disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: unknown]; change: [value: unknown] }>()
</script>

<template>
  <BuiSelect :model-value="modelValue" :filterable="filterable" :clearable="clearable" :multiple="multiple"
    :placeholder="placeholder" :disabled="disabled" @update:model-value="(value) => emit('update:modelValue', value)"
    @change="(value) => emit('change', value)">
    <BuiOption v-for="(option, index) in options" :key="String(option.value ?? index)" :value="option.value ?? ''"
      :label="String(option.label ?? option.value ?? '')" :disabled="option.disabled === true" />
  </BuiSelect>
</template>
