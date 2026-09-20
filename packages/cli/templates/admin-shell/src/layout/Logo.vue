<script setup lang="ts">
import { computed } from 'vue'
import { appConfig, resolveAssetUrl, settings } from '@/config'

defineProps<{ collapsed: boolean }>()
const title = computed(() => settings.title.trim() || appConfig.title)
const logo = computed(() => resolveAssetUrl(settings.logo.trim() || appConfig.logo))

const useDefaultLogo = (event: Event) => {
  const image = event.target as HTMLImageElement
  const fallback = resolveAssetUrl('/logo.svg')
  if (image.getAttribute('src') !== fallback) {
    image.src = fallback
  }
}
</script>

<template>
  <RouterLink class="app-logo" to="/home" :title="title">
    <img :src="logo" alt="" @error="useDefaultLogo" />
    <span v-if="!collapsed">{{ title }}</span>
  </RouterLink>
</template>
