<script setup lang="ts">
import ScadaScriptPanel from '../../../capabilities/scada-script/ScadaScriptPanel.vue'
</script>

<template>
  <ScadaScriptPanel
    v-meta:id="'scada-script'"
    v-meta="{ page: true, name: '脚本管理', path: '/scada/script', parent: '/scada', group: '组态' }"
  />
</template>
