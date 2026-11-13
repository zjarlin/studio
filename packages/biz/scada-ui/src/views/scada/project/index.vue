<script lang="ts" setup>
// 组态工作台与画面工作台是同一份实现：画面、变量、设备、流程、图元都在同一工作台内切换；
// 数据归属由顶栏切换的租户决定（业务「项目」维度已退役）。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'

defineOptions({ name: 'ScadaProjectIndex' })
</script>

<template>
  <!--
    「组态」目录的 URL 由这一条锚定：同组其余页面只写 parentName，自动复用它的路径。
    这一条一改，整个目录的路径就变了（后端已保存的菜单路径也要跟着迁移），不要随手删。
  -->
  <ProjectWorkspace
    v-meta="{
      parentName: '组态',
      name: '组态工作台',
      path: '/scada/project',
      parent: '/scada'
    }"
  />
</template>
