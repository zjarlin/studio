<script lang="ts" setup>
// 流程编排复用同一工作台的流程工具，不另起第二套壳。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    initial-tool="flows"
    v-meta:id="'scada-flow'"
    v-meta="{ page: true, name: '流程编排', path: '/scada/flow', parent: '/scada', group: '组态', componentName: 'ScadaFlowIndex' }" />
</template>
