<script setup lang="ts">
import DriverFrameworkPanel from '../../../capabilities/driver-framework/DriverFrameworkPanel.vue'
</script>

<template>
  <DriverFrameworkPanel
    v-meta:id="'scada-driver-framework'"
    v-meta="{ page: true, name: '驱动框架', path: '/scada/driver-framework', parent: '/scada', group: '组态' }" />
</template>
