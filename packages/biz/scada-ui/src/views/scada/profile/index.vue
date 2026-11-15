<script setup lang="ts">
import PublishedPage from '../../../published-pages/PublishedPage.vue'

// 个人中心菜单由 v-meta 采集；页面内容来自全局多文件图元及其发布快照。
defineOptions({ name: 'ApplicationProfile' })
</script>

<template>
  <PublishedPage
    v-meta="{
      name: '个人中心',
      path: '/profile',
      permission: 'scada:page:profile:view',
      keepAlive: false
    }"
    code="profile"
  />
</template>
