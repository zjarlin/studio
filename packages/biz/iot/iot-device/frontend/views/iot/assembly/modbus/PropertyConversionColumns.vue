<template>
  <UiTableColumn
    v-for="field in numericFields"
    :key="field.key"
    :label="t(`iotAssembly.${field.label}`)"
    width="130"
  >
    <template #default="{ row }"
      ><UiInputNumber
        v-if="point(row)"
        v-model="point(row)![field.key]"
        :controls="false"
        :min="field.key === 'historyPrecision' ? 0 : undefined"
        :max="field.key === 'historyPrecision' ? 100 : undefined"
        :disabled="field.key === 'quadratic' && !!point(row)!.writeAddress"
        :aria-label="t(`iotAssembly.${field.label}`)"
    /></template>
  </UiTableColumn>
  <UiTableColumn :label="t('iotAssembly.dictionary')" width="160">
    <template #default="{ row }"
      ><UiSelect
        v-if="point(row)"
        :model-value="dictType(row)"
        clearable
        filterable
        allow-create
        :placeholder="t('iotAssembly.dictionaryType')"
        @update:model-value="setDictType(row, $event)"
      >
        <UiOption v-for="type in dictTypes" :key="type" :label="type" :value="type" /> </UiSelect
    ></template>
  </UiTableColumn>
</template>
<script setup lang="ts">
import { UiTableColumn, UiInputNumber, UiSelect, UiOption } from '@zjarlin/ui-overlay'
import { useI18n } from 'vue-i18n'
import type { Affordance, PropertyConfiguration } from '../shared/types'
import type { MappingDraft } from './useModbusMapping'
const props = withDefaults(
  defineProps<{
    getBinding: (key: string) => PropertyConfiguration | undefined
    dictTypes?: string[]
  }>(),
  { dictTypes: () => [] }
)
const { t } = useI18n()
const numericFields = [
  { key: 'quadratic', label: 'quadratic' },
  { key: 'scale', label: 'scale' },
  { key: 'offset', label: 'valueOffset' },
  { key: 'historyPrecision', label: 'historyPrecision' }
] as const
const point = (row: Affordance | MappingDraft) =>
  props.getBinding('property' in row ? row.property.key : row.key)
const dictType = (row: Affordance | MappingDraft) => String(point(row)?.parameters?.dictType || '')
function setDictType(row: Affordance | MappingDraft, value: string) {
  const target = point(row)
  if (!target) return
  const parameters = { ...target.parameters }
  if (value?.trim()) parameters.dictType = value.trim()
  else delete parameters.dictType
  target.parameters = parameters
}
</script>
<style scoped>
.el-input-number,
.el-select {
  width: 100%;
}
</style>
