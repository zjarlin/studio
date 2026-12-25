<script setup lang="ts">
import { UiButton, UiTag } from '@zjarlin/ui-overlay'
import ContentCard from '@zjarlin/ui-compose/content-card'
import { UiSelect, UiOption } from '@zjarlin/ui-overlay'
import type { ApiAsset, ApiFolder } from '../types'

// 一个接口资产在矩阵里的一张卡片：方法、名称/标识、URL、说明与行内动作。
// 只负责展示与转发语义事件，筛选、分页、落库都在容器里。
const props = defineProps<{
  asset: ApiAsset
  disabled?: boolean
  /** 左侧分栏选中的条目：卡片用主色边框标出来。 */
  selected?: boolean
  /** 可用文件夹列表，用于卡片内的「移到文件夹」下拉。 */
  folders?: ApiFolder[]
}>()
const emit = defineEmits<{
  edit: [asset: ApiAsset]
  remove: [asset: ApiAsset]
  /** 把该接口移到指定文件夹；null 表示未分类。 */
  move: [folderId: string | null]
}>()

const method = () => String(props.asset.content?.method ?? '').toUpperCase()
const description = () => String(props.asset.content?.description ?? '').trim()
/** 当前所属文件夹 id：空串表示未分类。 */
const currentFolder = () => String(props.asset.content?.folderId ?? '')
</script>

<template>
  <ContentCard
    class="api-card"
    :class="[`api-card--${method().toLowerCase()}`, { 'is-selected': selected }]"
    :data-asset-code="asset.code"
  >
    <header class="api-card__head">
      <UiTag size="small" effect="plain" class="api-card__method">{{ method() }}</UiTag>
      <code class="api-card__code" :title="asset.code">{{ asset.code }}</code>
    </header>
    <h3 class="api-card__name" :title="asset.name">{{ asset.name }}</h3>
    <code class="api-card__url" :title="String(asset.content?.url ?? '')">{{
      asset.content?.url
    }}</code>
    <p class="api-card__desc" :title="description()">
      {{ description() || '未填写说明' }}
    </p>
    <template #actions>
      <span class="api-card__actions">
        <UiSelect
          :model-value="currentFolder()"
          :disabled="disabled"
          size="small"
          placeholder="未分类"
          @change="val => emit('move', val === '' ? null : val)"
          class="api-card__folder"
        >
          <UiOption label="未分类" value="" />
          <UiOption
            v-for="folder in folders ?? []"
            :key="folder.id"
            :label="folder.name"
            :value="folder.id"
          />
        </UiSelect>
        <UiButton link type="primary" :disabled="disabled" @click="emit('edit', asset)"
          >编辑</UiButton
        >
        <UiButton link type="danger" :disabled="disabled" @click="emit('remove', asset)"
          >删除</UiButton
        >
      </span>
    </template>
  </ContentCard>
</template>

<style scoped>
.api-card {
  border-left: 3px solid var(--el-color-info-light-5);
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
/* 分栏选中：左侧点了哪个接口，右侧卡片就用主色描边标出来。 */
.api-card.is-selected {
  border-color: var(--el-color-primary);
  box-shadow: 0 0 0 1px var(--el-color-primary) inset;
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
.api-card__actions {
  display: flex;
  flex: none;
  gap: 4px;
  align-items: center;
}
.api-card__folder {
  width: 150px;
  min-width: 0;
}
</style>
