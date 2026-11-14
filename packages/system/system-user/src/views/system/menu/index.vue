<script setup lang="ts">
import MenuManagement from './MenuManagement.vue'

defineOptions({ name: 'SystemMenu' })
</script>

<template>
  <MenuManagement
    v-meta:id="'menu'"
    v-meta="{
      parent: '/system',
      parentName: '系统管理',
      name: '视图管理'
    }"
  />
</template>
