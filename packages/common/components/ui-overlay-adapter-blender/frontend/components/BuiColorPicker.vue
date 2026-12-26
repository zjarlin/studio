<script setup lang="ts">
import { computed } from 'vue'
const props = withDefaults(defineProps<{ modelValue?: string | null; disabled?: boolean; showAlpha?: boolean; size?: string; ariaLabel?: string }>(), { modelValue: '#000000', disabled: false, showAlpha: false })
const emit = defineEmits<{ 'update:modelValue': [value: string]; change: [value: string] }>()
const value = computed(() => /^#[0-9a-f]{6}$/i.test(props.modelValue ?? '') ? props.modelValue! : '#000000')
function change(event: Event) {
  const next = (event.target as HTMLInputElement).value
  emit('update:modelValue', next)
  emit('change', next)
}
</script>

<template>
  <label class="bui-color" :aria-label="ariaLabel">
    <input type="color" :value="value" :disabled="disabled" @input="change" />
    <span class="bui-color__value">{{ value }}</span>
  </label>
</template>
