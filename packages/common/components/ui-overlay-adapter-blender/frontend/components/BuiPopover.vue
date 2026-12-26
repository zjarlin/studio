<script setup lang="ts">
import { ref } from 'vue'
withDefaults(defineProps<{ content?: string; placement?: string; trigger?: string; width?: string | number; visible?: boolean }>(), { content: '', trigger: 'click' })
const open = ref(false)
</script>

<template>
  <span class="bui-tooltip" @mouseenter="trigger === 'hover' && (open = true)" @mouseleave="trigger === 'hover' && (open = false)">
    <span @click="trigger === 'click' && (open = !open)"><slot name="reference"><slot /></slot></span>
    <span v-if="open || visible" class="bui-popover" :style="{ width: typeof width === 'number' ? `${width}px` : width }">
      <slot name="content">{{ content }}</slot>
    </span>
  </span>
</template>
