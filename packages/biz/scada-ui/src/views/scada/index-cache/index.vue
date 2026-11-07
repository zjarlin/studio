<script setup lang="ts">
import IndexCachePanel from '../../../capabilities/index-cache/IndexCachePanel.vue'
</script>

<template>
  <IndexCachePanel
    v-meta:id="'scada-index-cache'"
    v-meta="{ page: true, name: '索引缓存', path: '/scada/index-cache', parent: '/scada', group: '组态' }" />
</template>
