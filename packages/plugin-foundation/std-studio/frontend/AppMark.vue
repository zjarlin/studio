<script setup lang="ts">
import { Icon } from '@zjarlin/ui-icon/icon'
import { UiIcon } from '@zjarlin/ui-overlay'

defineProps<{ logo?: string }>()
</script>

<template>
  <img v-if="logo" class="app-mark app-mark--image" :src="logo" alt="" />
  <UiIcon v-else class="app-mark app-mark--icon"><Icon name="ep:platform" /></UiIcon>
</template>

<style scoped>
.app-mark {
  display: inline-grid;
  place-items: center;
  width: var(--app-mark-size, 34px);
  height: var(--app-mark-size, 34px);
  flex: none;
}
.app-mark--icon {
  color: #fff;
  background: var(--el-color-primary);
  border-radius: calc(var(--app-mark-size, 34px) * 0.235);
  font-size: calc(var(--app-mark-size, 34px) * 0.65);
}
.app-mark--image {
  object-fit: contain;
}
</style>
