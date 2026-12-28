<script setup lang="ts">
import { computed, inject, type Component } from 'vue'
import BuiIcon from './BuiIcon.vue'
const props = withDefaults(defineProps<{ command?: string | number | boolean | null | object; disabled?: boolean; divided?: boolean; icon?: string | Component; title?: string }>(), { command: '', disabled: false, divided: false })
// `Monitor` 等组件对象直接渲染；字符串图标名（`ep:monitor`）交给 BUI 图标名解析。
const iconValue = computed(() => (typeof props.icon === 'string' ? undefined : props.icon))
const iconName = computed(() => (typeof props.icon === 'string' ? props.icon : undefined))
const dropdown = inject<{ run: (command: unknown) => void } | null>('bui-dropdown', null)
function run() { if (!props.disabled) dropdown?.run(props.command) }
</script>
<template><button type="button" role="menuitem" :class="['bui-dropdown__item', { 'is-disabled': disabled, 'is-divided': divided }]" :disabled="disabled" :title="title" @click.stop="run"><span v-if="icon" class="bui-dropdown__icon"><BuiIcon v-if="iconValue"><component :is="iconValue" :size="13" /></BuiIcon><BuiIcon v-else-if="iconName" :name="iconName" :size="13" /></span><span class="bui-dropdown__label"><slot /></span></button></template>
