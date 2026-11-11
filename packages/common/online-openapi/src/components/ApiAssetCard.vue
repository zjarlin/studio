<script setup lang="ts">
import type { ApiAsset } from '../types'

// 一个接口资产在矩阵里的一张卡片：方法、名称/标识、URL、说明与行内动作。
// 只负责展示与转发语义事件，筛选、分页、落库都在容器里。
const props = defineProps<{
  asset: ApiAsset
  disabled?: boolean
}>()
const emit = defineEmits<{
  edit: [asset: ApiAsset]
  remove: [asset: ApiAsset]
}>()

const method = () => String(props.asset.content?.method ?? '').toUpperCase()
const description = () => String(props.asset.content?.description ?? '').trim()
</script>

<template>
  <article class="api-card" :class="`api-card--${method().toLowerCase()}`">
    <header class="api-card__head">
      <ElTag size="small" effect="plain" class="api-card__method">{{ method() }}</ElTag>
      <code class="api-card__code" :title="asset.code">{{ asset.code }}</code>
    </header>
    <h3 class="api-card__name" :title="asset.name">{{ asset.name }}</h3>
    <code class="api-card__url" :title="String(asset.content?.url ?? '')">{{ asset.content?.url }}</code>
    <p class="api-card__desc" :title="description()">{{ description() || '未填写说明' }}</p>
    <footer class="api-card__foot">
      <span class="api-card__actions">
        <ElButton link type="primary" :disabled="disabled" @click="emit('edit', asset)">编辑</ElButton>
        <ElButton link type="danger" :disabled="disabled" @click="emit('remove', asset)">删除</ElButton>
      </span>
    </footer>
  </article>
</template>

<style scoped>
.api-card {
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 0;
  padding: 10px 12px;
  border: 1px solid var(--el-border-color-lighter);
  border-left: 3px solid var(--el-color-info-light-5);
  border-radius: 6px;
  background: var(--el-bg-color);
}
.api-card--get {
  border-left-color: var(--el-color-primary);
}
.api-card--post {
  border-left-color: var(--el-color-success);
}
.api-card--put,
.api-card--patch {
  border-left-color: var(--el-color-warning);
}
.api-card--delete {
  border-left-color: var(--el-color-danger);
}
.api-card__head {
  display: flex;
  gap: 6px;
  align-items: center;
  min-width: 0;
}
.api-card__method {
  flex: none;
  font-variant-numeric: tabular-nums;
}
.api-card__code {
  min-width: 0;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.api-card__name {
  margin: 0;
  overflow: hidden;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  /* 名称最多两行：卡片高度靠名称与说明的行数上限保持一致，矩阵不会参差。 */
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.api-card__url {
  overflow: hidden;
  color: var(--el-text-color-regular);
  font-size: 11px;
  word-break: break-all;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.api-card__desc {
  margin: 0;
  overflow: hidden;
  color: var(--el-text-color-secondary);
  font-size: 11px;
  line-height: 1.5;
  display: -webkit-box;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 2;
}
.api-card__foot {
  display: flex;
  justify-content: flex-end;
  align-items: center;
  margin-top: auto;
  padding-top: 6px;
  border-top: 1px solid var(--el-border-color-extra-light);
  font-size: 11px;
}
.api-card__actions {
  display: flex;
  flex: none;
  gap: 4px;
}
</style>
