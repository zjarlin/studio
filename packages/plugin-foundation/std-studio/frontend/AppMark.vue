<script setup lang="ts">
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiIcon } from '@zjarlin/ui-overlay'

defineProps<{ logo?: string }>()
</script>

<template>
  <img v-if="logo" class="inline-grid place-items-center w-[var(--app-mark-size,34px)] h-[var(--app-mark-size,34px)] flex-none object-contain" :src="logo" alt="" />
  <UiIcon v-else class="inline-grid place-items-center w-[var(--app-mark-size,34px)] h-[var(--app-mark-size,34px)] flex-none text-white bg-[var(--el-color-primary)] rounded-[calc(var(--app-mark-size,34px)*0.235)] text-[calc(var(--app-mark-size,34px)*0.65)]"><Icon name="ep:platform" /></UiIcon>
</template>
