<script setup lang="ts">
import SdkPackagesPanel from '../../../capabilities/sdk-packages/SdkPackagesPanel.vue'
</script>

<template>
  <SdkPackagesPanel
    v-meta:id="'scada-sdk-packages'"
    v-meta="{ page: true, name: 'SDK 管理', path: '/scada/sdk-packages', parent: '/scada', group: '组态' }" />
</template>
