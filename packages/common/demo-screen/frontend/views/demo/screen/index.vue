<template>
  <!--
    「示例」目录的 URL 由本页的 `parent: '/demo'` 钉住（同目录其余页面只写 parentName）：
    目录属于应用的路由命名空间，认一个确定的 URL，system_menu 的旧目录行与目录授权才不会失效。
    本页自己的功能字段（path / hidden / permission / keepAlive 等）也写在这个 v-meta 里。
  -->
  <DemoScreen
    v-meta="{ parentName: '示例', parent: '/demo', name: '示例屏幕' }"
  />
</template>

<script setup lang="ts">
import DemoScreen from './DemoScreen.vue'

defineOptions({ name: 'DemoScreenPage' })
</script>
