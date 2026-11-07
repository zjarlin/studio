<script setup lang="ts">
import HotStandbyPanel from '../../../capabilities/hot-standby/HotStandbyPanel.vue'
</script>

<template>
  <HotStandbyPanel
    v-meta:id="'scada-standby'"
    v-meta="{ page: true, name: '冗余配置', path: '/scada/standby', parent: '/scada', group: '组态' }" />
</template>
