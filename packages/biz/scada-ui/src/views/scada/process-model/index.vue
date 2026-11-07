<script setup lang="ts">
import ProcessModelPanel from '../../../capabilities/process-model/ProcessModelPanel.vue'
</script>

<template>
  <ProcessModelPanel
    v-meta:id="'scada-process-model'"
    v-meta="{ page: true, name: '过程模型', path: '/scada/process-model', parent: '/scada', group: '组态' }" />
</template>
