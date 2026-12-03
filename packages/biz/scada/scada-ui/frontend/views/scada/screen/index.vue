<script lang="ts" setup>
// 画面工作台：与桌面端、页面设计器共用同一个 ProjectWorkspace 与同一套 Leafer 画布，
// 不再使用第二套 SVG 设计器，避免多端画布不一致。
// 与它曾经并存的「组态工作台」（`/scada/project`）渲染的是同一份组件、同一个界面，
// 2026-11-14 起只保留这一条入口：名字更通用，URL 也与桌面端 / 资产网关一致。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'

defineOptions({ name: 'ScadaScreenIndex', keepAlive: false })
</script>

<template>
  <!--
    只写两项：URL 由文件位置决定 —— 本文件在 `frontend/views/scada/screen/` 下，
    所以页面是 `/scada/screen`、目录是 `/scada`；同目录其余页面（都在 `scada/` 里）自动跟随。
    「不缓存本页」这一类组件形状写在上面那句 defineOptions 里（`keepAlive: false`）；
    v-meta 只留菜单树上的身份与位置 —— 源码仍是唯一事实源，只是分两处，各有归属。
  -->
  <ProjectWorkspace
    v-meta="{ parentName: '组态', name: '画面工作台' }"
  />
</template>
