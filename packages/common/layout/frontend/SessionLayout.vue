<script setup lang="ts">
import { computed, provide } from 'vue'
import { useRoute } from 'vue-router'
import AdminLayout from './AdminLayout.vue'
import MobileLayout from './mobile/MobileLayout.vue'
import { LAYOUT_SESSION, useLayoutSession } from './useShellLayout.ts'

const route = useRoute()
provide(LAYOUT_SESSION, useLayoutSession())

// 已确认的路由记录含解析后的页面组件，不为读取布局选项二次调用懒加载器。
const isMobilePage = computed(() => {
  const page = route.matched.at(-1)?.components?.default
  return page && 'layout' in page && page.layout === 'mobile'
})
</script>

<template>
  <RouterView v-if="!route.matched.length || route.name === 'not-found' || route.name === 'app-entry'" />
  <MobileLayout v-else-if="isMobilePage" />
  <AdminLayout v-else />
</template>
