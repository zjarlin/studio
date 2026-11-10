<script setup lang="ts">
import type { ScadaResource } from '../../runtime/assets.mjs'
import type { SymbolDefinition } from '../catalog.mjs'
import SymbolPreview from '../SymbolPreview.vue'

// 只展示与发事件：排序、分类和保存规则都在 use-symbol-library 里。
withDefaults(
  defineProps<{
    items: { asset: ScadaResource; category: string; runtime?: boolean; html?: boolean }[]
    catalog: SymbolDefinition[]
    disabled?: boolean
    busy?: boolean
    /** inline：画布侧栏的紧凑行；page：图元工坊的卡片网格。 */
    variant?: 'inline' | 'page'
  }>(),
  { variant: 'inline' }
)
const emit = defineEmits<{
  edit: [asset: ScadaResource]
  draw: [asset: ScadaResource]
  archive: [asset: ScadaResource]
}>()
</script>

<template>
  <div v-if="items.length" class="symbol-list" :class="`symbol-list--${variant}`">
    <article v-for="item in items" :key="item.asset.id">
      <div class="symbol-list__preview">
        <SymbolPreview :code="item.asset.code" :catalog="catalog" />
      </div>
      <div class="symbol-list__meta">
        <strong :title="item.asset.name">{{ item.asset.name }}</strong>
        <small>
          <span class="symbol-list__category">{{ item.category }}</span>
          <span v-if="item.runtime" class="symbol-badge">{{ item.html ? 'HTML' : '模板' }}</span>
        </small>
      </div>
      <div class="symbol-list__actions">
        <ElButton link :disabled="disabled || busy" @click="emit('edit', item.asset)">编辑</ElButton>
        <ElButton link :disabled="disabled || busy" @click="emit('draw', item.asset)">绘制</ElButton>
        <ElButton link type="danger" :disabled="disabled || busy" @click="emit('archive', item.asset)"
          >归档</ElButton
        >
      </div>
    </article>
  </div>
  <ElEmpty v-else description="尚未导入项目图元" :image-size="32" />
</template>

<style scoped>
.symbol-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}
article {
  display: grid;
  grid-template-columns: 22px minmax(0, 1fr) auto;
  align-items: center;
  gap: 4px;
  padding: 2px 3px;
  border: 1px solid transparent;
  border-radius: 4px;
}
article:hover {
  border-color: var(--el-border-color-lighter);
}
.symbol-list__preview {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 22px;
  height: 22px;
  border-radius: 3px;
  background: #0f1b28;
  overflow: hidden;
}
.symbol-list__preview :deep(svg) {
  width: 22px;
  height: 22px;
}
.symbol-list__meta {
  min-width: 0;
  display: grid;
}
.symbol-list__meta strong,
.symbol-list__meta small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.symbol-list__meta strong {
  font-size: 11px;
  font-weight: 500;
}
.symbol-list__meta small {
  color: var(--el-text-color-secondary);
  font-size: 9px;
}
.symbol-list__actions {
  display: flex;
  align-items: center;
  gap: 2px;
}
.symbol-list__actions .el-button {
  padding: 2px;
  font-size: 10px;
}
.symbol-badge {
  display: inline-block;
  margin-left: 4px;
  padding: 0 4px;
  border-radius: 3px;
  background: var(--el-color-primary-light-9);
  color: var(--el-color-primary);
  font-size: 9px;
}
/* 工坊：卡片网格。行高按内容收口（align-content: start），
   否则单个图元会被 auto 行撑成一整列的高盒子。 */
.symbol-list--page {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(200px, 1fr));
  grid-auto-rows: min-content;
  align-content: start;
  gap: 10px;
  padding: 2px 2px 12px;
}
.symbol-list--page article {
  display: flex;
  flex-direction: column;
  align-items: stretch;
  gap: 8px;
  padding: 8px 10px 6px;
  border-color: var(--el-border-color-lighter);
  border-radius: 8px;
  background: var(--el-bg-color);
  transition:
    border-color 0.15s ease,
    box-shadow 0.15s ease;
}
.symbol-list--page article:hover {
  border-color: var(--el-color-primary-light-7);
  box-shadow: 0 2px 10px rgb(0 0 0 / 6%);
}
.symbol-list--page .symbol-list__preview {
  width: auto;
  height: 88px;
  padding: 8px;
  border-radius: 6px;
}
.symbol-list--page .symbol-list__preview :deep(svg) {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
}
.symbol-list--page .symbol-list__preview :deep(img) {
  width: auto;
  height: auto;
  max-width: 100%;
  max-height: 100%;
  object-fit: contain;
}
.symbol-list--page .symbol-list__meta {
  gap: 2px;
}
.symbol-list--page .symbol-list__meta strong {
  font-size: 12px;
  font-weight: 600;
}
.symbol-list--page .symbol-list__meta small {
  font-size: 10px;
}
.symbol-list--page .symbol-list__actions {
  justify-content: flex-end;
  margin-top: auto;
  padding-top: 6px;
  border-top: 1px solid var(--el-border-color-lighter);
}
.symbol-list--page .symbol-list__actions .el-button {
  font-size: 11px;
}
</style>
