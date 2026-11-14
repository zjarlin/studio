<script lang="ts" setup>
// 画面工作台：与桌面端、页面设计器共用同一个 ProjectWorkspace 与同一套 Leafer 画布，
// 不再使用第二套 SVG 设计器，避免多端画布不一致。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'

defineOptions({ name: 'ScadaScreenIndex' })
</script>

<template>
  <ProjectWorkspace
    v-meta="{ parent: '/scada', parentName: '组态', name: '画面工作台' }"
  />
</template>
