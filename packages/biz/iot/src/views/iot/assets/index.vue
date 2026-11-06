<script setup lang="ts">
import AssetsWorkspace from './AssetsWorkspace.vue'

defineOptions({ name: 'IotAssets' })
</script>

<template>
  <AssetsWorkspace
    v-meta:id="'assets'"
    v-meta="{ page: true, componentName: 'IotAssets', name: '产品与设备', path: '/iot/device', parent: '/iot', group: '物联网', order: 1, icon: 'ep:cpu' }"
  />
</template>
