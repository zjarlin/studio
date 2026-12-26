<script setup lang="ts">
import { provide } from 'vue'
const props = defineProps<{ label?: string; disabled?: boolean }>()
provide('bui-option-group', { get label() { return props.label ?? '' } })
</script>

<template><span class="bui-select__shadow"><slot /></span></template>
