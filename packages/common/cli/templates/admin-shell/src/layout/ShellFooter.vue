<script setup lang="ts">
/**
 * 页脚：只渲染「页脚文案 · © 年份 站点名」。
 *
 * 页脚高度由主题令牌 `--app-footer-height` 控制，贴底由 `.app-main` 的 flex 保证。
 */
defineProps<{ footer: string; title: string }>()
const year = new Date().getFullYear()
</script>

<template>
  <footer class="app-footer">{{ footer }} · © {{ year }} {{ title }}</footer>
</template>
