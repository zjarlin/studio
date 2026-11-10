<script setup lang="ts">
// 图元工坊深链接：直接落到工作台的图元工坊页签，不另起第二套壳。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    initial-tool="workshop"
    initial-workshop-tab="symbols"
    v-meta:id="'scada-symbols'"
    v-meta="{ page: true, name: '图元工坊', path: '/scada/symbols', parent: '/scada', group: '组态', hidden: true, componentName: 'ScadaSymbolsIndex' }" />
</template>
