<script setup lang="ts">
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    v-meta:id="'scada-graphics'"
    v-meta="{ page: true, name: '组态画面', path: '/scada/graphics', parent: '/scada', group: '组态', hidden: true }" />
</template>
