<script setup lang="ts">
import { CockpitPanel } from '@zjarlin/large-screen-cockpit'

// 首页菜单仍由 v-meta 采集；页面内容由「当前驾驶舱」决定 ——
// 默认是组态发布页（见 `frontend/cockpit/contributions.ts` 的 `defaultSelection`），
// 也可以被设置中心或插件市场换成本包之外的实现。
//
// `defineOptions({ name: 'ApplicationHome', keepAlive: false })` 是**首页身份**：`planMenuRoutes()` 只按这个名字
// 认「进系统先落到哪个菜单」。改成别的名字，侧栏还在，但根入口不再有目标。
defineOptions({ name: 'ApplicationHome', keepAlive: false })
</script>

<template>
  <CockpitPanel v-meta="{ name: '首页', path: '/home', permission: 'scada:page:home_overview:view' }" bare />
</template>
