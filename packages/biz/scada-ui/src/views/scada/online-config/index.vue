<script setup lang="ts">
import OnlineConfigPanel from '../../../capabilities/online-config/OnlineConfigPanel.vue'
</script>

<template>
  <OnlineConfigPanel
    v-meta:id="'scada-online-config'"
    v-meta="{ page: true, name: '在线配置', path: '/scada/online-config', parent: '/scada', group: '组态' }" />
</template>
