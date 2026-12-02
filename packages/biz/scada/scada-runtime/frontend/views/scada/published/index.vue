<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import { CockpitPanel } from '@zjarlin/large-screen-cockpit'

defineOptions({ name: 'ScadaPublishedPage', keepAlive: false })
const route = useRoute()
// 菜单可移动到任意目录，末段稳定标识仍决定打开哪一份发布页面。
const code = computed(() => route.path.split('/').filter(Boolean).at(-1) ?? '')
</script>

<template>
  <!--
    这一段渲染的就是发布快照，所以「画哪一份」由路由决定，不看驾驶舱偏好：
    取的是 `code`（路由末段）+ 明确指定的呈现器。`key` 让换页面时重建运行器实例，
    否则旧页面的轮询与订阅会留在新页面上。
  -->
  <CockpitPanel
    :key="code"
    v-meta="{ parentName: '组态', name: '已发布页面', hidden: true }"
    :code="code"
    renderer="scada/published-page"
    bare
  />
</template>
