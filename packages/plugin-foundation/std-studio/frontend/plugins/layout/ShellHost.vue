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
  // 独立画面编辑窗口与运行态一样不挂后台壳；主工作台保留导航，编辑窗口只给画布。
  if (route.query.mode === 'edit' && route.query.standalone === '1') return 'fullscreen'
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
