<script setup lang="ts">
const props = withDefaults(defineProps<{ modelValue?: boolean; value?: unknown; disabled?: boolean; label?: string }>(), {
  modelValue: false, disabled: false, label: ''
})
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; change: [value: boolean] }>()
function change(event: Event) {
  const value = (event.target as HTMLInputElement).checked
  emit('update:modelValue', value)
  emit('change', value)
}
</script>

<template>
  <label :class="['bui-checkbox', { 'is-disabled': disabled }]">
    <input type="checkbox" :checked="modelValue" :disabled="disabled" @change="change" />
    <span v-if="label">{{ label }}</span><slot />
  </label>
</template>
