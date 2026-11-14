<script setup lang="ts">
import AssetsWorkspace from './AssetsWorkspace.vue'

defineOptions({ name: 'IotAssets' })
</script>

<template>
  <AssetsWorkspace
    v-meta:id="'assets'"
    v-meta="{
      parent: '/iot',
      parentName: '物联网',
      name: '产品与设备',
      path: '/iot/device'
    }"
  />
</template>
