<script setup lang="ts">
// 记录/条目的正文预览：极简 Markdown（与分享页同一语法集），输入已全部转义。
import { computed } from 'vue'
import { renderMarkdown } from '../public'

defineOptions({ name: 'MarkdownView' })

const props = defineProps<{ source: string }>()
const html = computed(() => renderMarkdown(props.source))
</script>

<template>
  <div class="memory-markdown break-words text-14px leading-6" v-html="html" />
</template>

<style scoped>
.memory-markdown :deep(p) {
  margin: 0 0 8px;
}
.memory-markdown :deep(p:last-child) {
  margin-bottom: 0;
}
.memory-markdown :deep(h1),
.memory-markdown :deep(h2),
.memory-markdown :deep(h3),
.memory-markdown :deep(h4) {
  margin: 12px 0 6px;
  font-size: 15px;
  font-weight: 600;
}
.memory-markdown :deep(ul),
.memory-markdown :deep(ol) {
  margin: 0 0 8px;
  padding-left: 22px;
}
.memory-markdown :deep(ul) {
  list-style: disc;
}
.memory-markdown :deep(ol) {
  list-style: decimal;
}
.memory-markdown :deep(blockquote) {
  margin: 0 0 8px;
  padding-left: 10px;
  color: var(--el-text-color-secondary);
  border-left: 3px solid var(--el-border-color);
}
.memory-markdown :deep(pre) {
  margin: 0 0 8px;
  padding: 10px;
  overflow: auto;
  background: var(--el-fill-color-light);
  border-radius: 6px;
}
.memory-markdown :deep(code) {
  padding: 1px 4px;
  font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  font-size: 13px;
  background: var(--el-fill-color-light);
  border-radius: 4px;
}
.memory-markdown :deep(pre code) {
  padding: 0;
  background: none;
}
.memory-markdown :deep(a) {
  color: var(--el-color-primary);
  text-decoration: underline;
}
.memory-markdown :deep(hr) {
  margin: 12px 0;
  border: 0;
  border-top: 1px solid var(--el-border-color);
}
</style>
