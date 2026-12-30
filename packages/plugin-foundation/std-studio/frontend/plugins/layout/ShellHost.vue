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
  // 只有独立窗口（standalone）才不挂后台壳：运行态与编辑态都是标签页里的一个页面，
  // 顶栏、侧栏与标签栏必须照常可见，页面内部自己决定展示画布还是工具。
  if (route.query.standalone === '1') return 'fullscreen'
  return page.value?.layout ?? route.meta.layout
})
</script>

<template>
  <div v-if="bootingPage" class="h-dvh" aria-busy="true" />
  <!--
    全屏（独立编辑窗口与运行窗口 / layout=fullscreen 页面）也必须走 AdminLayout，
    只把 bare 打开：两种布局若各渲染一个 RouterView，宿主路由在 admin 与 fullscreen
    之间切换时会整棵卸载再重建页面，插件页面（例如画面工作台）就会重新挂载、重新拉数据和闪加载。
  -->
  <AdminLayout v-else-if="layout !== 'mobile'" :bare="layout === 'fullscreen'" />
  <MobileLayout v-else>
    <RouterView />
  </MobileLayout>
</template>
