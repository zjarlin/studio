<script setup lang="ts">
import ProjectWorkspace from '../../../workspace/ProjectWorkspace.vue'
</script>

<template>
  <!--
    页面设计器：不新建第二套壳，直接复用组态工作台的同一份画布与页面控件插件，
    只是把调色板聚焦到「页面」分类，让拖拽出来的就是查询栏、按钮、表格、左树右表这些页面图元。
    外壳给设计器一个占满可见高度的容器：画布要尽可能大，而不是被宿主内容区留白截断。
  -->
  <div class="page-designer">
    <ProjectWorkspace initial-tool="drawing" initial-category="页面" />
  </div>
</template>

<style scoped>
.page-designer {
  display: flex;
  flex-direction: column;
  /* 路由声明了 fullBleed：外壳不再加内容区留白与页脚，
     这里只扣掉顶栏与页签，剩余高度全部交给画布。 */
  height: calc(100dvh - var(--top-tool-height) - var(--tags-view-height));
  min-height: 520px;
}
.page-designer > :deep(.project-workspace) {
  flex: 1;
  min-height: 0;
}
</style>
