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
  <!--
    全屏（运行态 / 独立编辑窗口 / layout=fullscreen 页面）也必须走 AdminLayout，
    只把 bare 打开：两种布局若各渲染一个 RouterView，宿主路由在 admin 与 fullscreen
    之间切换时会整棵卸载再重建页面，插件页面（例如画面工作台）就会重新挂载、重新拉数据和闪加载。
  -->
  <AdminLayout v-else-if="layout !== 'mobile'" :bare="layout === 'fullscreen'" />
  <MobileLayout v-else>
    <RouterView />
  </MobileLayout>
</template>
