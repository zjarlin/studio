<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  modelValue?: boolean
  disabled?: boolean
  size?: 'small' | 'default'
  activeValue?: boolean
  inactiveValue?: boolean
}>(), { modelValue: false, disabled: false, size: 'default', activeValue: true, inactiveValue: false })
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; change: [value: boolean] }>()
const checked = computed(() => props.modelValue === props.activeValue)
function toggle() {
  if (props.disabled) return
  const value = checked.value ? props.inactiveValue : props.activeValue
  emit('update:modelValue', value)
  emit('change', value)
}
</script>

<template>
  <button type="button" :class="['bui-switch', `is-${size}`, { 'is-checked': checked }]"
    role="switch" :aria-checked="checked" :disabled="disabled" @click="toggle">
    <span class="bui-switch__thumb" />
  </button>
</template>
