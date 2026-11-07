<script setup lang="ts">
import ResumeBufferPanel from '../../../capabilities/resume-buffer/ResumeBufferPanel.vue'
</script>

<template>
  <ResumeBufferPanel
    v-meta:id="'scada-resume'"
    v-meta="{ page: true, name: '断点恢复', path: '/scada/resume', parent: '/scada', group: '组态' }" />
</template>
