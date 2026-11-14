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
    「组态」目录的锚点页：显式写 `parent` + `path` 把目录钉在 `/scada`，
    同组其余页面只写 `parentName: '组态'` 就复用这个前缀。
    这两个字段一旦删掉，整个目录会退回拼音 URL，后端已存的菜单路径随之漂移 —— 别随手改。
  -->
  <ProjectWorkspace
    v-meta="{
      parent: '/scada',
      parentName: '组态',
      name: '画面工作台',
      path: '/scada/screen'
    }"
  />
</template>
