<template>
  <div class="library">
    <div class="filters">
      <UiInput
        :model-value="query"
        :aria-label="t('iotModels.search')"
        :placeholder="t('iotModels.search')"
        clearable
        @update:model-value="emit('update:query', $event)"
      />
      <UiCheckbox :model-value="showOld" @update:model-value="emit('update:showOld', !!$event)">{{
        t('iotModels.oldVersions')
      }}</UiCheckbox>
    </div>
    <UiTable v-loading="loading" :data="pageRows" :empty-text="t('iotModels.empty')" row-key="id">
      <UiTableColumn width="58">
        <template #default="{ row }"
          ><span
            class="choice"
            @click.capture="toggle($event, row)"
            @keydown.capture="(event) => toggle(event, row)"
            ><UiRadio
              :model-value="selectedId"
              :value="row.id"
              :aria-label="choiceLabel(row)"
              :title="choiceLabel(row)"
              @change="emit('select', row.id)"
              ><span class="sr-only">{{ t('iotModels.selected') }}</span></UiRadio
            ></span
          ></template
        >
      </UiTableColumn>
      <UiTableColumn :label="t('iotModels.name')" min-width="260">
        <template #default="{ row }"
          ><strong>{{ row.title }}</strong
          ><div class="model-key">{{ row.key }}</div></template
        >
      </UiTableColumn>
      <UiTableColumn :label="t('iotModels.version')" width="130">
        <template #default="{ row }"
          >v{{ row.version }}
          <UiTag v-if="row.version < (latest.get(row.key) || 0)" size="small" type="info">{{
            t('iotModels.old')
          }}</UiTag></template
        >
      </UiTableColumn>
      <UiTableColumn :label="t('iotModels.references')" min-width="130">
        <template #default="{ row }"
          ><UiTag :type="row.referenceCount ? 'warning' : 'info'">{{
            row.referenceCount
              ? t('iotModels.referenceCount', { count: row.referenceCount })
              : t('iotModels.unused')
          }}</UiTag></template
        >
      </UiTableColumn>
      <UiTableColumn :label="t('iotModels.actions')" width="160" fixed="right">
        <template #default="{ row }">
          <UiButton link type="primary" @click="emit('edit', row)">{{
            t('iotModels.edit')
          }}</UiButton>
          <UiTooltip
            :content="t(usedIds.includes(row.id) ? 'iotModels.draftUsed' : 'iotModels.used')"
            :disabled="!row.referenceCount && !usedIds.includes(row.id)"
          >
            <span
              ><UiButton
                link
                type="danger"
                :disabled="!!row.referenceCount || usedIds.includes(row.id)"
                @click="emit('remove', row)"
                >{{ t('iotModels.remove') }}</UiButton
              ></span
            >
          </UiTooltip>
        </template>
      </UiTableColumn>
    </UiTable>
    <UiPagination
      v-if="models.length > 10"
      v-model:current-page="page"
      :page-size="10"
      :total="models.length"
      layout="total, prev, pager, next"
    />
  </div>
</template>
<script setup lang="ts">
import { UiInput, UiCheckbox, UiTable, UiTableColumn, UiRadio, UiTag, UiButton, UiTooltip, UiPagination } from '@zjarlin/ui-overlay'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ModelDocument } from '../shared/types'
import { latestVersions } from './modelLibrary.mjs'
const props = defineProps<{
  models: ModelDocument[]
  /**
   * 已选中的本体模型 id。
   *
   * `string | null`：契约里 `AssemblyConfiguration.modelId` 是**可空**的
   * （服务端恒出键、无模型时给 `null`），页面直接把 `config.modelId` 绑进来，
   * 所以这里必须允许 `null` 而不仅是缺席 —— 写 `selectedId?: string` 会让
   * `:selected-id="config.modelId"` 报 TS2322。
   */
  selectedId?: string | null
  usedIds: string[]
  loading: boolean
  query: string
  showOld: boolean
}>()
const emit = defineEmits<{
  select: [id: string]
  edit: [model: ModelDocument]
  remove: [model: ModelDocument]
  'update:query': [value: string]
  'update:showOld': [value: boolean]
}>()
const { t } = useI18n()
function choiceLabel(row: ModelDocument) {
  return t(props.selectedId === row.id ? 'iotModels.unselectChoice' : 'iotModels.choose', {
    name: row.title,
    version: row.version
  })
}
// 单选按钮既是选用入口也是解除入口：再次点击当前选用项即解除，避免工具栏再放一个按钮。
// 捕获阶段拦住这次点击，阻止它继续走到单选控件上被重新选中。
function toggle(event: MouseEvent | KeyboardEvent, row: ModelDocument) {
  if (props.selectedId !== row.id) return
  // 鼠标点击和键盘激活（空格/回车）都会重新选中，统一在捕获阶段拦下。
  if (event instanceof KeyboardEvent && event.key !== ' ' && event.key !== 'Enter') return
  event.preventDefault()
  event.stopPropagation()
  emit('select', '')
}
const page = ref(1)
const latest = computed(() => latestVersions(props.models))
const pageRows = computed(() => props.models.slice((page.value - 1) * 10, page.value * 10))
watch(
  () => props.models,
  () => {
    page.value = 1
  }
)
</script>
<style scoped>
.library {
  display: grid;
  gap: 16px;
}
.filters {
  display: flex;
  flex-wrap: wrap;
  gap: 16px;
  align-items: center;
}
.filters .el-input {
  width: min(420px, 100%);
}
.model-key {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-top: 4px;
}
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
}
</style>
