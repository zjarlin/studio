<script lang="ts" setup>
// 组态工作台与画面工作台是同一份实现：画面、变量、设备、流程、图元都在同一工作台内切换；
// 数据归属由顶栏切换的租户决定（业务「项目」维度已退役）。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    v-meta:id="'scada-project'"
    v-meta="{ page: true, name: '组态工作台', path: '/scada/project', parent: '/scada', group: '组态', componentName: 'ScadaProjectIndex' }" />
</template>
