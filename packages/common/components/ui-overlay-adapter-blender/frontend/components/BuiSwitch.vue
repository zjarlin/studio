<script setup lang="ts">
import { computed } from 'vue'

const props = withDefaults(defineProps<{
  modelValue?: boolean | string | number
  disabled?: boolean
  size?: 'small' | 'default' | 'large'
  activeValue?: boolean | string | number
  inactiveValue?: boolean | string | number
  inlinePrompt?: boolean
  activeText?: string
  inactiveText?: string
}>(), {
  modelValue: false,
  disabled: false,
  size: 'default',
  activeValue: true,
  inactiveValue: false,
  inlinePrompt: false,
  activeText: '',
  inactiveText: '',
})
const emit = defineEmits<{ 'update:modelValue': [value: boolean | string | number]; change: [value: boolean | string | number] }>()
const checked = computed(() => props.modelValue === props.activeValue)
/** Element Plus 的 inline-prompt 只渲染单字；BUI 轨道按整词显示，不截断中文标签。 */
const inlineLabel = computed(() => (props.inlinePrompt ? (checked.value ? props.activeText : props.inactiveText) : ''))
const hasSideLabel = computed(() => !props.inlinePrompt && Boolean(props.inactiveText || props.activeText))
const wide = computed(() => props.inlinePrompt && inlineLabel.value.length > 1)
function toggle() {
  if (props.disabled) return
  const value = checked.value ? props.inactiveValue : props.activeValue
  emit('update:modelValue', value)
  emit('change', value)
}
</script>

<template>
  <span v-if="hasSideLabel" class="bui-switch-field">
    <span class="bui-switch-field__label" :class="{ 'is-active': !checked }">{{ inactiveText }}</span>
    <button type="button" :class="['bui-switch', `is-${size}`, { 'is-checked': checked }]"
      role="switch" :aria-checked="checked" :disabled="disabled" @click="toggle">
      <span class="bui-switch__thumb" />
    </button>
    <span class="bui-switch-field__label" :class="{ 'is-active': checked }">{{ activeText }}</span>
  </span>
  <button v-else type="button"
    :class="['bui-switch', `is-${size}`, { 'is-checked': checked, 'is-wide': wide }]"
    role="switch" :aria-checked="checked" :disabled="disabled" @click="toggle">
    <span v-if="inlineLabel" class="bui-switch__label" aria-hidden="true">{{ inlineLabel }}</span>
    <span class="bui-switch__thumb" />
  </button>
</template>
