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
      <SymbolPreview :code="item.asset.code" :catalog="catalog" />
      <div>
        <strong>{{ item.asset.name }}</strong>
        <small>
          {{ item.category }}
          <span v-if="item.runtime" class="symbol-badge">{{ item.html ? 'HTML' : '模板' }}</span>
        </small>
      </div>
      <ElButton link :disabled="disabled || busy" @click="emit('edit', item.asset)">编辑</ElButton>
      <ElButton link :disabled="disabled || busy" @click="emit('draw', item.asset)">绘制</ElButton>
      <ElButton link type="danger" :disabled="disabled || busy" @click="emit('archive', item.asset)"
        >归档</ElButton
      >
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
  grid-template-columns: 22px minmax(0, 1fr) auto auto auto;
  align-items: center;
  gap: 4px;
  padding: 2px 3px;
  border: 1px solid transparent;
  border-radius: 4px;
}
article:hover {
  border-color: var(--el-border-color-lighter);
}
article :deep(svg) {
  width: 22px;
  height: 22px;
  background: #0f1b28;
}
article div {
  min-width: 0;
  display: grid;
}
strong,
small {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
strong {
  font-size: 11px;
  font-weight: 500;
}
small {
  color: var(--el-text-color-secondary);
  font-size: 9px;
}
article .el-button {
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
/* 工坊：卡片网格，预览放大到 56px，参数与模板标记一眼可见。 */
.symbol-list--page {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(196px, 1fr));
  gap: 8px;
}
.symbol-list--page article {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  gap: 6px 8px;
  padding: 8px;
  border-color: var(--el-border-color-lighter);
  background: var(--el-fill-color-blank);
}
.symbol-list--page article :deep(svg) {
  flex: 0 0 56px;
  width: 56px;
  height: 56px;
}
.symbol-list--page article div {
  flex: 1 1 96px;
  gap: 2px;
  padding-top: 2px;
}
.symbol-list--page article .el-button {
  font-size: 11px;
}
.symbol-list--page article .el-button:nth-of-type(1) {
  margin-left: auto;
}
</style>
