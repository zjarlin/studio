<script setup lang="ts">
import MenuManagement from './MenuManagement.vue'

defineOptions({ name: 'SystemMenu' })
</script>

<template>
  <MenuManagement
    v-meta:id="'menu'"
    v-meta="{ page: true, componentName: 'SystemMenu', name: '菜单管理', path: '/system/menu', parent: '/system', group: '系统管理', order: 3, icon: 'ep:menu' }"
  />
</template>
