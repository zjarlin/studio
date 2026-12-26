<script setup lang="ts">
defineProps<{ title?: string; description?: string; type?: 'success' | 'warning' | 'error' | 'info'; closable?: boolean; showIcon?: boolean }>()
const emit = defineEmits<{ close: [] }>()
</script>

<template>
  <div :class="['bui-alert', `is-${type ?? 'info'}`]" role="alert">
    <span aria-hidden="true">{{ type === 'error' ? '!' : type === 'warning' ? '△' : type === 'success' ? '✓' : 'i' }}</span>
    <div>
      <div v-if="title" class="bui-alert__title">{{ title }}</div>
      <div v-if="description" class="bui-alert__description">{{ description }}</div>
      <slot />
    </div>
    <button v-if="closable" type="button" class="bui-button is-text is-small" aria-label="关闭" @click="emit('close')">×</button>
  </div>
</template>
