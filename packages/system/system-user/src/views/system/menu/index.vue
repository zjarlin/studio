<script setup lang="ts">
import MenuManagement from './MenuManagement.vue'

defineOptions({ name: 'SystemMenu' })
</script>

<template>
  <MenuManagement
    v-meta:id="'menu'"
    v-meta="{
      parentName: '系统管理',
      name: '菜单管理',
      componentName: 'SystemMenu',
      order: 3,
      icon: 'ep:menu'
    }"
  />
</template>
