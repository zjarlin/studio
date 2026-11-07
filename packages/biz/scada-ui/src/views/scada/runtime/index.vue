<script lang="ts" setup>
// 运行预览：同一画布切到运行态，不再维护第二份运行渲染器。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    initial-mode="run"
    v-meta:id="'scada-runtime'"
    v-meta="{ page: true, name: '运行预览', path: '/scada/runtime', parent: '/scada', group: '组态', componentName: 'ScadaRuntimeIndex', hidden: true }" />
</template>
