<script setup lang="ts">
import IotMessagePanel from '../../../capabilities/iot-message/IotMessagePanel.vue'
</script>

<template>
  <IotMessagePanel
    v-meta:id="'scada-iot-message'"
    v-meta="{ page: true, name: '物联网消息', path: '/scada/iot-message', parent: '/scada', group: '组态' }" />
</template>
