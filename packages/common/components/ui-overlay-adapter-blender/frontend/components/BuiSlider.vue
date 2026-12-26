<script setup lang="ts">
const props = withDefaults(defineProps<{ modelValue?: number; min?: number; max?: number; step?: number; disabled?: boolean; showTooltip?: boolean }>(), { modelValue: 0, min: 0, max: 100, step: 1, disabled: false, showTooltip: true })
const emit = defineEmits<{ 'update:modelValue': [value: number]; change: [value: number] }>()
function input(event: Event) {
  const value = Number((event.target as HTMLInputElement).value)
  emit('update:modelValue', value)
}
function change(event: Event) { emit('change', Number((event.target as HTMLInputElement).value)) }
</script>

<template>
  <div class="bui-slider">
    <input type="range" :value="modelValue" :min="min" :max="max" :step="step" :disabled="disabled" @input="input" @change="change" />
    <span v-if="showTooltip" class="bui-slider__value">{{ modelValue }}</span>
  </div>
</template>
