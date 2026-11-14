<script setup lang="ts">
import { computed } from 'vue'
import { useRoute } from 'vue-router'
import PublishedPage from '../../../published-pages/PublishedPage.vue'

defineOptions({ name: 'ScadaPublishedPage' })
const route = useRoute()
// 菜单可移动到任意目录，末段稳定标识仍决定打开哪一份发布页面。
const code = computed(() => route.path.split('/').filter(Boolean).at(-1) ?? '')
</script>

<template>
  <PublishedPage
    v-meta="{
      parent: '/scada',
      parentName: '组态',
      name: '已发布页面',
      hidden: true,
      keepAlive: false
    }"
    :code="code"
  />
</template>
