<script setup lang="ts">
// 接口库独立页：与工作台「接口库」页签共用 ProjectWorkspace，不另起第二套壳。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    initial-tool="apis"
    v-meta:id="'scada-apis'"
    v-meta="{ page: true, name: '接口库', path: '/scada/apis', parent: '/scada', group: '组态', componentName: 'ScadaApisIndex' }" />
</template>
