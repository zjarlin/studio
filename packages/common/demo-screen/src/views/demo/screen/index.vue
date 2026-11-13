<template>
  <!--
    「示例」目录的 URL 由这一条锚定：同组其余页面只写 parentName，自动复用它的路径。
    这一条一改，整个目录的路径就变了（后端已保存的菜单路径也要跟着迁移），不要随手删。
  -->
  <DemoScreen
    v-meta="{
      parentName: '示例',
      name: '示例屏幕',
      path: '/demo/screen',
      parent: '/demo',
      componentName: 'DemoScreenPage'
    }"
  />
</template>

<script setup lang="ts">
import DemoScreen from './DemoScreen.vue'

defineOptions({ name: 'DemoScreenPage' })
</script>
