<script setup lang="ts">
withDefaults(defineProps<{ model?: Record<string, unknown>; rules?: Record<string, unknown>; inline?: boolean; labelPosition?: 'left' | 'right' | 'top'; labelWidth?: string | number; size?: string }>(), { inline: false, labelPosition: 'top' })
defineEmits<{ submit: [event: Event] }>()
</script>

<template>
  <form :class="['bui-form', 'el-form', { 'is-inline': inline }]" @submit.prevent="$emit('submit', $event)">
    <slot />
  </form>
</template>
