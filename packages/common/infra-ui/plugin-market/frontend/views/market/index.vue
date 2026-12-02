<template>
  <PluginMarketPanel v-meta="{ parentName: '扩展', parent: '/extensions', name: '插件市场', path: '/extensions/market' }" />
</template>

<script setup lang="ts">
import PluginMarketPanel from '../../components/PluginMarketPanel.vue'

defineOptions({ name: 'PluginMarketPage', keepAlive: false })
</script>
