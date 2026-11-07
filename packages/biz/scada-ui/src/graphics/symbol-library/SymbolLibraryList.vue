<script setup lang="ts">
import type { ScadaResource } from '../../runtime/assets.mjs'
import type { SymbolDefinition } from '../catalog.mjs'
import SymbolPreview from '../SymbolPreview.vue'

// 只展示与发事件：排序、分类和保存规则都在 use-symbol-library 里。
defineProps<{
  items: { asset: ScadaResource; category: string }[]
  catalog: SymbolDefinition[]
  disabled?: boolean
  busy?: boolean
}>()
const emit = defineEmits<{
  edit: [asset: ScadaResource]
  draw: [asset: ScadaResource]
  archive: [asset: ScadaResource]
}>()
</script>

<template>
  <div v-if="items.length" class="symbol-list">
    <article v-for="item in items" :key="item.asset.id">
      <SymbolPreview :code="item.asset.code" :catalog="catalog" />
      <div>
        <strong>{{ item.asset.name }}</strong>
        <small>{{ item.category }}</small>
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
</style>
