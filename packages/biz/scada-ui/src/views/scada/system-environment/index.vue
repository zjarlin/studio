<script setup lang="ts">
import SystemEnvironmentPanel from '../../../capabilities/system-environment/SystemEnvironmentPanel.vue'
</script>

<template>
  <SystemEnvironmentPanel
    v-meta:id="'scada-system-environment'"
    v-meta="{ page: true, name: '系统环境', path: '/scada/system-environment', parent: '/scada', group: '组态' }" />
</template>
