<script setup lang="ts">
import PublishedPage from '../../../published-pages/PublishedPage.vue'

// 首页菜单仍由 v-meta 采集；页面内容来自全局多文件图元及其发布快照。
defineOptions({ name: 'ApplicationHome' })
</script>

<template>
  <PublishedPage
    v-meta="{
      name: '首页',
      path: '/home',
      permission: 'scada:page:home_overview:view',
      keepAlive: false
    }"
    code="home_overview"
  />
</template>
