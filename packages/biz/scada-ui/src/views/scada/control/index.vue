<script setup lang="ts">
import ControlLogicPanel from '../../../capabilities/control-logic/ControlLogicPanel.vue'
</script>

<template>
  <ControlLogicPanel
    v-meta:id="'scada-control'"
    v-meta="{ page: true, name: '控制策略', path: '/scada/control', parent: '/scada', group: '组态' }" />
</template>
