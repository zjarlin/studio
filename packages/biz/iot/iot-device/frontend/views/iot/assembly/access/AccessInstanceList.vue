<!-- 接入页的实例导航：本体 + 各组件实例。组件再多只是多一行，不新增页签。 -->
<template>
  <nav class="instance-list" :aria-label="label">
    <button
      v-for="item in slots"
      :key="item.slot"
      type="button"
      class="instance"
      :class="{ active: item.slot === modelValue }"
      :aria-current="item.slot === modelValue ? 'true' : undefined"
      @click="emit('update:modelValue', item.slot)"
    >
      <span class="title" :title="item.title">{{ item.title }}</span>
      <span class="key" :title="item.subtitle">{{ item.subtitle }}</span>
      <UiTag v-if="!item.connectionId" size="small" type="warning" effect="plain">
        {{ t('iotAssembly.unbound') }}
      </UiTag>
      <UiTag v-else size="small" type="success" effect="plain" :title="item.connectionName">{{
        item.connectionName }}</UiTag>
    </button>
  </nav>
</template>
<script setup lang="ts">
import { UiTag } from '@zjarlin/ui-overlay'
import { useI18n } from 'vue-i18n'
import type { AccessSlotView } from './instanceScope.mjs'

defineProps<{ slots: AccessSlotView[]; modelValue: string; label: string }>()
const emit = defineEmits<{ 'update:modelValue': [slot: string] }>()
const { t } = useI18n()
</script>
<style scoped>
.instance-list {
  display: grid;
  gap: 4px;
  align-content: start;
}
.instance {
  display: grid;
  gap: 2px;
  /*
   * `min-width: 0` 是这里的关键：按钮是 200px 导航列里的 grid item，默认 `min-width: auto`
   * 会让它拒绝比内容更窄 —— 而内容里的 `el-tag` 是不换行的胶囊，一条长连接名
   * （「钢化炉信号·本地回放（S7 从站 127.0.0.1:1102）」）就能把按钮撑到 305px，
   * 溢出到右侧连接表单上、盖住「IP / 主机名」这类标签。允许压窄后由下面的
   * 省略号兜住，完整名字留在按钮的 `title` 提示里。
   */
  min-width: 0;
  /*
   * 显式 `minmax(0, 1fr)`：单列 grid 的默认轨道是 `auto`，会按 max-content 撑开，
   * 于是子元素的省略号永远不生效（文字只是被 `overflow: hidden` 硬裁掉，末尾没有「…」）。
   */
  grid-template-columns: minmax(0, 1fr);
  overflow: hidden;
  padding: 8px 10px;
  border: 1px solid transparent;
  border-radius: 6px;
  background: transparent;
  text-align: left;
  cursor: pointer;
  font: inherit;
  color: inherit;
}
.instance:hover {
  background: var(--el-fill-color-light);
}
.instance:focus-visible {
  outline: 2px solid var(--el-color-primary);
  outline-offset: 1px;
}
.instance.active {
  border-color: var(--el-color-primary);
  background: var(--el-color-primary-light-9);
}
/*
 * 标题/标识都是单行省略：这一列只有 200px，宁可截断也不要撑宽导航列或折成三行。
 * `display: block` + `min-width: 0` 缺一不可 —— 它们本身是 grid item，
 * 默认 `min-width: auto` 会拒绝比内容更窄，于是省略号永远不出现、文字只是被父级裁掉。
 */
.title,
.key {
  display: block;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.title {
  font-weight: 600;
}
.key {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.instance :deep(.el-tag) {
  justify-self: start;
  margin-top: 2px;
  max-width: 100%;
}
/* 连接名过长时省略，不折行、不把导航列撑宽；完整名字在 `title` 里。 */
.instance :deep(.el-tag__content) {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
</style>
