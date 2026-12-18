<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { findPageByPath, service, type Registry } from '../../kernel/registry'
import MobileLayout from './MobileLayout.vue'
import AdminLayout from './AdminLayout.vue'
import type { MarketService } from '../marketplace'

const route = useRoute()
const registry = service<Registry>('std:layout')
const market = service<MarketService>('std:market')
const page = computed(() => findPageByPath(registry.pages, route.path))
const bootingPage = computed(() => !page.value && !market.initialized.value)
const layout = computed(() => {
  if (route.query.mode === 'run') return 'fullscreen'
  return page.value?.layout ?? route.meta.layout
})
</script>

<template>
  <div v-if="bootingPage" class="h-dvh" aria-busy="true" />
  <RouterView v-else-if="layout === 'fullscreen'" />
  <MobileLayout v-else-if="layout === 'mobile'">
    <RouterView />
  </MobileLayout>
  <AdminLayout v-else />
</template>
