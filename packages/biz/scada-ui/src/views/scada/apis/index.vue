<script setup lang="ts">
// 接口库深链接：直接落到工作台的接口库页签，不另起第二套壳。
// 侧栏入口与顶栏切换共用同一份 workshopTab，URL 是唯一状态。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    initial-tool="workshop"
    initial-workshop-tab="apis"
    v-meta:id="'scada-apis'"
    v-meta="{ page: true, name: '接口库', path: '/scada/apis', parent: '/scada', group: '组态', hidden: true, componentName: 'ScadaApisIndex' }" />
</template>
