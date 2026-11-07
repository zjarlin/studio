<script lang="ts" setup>
// 画面工作台：与桌面端、页面设计器共用同一个 ProjectWorkspace 与同一套 Leafer 画布，
// 不再使用第二套 SVG 设计器，避免多端画布不一致。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <ProjectWorkspace
    v-meta:id="'scada-screen'"
    v-meta="{ page: true, name: '画面工作台', path: '/scada/screen', parent: '/scada', group: '组态', componentName: 'ScadaScreenIndex' }" />
</template>
