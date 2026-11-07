<script setup lang="ts">
import Scene3dPanel from '../../../capabilities/scene-3d/Scene3dPanel.vue'
</script>

<template>
  <Scene3dPanel
    v-meta:id="'scada-scene-3d'"
    v-meta="{ page: true, name: '三维场景', path: '/scada/scene-3d', parent: '/scada', group: '组态' }" />
</template>
