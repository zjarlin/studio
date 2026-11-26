<script setup lang="ts">
import PublishedPage from '../published-pages/PublishedPage.vue'

/**
 * 驾驶舱呈现器：把组态的「已发布画面」渲染成一整屏。
 *
 * 它只是一个**薄的呈现器**——取数、订阅、清理都在 `PublishedPage` 里（那里已经处理了
 * 图纸跳转、表单提交、非活动页卸载运行器）。本组件存在的唯一理由，是把
 * 「`PublishedPage` 需要 `code` prop」这件事接到 `CockpitCanvasContribution` 的契约上。
 *
 * 不在这里加任何容器/尺寸/主题参数：契约只给 `code`，多一个参数就会让呈现器
 * 开始依赖面板的 DOM 结构。
 */
defineOptions({ name: 'PublishedPageCanvas' })

defineProps<{ code: string }>()
</script>

<template>
  <PublishedPage :code="code" />
</template>
