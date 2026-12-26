<script setup lang="ts">
import { computed, getCurrentInstance, inject, onBeforeUnmount, onMounted } from 'vue'
const props = withDefaults(defineProps<{ name?: string | number; label?: string; disabled?: boolean; lazy?: boolean }>(), { name: '', label: '', disabled: false, lazy: false })
const slots = defineSlots<{ default?: () => unknown; label?: () => unknown }>()
const id = getCurrentInstance()?.uid ?? Math.random()
const tabs = inject<{ addPane: (pane: unknown) => void; removePane: (id: number) => void; active: string } | null>('bui-tabs', null)
const pane = { id, get name() { return String(props.name) }, get label() { return props.label || String(props.name) }, get disabled() { return props.disabled } }
onMounted(() => tabs?.addPane(pane))
onBeforeUnmount(() => tabs?.removePane(id))
const active = computed(() => tabs?.active === String(props.name))
</script>

<template><div v-if="active" class="bui-tab-pane" role="tabpanel" :data-name="String(name)"><slot /></div></template>
