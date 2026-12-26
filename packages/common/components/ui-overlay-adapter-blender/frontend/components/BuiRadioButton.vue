<script setup lang="ts">
import { computed, inject } from 'vue'
const props = withDefaults(defineProps<{ value?: string | number | boolean | null | object; modelValue?: string | number | boolean | null | object; disabled?: boolean; label?: string }>(), { value: '', modelValue: '', disabled: false, label: '' })
const group = inject<{ modelValue: unknown; disabled: boolean; select: (value: unknown) => void } | null>('bui-radio-group', null)
const checked = computed(() => group ? group.modelValue === props.value : props.modelValue === props.value)
function select() { if (!(props.disabled || group?.disabled)) group?.select(props.value) }
</script>

<template>
  <button type="button" :class="['bui-radio-button', { 'is-checked': checked }]" :disabled="disabled || group?.disabled" @click="select">
    <span v-if="label">{{ label }}</span><slot />
  </button>
</template>
