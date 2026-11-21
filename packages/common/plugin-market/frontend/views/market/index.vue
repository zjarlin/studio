<template>
  <PluginMarketPanel v-meta="{ parentName: '扩展', name: '插件市场' }" />
</template>

<script setup lang="ts">
import { PluginMarketPanel } from '../../components/PluginMarketPanel.vue'

defineOptions({ name: 'PluginMarketPage' })
</script>
