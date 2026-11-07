<script setup lang="ts">
import StreamMediaPanel from '../../../capabilities/stream-media/StreamMediaPanel.vue'
</script>

<template>
  <StreamMediaPanel
    v-meta:id="'scada-stream-media'"
    v-meta="{ page: true, name: '流媒体', path: '/scada/stream-media', parent: '/scada', group: '组态' }" />
</template>
