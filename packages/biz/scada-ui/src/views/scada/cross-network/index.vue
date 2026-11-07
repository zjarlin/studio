<script setup lang="ts">
import CrossNetworkPanel from '../../../capabilities/cross-network/CrossNetworkPanel.vue'
</script>

<template>
  <CrossNetworkPanel
    v-meta:id="'scada-cross-network'"
    v-meta="{ page: true, name: '跨网通信', path: '/scada/cross-network', parent: '/scada', group: '组态' }" />
</template>
