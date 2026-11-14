<template>
  <!--
    「示例」目录下每个页面都自带 parent: '/…'（拆包 / 缺包时目录 URL 不跟着漂），
    所以这里的 path 只管本页 URL；改它不会动别的页面，也不会动目录。
  -->
  <DemoScreen
    v-meta="{
      parent: '/demo',
      parentName: '示例',
      name: '示例屏幕',
      path: '/demo/screen'
    }"
  />
</template>

<script setup lang="ts">
import DemoScreen from './DemoScreen.vue'

defineOptions({ name: 'DemoScreenPage' })
</script>
