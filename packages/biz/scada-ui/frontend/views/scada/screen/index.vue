<script lang="ts" setup>
// 画面工作台：与桌面端、页面设计器共用同一个 ProjectWorkspace 与同一套 Leafer 画布，
// 不再使用第二套 SVG 设计器，避免多端画布不一致。
// 与它曾经并存的「组态工作台」（`/scada/project`）渲染的是同一份组件、同一个界面，
// 2026-11-14 起只保留这一条入口：名字更通用，URL 也与桌面端 / 资产网关一致。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'

defineOptions({ name: 'ScadaScreenIndex' })
</script>

<template>
  <!--
    「组态」目录的 URL 由本页的 `parent: '/scada'` 钉住（同目录其余页面只写 parentName）：
    目录属于应用的路由命名空间，认一个确定的 URL，system_menu 的旧目录行与目录授权才不会失效。
    本页自己的功能字段（keepAlive 等）也写在这个 v-meta 里 —— 源码是唯一事实源。
  -->
  <ProjectWorkspace
    v-meta="{ parentName: '组态', parent: '/scada', name: '画面工作台', keepAlive: false }"
  />
</template>
