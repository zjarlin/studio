<script setup lang="ts">
import { computed } from 'vue'
import { service } from '../../kernel/registry'
import type { Settings } from '../settings'
import { appTitle } from '../settings/brand'
import AppMark from '../../AppMark.vue'

defineProps<{ collapsed?: boolean }>()

const settings = service<Settings>('std:settings')
const title = computed(() => appTitle(settings))
</script>

<template>
  <RouterLink
    to="/"
    class="app-brand flex h-14 shrink-0 items-center gap-2 px-3 font-bold text-[var(--el-text-color-primary)]"
    :class="{ 'justify-center px-0': collapsed }"
    :title="title"
    :aria-label="title"
  >
    <AppMark :logo="settings.logo" />
    <span v-if="!collapsed" class="truncate">{{ title }}</span>
  </RouterLink>
</template>
