<script lang="ts" setup>
// 组态工作台与画面工作台是同一份实现：画面、变量、设备、流程、图元都在同一工作台内切换；
// 数据归属由顶栏切换的租户决定（业务「项目」维度已退役）。
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'

defineOptions({ name: 'ScadaProjectIndex' })
</script>

<template>
  <!--
    「组态」目录下每个页面都自带 parent: '/…'（拆包 / 缺包时目录 URL 不跟着漂），
    所以这里的 path 只管本页 URL；改它不会动别的页面，也不会动目录。
  -->
  <ProjectWorkspace
    v-meta="{
      parent: '/scada',
      parentName: '组态',
      name: '组态工作台',
      path: '/scada/project'
    }"
  />
</template>
