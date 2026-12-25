<!--
  成套清单 / 装配的工具栏：标题 + 已选摘要 + 搜索 + 打开组件库。

  「新建组件」不在这里重复：组件是租户级共享资产，创建与编辑都在组件库抽屉里。
  但入口要在这里可见 —— 用户在这张表里找不到需要的东西时，下一步动作就在手边。
-->
<template>
  <div class="toolbar">
    <div class="heading">
      <span class="label">{{ title }}</span>
      <UiTag v-if="summary" size="small" type="info" effect="plain" round>{{ summary }}</UiTag>
    </div>
    <div class="actions">
      <UiInput
        v-model="keyword"
        clearable
        :placeholder="t('iotSetup.searchComponent')"
        class="search"
      >
        <template #prefix>
          <UiIcon><Icon name="ep:search" /></UiIcon>
        </template>
      </UiInput>
      <UiTooltip :content="t('iotSetup.componentLibraryHint')" placement="bottom">
        <UiButton :icon="'ep:box'" @click="emit('open-library')">
          {{ t('iotSetup.componentLibrary') }}
        </UiButton>
      </UiTooltip>
    </div>
    <p v-if="hint" class="hint">{{ hint }}</p>
  </div>
</template>
<script setup lang="ts">
import { UiTag, UiInput, UiIcon, UiTooltip, UiButton } from '@zjarlin/ui-overlay'
import { Icon } from '@zjarlin/ui-icon/icon'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
const props = defineProps<{
  title: string
  query: string
  summary?: string
  hint?: string
}>()
const emit = defineEmits<{
  'update:query': [value: string]
  'open-library': []
}>()
const { t } = useI18n()
const keyword = computed({
  get: () => props.query,
  set: (value: string) => emit('update:query', value ?? '')
})
</script>
<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px 16px;
  flex-wrap: wrap;
  padding: 12px 16px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 12px;
  background: var(--el-bg-color);
}

.actions,
.heading {
  display: flex;
  align-items: center;
  gap: 10px;
  flex-wrap: wrap;
}

.heading {
  align-items: baseline;
  gap: 10px;
}

.label {
  font-size: 15px;
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.hint {
  flex: 1 1 100%;
  margin: 0;
  font-size: 12px;
  line-height: 1.6;
  color: var(--el-text-color-secondary);
}

.search {
  width: 240px;
}

@media (max-width: 767.9px) {
  .search {
    width: 100%;
  }
}
</style>
