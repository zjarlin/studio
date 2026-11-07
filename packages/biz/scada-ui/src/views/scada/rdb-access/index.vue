<script setup lang="ts">
import RdbAccessPanel from '../../../capabilities/rdb-access/RdbAccessPanel.vue'
</script>

<template>
  <RdbAccessPanel
    v-meta:id="'scada-rdb-access'"
    v-meta="{ page: true, name: '关系库接入', path: '/scada/rdb-access', parent: '/scada', group: '组态' }" />
</template>
