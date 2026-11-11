<template>
  <DemoScreen
    v-meta:id="'demo-screen'"
    v-meta="{ page: true, name: '示例屏幕', path: '/demo/screen', parent: '/demo', group: '示例', componentName: 'DemoScreenPage' }" />
</template>

<script setup lang="ts">
import DemoScreen from './DemoScreen.vue'

defineOptions({ name: 'DemoScreenPage' })
</script>
