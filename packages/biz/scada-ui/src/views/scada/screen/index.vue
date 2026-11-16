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
    「组态」目录的 URL 归宿主 ui/pages.config.json 的 directories（组态 → /scada），
    不再由某个页面写 `parent` / `path` 来钉住目录：目录属于应用的路由命名空间，
    不归任何页面包，拆包 / 缺包都不会让它换 URL，system_menu 的旧目录行与目录授权
    因此不会失效。
    本页自己的功能字段（hidden / permission / keepAlive 等）写在包根 pages.config.json，
    v-meta 只留 parentName + name。
  -->
  <ProjectWorkspace
    v-meta="{ parentName: '组态', name: '画面工作台' }"
  />
</template>
