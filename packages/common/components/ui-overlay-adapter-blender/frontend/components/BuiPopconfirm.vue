<script setup lang="ts">
import { ref } from 'vue'
const props = withDefaults(defineProps<{ title?: string; confirmButtonText?: string; cancelButtonText?: string; width?: string | number; placement?: string; disabled?: boolean }>(), { title: '确认操作？', confirmButtonText: '确定', cancelButtonText: '取消', width: 220, placement: 'top', disabled: false })
const emit = defineEmits<{ confirm: []; cancel: [] }>()
const open = ref(false)
function confirm() { open.value = false; emit('confirm') }
function cancel() { open.value = false; emit('cancel') }
</script>
<template><span class="bui-tooltip" style="position:relative"><span @click="!disabled && (open = !open)"><slot name="reference"><slot /></slot></span><span v-if="open" class="bui-popover" :style="{ width: typeof width === 'number' ? `${width}px` : width }"><span style="display:block;margin-bottom:6px">{{ title }}</span><span style="display:flex;justify-content:flex-end;gap:5px"><button class="bui-button is-small" type="button" @click="cancel">{{ cancelButtonText }}</button><button class="bui-button is-small is-primary" type="button" @click="confirm">{{ confirmButtonText }}</button></span></span></span></template>
