<script setup lang="ts">
import StatChartsPanel from '../../../capabilities/stat-charts/StatChartsPanel.vue'
</script>

<template>
  <StatChartsPanel
    v-meta:id="'scada-stat-charts'"
    v-meta="{ page: true, name: '统计图表', path: '/scada/stat-charts', parent: '/scada', group: '组态', hidden: true }" />
</template>
