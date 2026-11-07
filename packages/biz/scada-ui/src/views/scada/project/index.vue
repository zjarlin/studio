<script lang="ts" setup>
// 项目组态与画面工作台是同一份实现：项目、画面、变量、设备、流程都在同一工作台内切换。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    v-meta:id="'scada-project'"
    v-meta="{ page: true, name: '项目组态', path: '/scada/project', parent: '/scada', group: '组态', componentName: 'ScadaProjectIndex' }" />
</template>
