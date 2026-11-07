<script setup lang="ts">
import DataServicePanel from '../../../capabilities/data-service/DataServicePanel.vue'
</script>

<template>
  <DataServicePanel
    v-meta:id="'scada-data-service'"
    v-meta="{ page: true, name: '数据服务', path: '/scada/data-service', parent: '/scada', group: '组态' }" />
</template>
