<script setup lang="ts">
import { computed, inject } from 'vue'
const props = withDefaults(defineProps<{ value?: string | number | boolean | null | object; modelValue?: string | number | boolean | null | object; disabled?: boolean; label?: string }>(), { value: '', modelValue: '', disabled: false, label: '' })
const group = inject<{ modelValue: unknown; disabled: boolean; select: (value: unknown) => void } | null>('bui-radio-group', null)
const checked = computed(() => group ? group.modelValue === props.value : props.modelValue === props.value)
function change() { group?.select(props.value) }
</script>

<template>
  <label :class="['bui-radio', { 'is-disabled': disabled || group?.disabled }]">
    <input type="radio" :checked="checked" :disabled="disabled || group?.disabled" @change="change" />
    <span v-if="label">{{ label }}</span><slot />
  </label>
</template>
