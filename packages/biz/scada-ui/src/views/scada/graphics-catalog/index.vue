<script setup lang="ts">
import GraphicsCatalogPanel from '../../../capabilities/graphics-catalog/GraphicsCatalogPanel.vue'
</script>

<template>
  <GraphicsCatalogPanel
    v-meta:id="'scada-graphics-catalog'"
    v-meta="{ page: true, name: '图元库', path: '/scada/graphics-catalog', parent: '/scada', group: '组态', hidden: true }" />
</template>
