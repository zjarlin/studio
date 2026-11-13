<script setup lang="ts">
/**
 * 页脚：只渲染「页脚文案 · © 年份 站点名」。
 *
 * 页脚高度由 `tokens.css` 的 `--app-footer-height` 控制，外壳负责让它贴在内容区底部；
 * 本组件不写固定定位，也不参与页签条的高度计算。
 */
defineProps<{ footer: string; title: string }>()
const year = new Date().getFullYear()
</script>

<template>
  <footer class="app-footer">{{ footer }} · © {{ year }} {{ title }}</footer>
</template>
