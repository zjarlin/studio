<script setup lang="ts">
withDefaults(defineProps<{ type?: '' | 'success' | 'warning' | 'danger' | 'info'; size?: 'small' | 'default' }>(), { type: '', size: 'default' })
</script>

<template><span :class="['bui-tag', type ? `is-${type}` : '', size === 'small' ? 'is-small' : '']"><slot /></span></template>
