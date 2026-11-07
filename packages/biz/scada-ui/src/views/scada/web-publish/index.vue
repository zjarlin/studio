<script setup lang="ts">
import WebPublishPanel from '../../../capabilities/web-publish/WebPublishPanel.vue'
</script>

<template>
  <WebPublishPanel
    v-meta:id="'scada-web-publish'"
    v-meta="{ page: true, name: '画面发布', path: '/scada/web-publish', parent: '/scada', group: '组态', hidden: true }" />
</template>
