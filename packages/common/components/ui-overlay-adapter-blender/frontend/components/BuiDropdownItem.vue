<script setup lang="ts">
import { inject, type Component } from 'vue'
const props = withDefaults(defineProps<{ command?: string | number | boolean | null | object; disabled?: boolean; divided?: boolean; icon?: string | Component }>(), { command: '', disabled: false, divided: false })
const dropdown = inject<{ run: (command: unknown) => void } | null>('bui-dropdown', null)
function run() { if (!props.disabled) dropdown?.run(props.command) }
</script>
<template><button type="button" role="menuitem" :class="['bui-dropdown__item', { 'is-disabled': disabled, 'is-divided': divided }]" :disabled="disabled" @click.stop="run"><component :is="icon" v-if="icon" :size="13" /><slot /></button></template>
