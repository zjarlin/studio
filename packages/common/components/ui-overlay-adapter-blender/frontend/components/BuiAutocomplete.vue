<script setup lang="ts">
import { ref } from 'vue'
import BuiInput from './BuiInput.vue'

const props = withDefaults(defineProps<{
  modelValue?: string
  fetchSuggestions?: (query: string, callback: (items: Array<{ value: string }>) => void) => void
  placeholder?: string
  disabled?: boolean
  ariaLabel?: string
}>(), { modelValue: '', placeholder: '', disabled: false })
const emit = defineEmits<{ 'update:modelValue': [value: string]; select: [item: { value: string }] }>()
const suggestions = ref<Array<{ value: string }>>([])
function update(value: string) {
  emit('update:modelValue', value)
  props.fetchSuggestions?.(value, (items) => { suggestions.value = items })
}
</script>

<template>
  <BuiInput :model-value="modelValue" :placeholder="placeholder" :disabled="disabled" :aria-label="ariaLabel"
    list="bui-autocomplete-list" @update:model-value="update">
  </BuiInput>
  <datalist id="bui-autocomplete-list">
    <option v-for="item in suggestions" :key="item.value" :value="item.value" />
  </datalist>
</template>
