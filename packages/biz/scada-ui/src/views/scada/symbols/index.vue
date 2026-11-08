<script setup lang="ts">
// 图元工坊独立页：与工作台「图元工坊」页签共用 ProjectWorkspace，不另起第二套壳。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    initial-tool="symbols"
    v-meta:id="'scada-symbols'"
    v-meta="{ page: true, name: '图元工坊', path: '/scada/symbols', parent: '/scada', group: '组态', componentName: 'ScadaSymbolsIndex' }" />
</template>
