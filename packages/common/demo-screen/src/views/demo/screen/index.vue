<template>
  <!--
    目录 URL 归宿主 ui/pages.config.json 的 directories（「示例」→ /demo）：
    目录属于应用的路由命名空间，不归任何页面包，拆包 / 缺包都不会让它换 URL，
    system_menu 的旧目录行与目录上的角色授权因此不会失效。
    本页的功能字段（path / hidden / disabled / button / permission）写在包根
    pages.config.json 的 pages，v-meta 只留 parentName + name；改本页不会动目录，
    也不会动别的页面。
  -->
  <DemoScreen
    v-meta="{ parentName: '示例', name: '示例屏幕' }"
  />
</template>

<script setup lang="ts">
import DemoScreen from './DemoScreen.vue'

defineOptions({ name: 'DemoScreenPage' })
</script>
