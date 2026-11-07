<script setup lang="ts">
import WordSizePanel from '../../../capabilities/word-size/WordSizePanel.vue'
</script>

<template>
  <WordSizePanel
    v-meta:id="'scada-word-size'"
    v-meta="{ page: true, name: '字长设置', path: '/scada/word-size', parent: '/scada', group: '组态' }" />
</template>
