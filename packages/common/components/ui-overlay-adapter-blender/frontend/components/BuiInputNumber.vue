<script setup lang="ts">
import { ref, watch } from 'vue'

const props = withDefaults(defineProps<{
  modelValue?: number | null
  min?: number
  max?: number
  step?: number
  precision?: number
  controls?: boolean
  controlsPosition?: string
  size?: 'small' | 'default' | 'large'
  disabled?: boolean
  placeholder?: string
  ariaLabel?: string
}>(), {
  modelValue: null, step: 1, controls: true, size: 'default', disabled: false, placeholder: ''
})
const emit = defineEmits<{
  'update:modelValue': [value: number | null]
  change: [value: number | null]
  focus: [event: FocusEvent]
  blur: [event: FocusEvent]
  keyup: [event: KeyboardEvent]
}>()
const input = ref<HTMLInputElement>()

function clamp(value: number) {
  if (props.min != null) value = Math.max(props.min, value)
  if (props.max != null) value = Math.min(props.max, value)
  if (props.precision != null) value = Number(value.toFixed(props.precision))
  return value
}
function emitValue(value: number | null, change = false) {
  emit('update:modelValue', value)
  if (change) emit('change', value)
}
function onInput(event: Event) {
  const raw = (event.target as HTMLInputElement).value
  emitValue(raw === '' ? null : clamp(Number(raw)))
}
function stepBy(delta: number) {
  if (props.disabled) return
  emitValue(clamp((props.modelValue ?? 0) + delta * props.step), true)
}
watch(() => props.modelValue, (value) => {
  if (input.value && document.activeElement !== input.value) input.value.value = value == null ? '' : String(value)
}, { immediate: true })
defineExpose({ focus: () => input.value?.focus(), blur: () => input.value?.blur(), input })
</script>

<template>
  <div :class="['bui-number', `is-${size}`]">
    <div class="bui-number__wrapper">
      <input ref="input" class="bui-number__inner el-input__inner" type="number" :value="modelValue ?? ''"
        :min="min" :max="max" :step="step" :disabled="disabled" :placeholder="placeholder"
        :aria-label="ariaLabel" @input="onInput" @change="(event: Event) => emit('change', (event.target as HTMLInputElement).value === '' ? null : Number((event.target as HTMLInputElement).value))"
        @focus="(event: FocusEvent) => emit('focus', event)" @blur="(event: FocusEvent) => emit('blur', event)"
        @keyup="(event: KeyboardEvent) => emit('keyup', event)" />
      <div v-if="controls" class="bui-number__controls">
        <button type="button" tabindex="-1" aria-label="增加" @click="stepBy(1)">▲</button>
        <button type="button" tabindex="-1" aria-label="减少" @click="stepBy(-1)">▼</button>
      </div>
    </div>
  </div>
</template>
