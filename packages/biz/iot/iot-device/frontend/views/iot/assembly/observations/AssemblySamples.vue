<template>
  <UiTable :data="rows" border :empty-text="emptyText || t('iotAssembly.noSamples')">
    <UiTableColumn
      v-if="firstRow !== undefined"
      :label="t('iotAssembly.rowNumber')"
      width="85"
      align="center"
    >
      <template #default="scope">#{{ (firstRow ?? 1) + scope.$index }}</template>
    </UiTableColumn>
    <UiTableColumn :label="t('iotAssembly.property')" min-width="210">
      <template #default="{ row }">
        <strong>{{ titleOf(row.sample.key) }}</strong>
        <div
          v-if="titleOf(row.sample.key) !== row.sample.key"
          class="sample-key"
        >
          {{ row.sample.key }}
        </div>
      </template>
    </UiTableColumn>
    <UiTableColumn :label="t('iotAssembly.value')" min-width="130">
      <template #default="{ row }">
        <span class="sample-value">{{ valueText(row.sample) }}</span>
        <UiTooltip v-if="dictionaryLabel(row.sample)" :content="t('iotAssembly.valueFromDictionary')">
          <UiTag class="sample-dict-tag" size="small" type="info" effect="plain">
            {{ t('iotAssembly.dictionary') }}
          </UiTag>
        </UiTooltip>
        <span v-if="row.sample.value != null" class="sample-unit">
          {{ unitOf(row.sample.key) }}
        </span>
      </template>
    </UiTableColumn>
    <!--
      原始值只在「换算后与原始值不同」时才有信息量：倍率 1 / 偏移 0 / 无字典时两列逐行相同，
      一排 657.25 并排出现两次只是噪声。整张表都不需要时这一列直接不渲染，
      需要核对寄存器读数（有倍率、二次项或字典映射）时才出现。
    -->
    <UiTableColumn v-if="showRawColumn" :label="t('iotAssembly.rawValue')" min-width="120">
      <template #default="{ row }">{{ formatSampleValue(row.sample.rawValue) }}</template>
    </UiTableColumn>
    <UiTableColumn :label="t('iotAssembly.quality')" width="140">
      <template #default="{ row }">
        <UiTag :type="row.sample.quality === 'OK' ? 'success' : 'danger'" size="small">
          {{ qualityLabel(row.sample.quality) }}
        </UiTag>
      </template>
    </UiTableColumn>
    <UiTableColumn :label="t('iotAssembly.sampledAt')" min-width="190">
      <template #default="{ row }">{{ formatSampleTime(row.sampledAt, locale) }}</template>
    </UiTableColumn>
    <UiTableColumn
      prop="sample.error"
      :label="t('iotAssembly.error')"
      min-width="160"
      show-overflow-tooltip
    />
  </UiTable>
</template>

<script setup lang="ts">
import { UiTable, UiTableColumn, UiTooltip, UiTag } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { AssemblyContext } from '../shared/useAssembly'
import type { Observation } from '../shared/types'
import { formatSampleTime, formatSampleValue } from './samplePresentation'
import { dictionaryOf, displaySampleValue } from './valueDictionary.mjs'
import { getDictLabel } from '@zjarlin/system-dict-ui/dict'

const props = defineProps<{
  context: AssemblyContext
  rows: Observation[]
  firstRow?: number
  emptyText?: string
}>()
const { t, te, locale } = useI18n()
const affordance = (key: string) =>
  props.context.affordances.value.find((item) => item.kind === 'PROPERTY' && item.key === key)
/**
 * 行标签：先查物模型能力，再查计算点位。
 *
 * 计算点是「用已有测点算出来的新测点」，它有自己的名称/单位，但**不写进物模型**
 * （物模型描述的是设备实际具备的属性，计算点没有寄存器地址）。只查 affordance 会
 * 让实时表把 `actualTemp` 这种键直接当名称显示，与配置页写的「实际温度」对不上。
 */
const computedPoint = (key: string) => props.context.computedPoint(key)
const titleOf = (key: string) => affordance(key)?.title || computedPoint(key)?.title || key
const unitOf = (key: string) => affordance(key)?.schema.unit || computedPoint(key)?.unit || ''
const qualityLabel = (quality: string) =>
  te(`iotAssembly.qualities.${quality}`) ? t(`iotAssembly.qualities.${quality}`) : quality
// 点位绑定里声明的字典（内联 valueMap 或引用系统 dictType）。
const dictionaryFor = (key: string) =>
  dictionaryOf(props.context.configuration.value?.properties.find((p) => p.key === key))
const lookupDictType = (dictType: string, value: unknown) => getDictLabel(dictType, value)
/** 命中字典就显示标签（附原始值便于现场核对寄存器读数），否则回退原值展示。 */
const dictionaryLabel = (sample: Observation['sample']) =>
  displaySampleValue(sample.value, dictionaryFor(sample.key), lookupDictType, true)
const valueText = (sample: Observation['sample']) =>
  dictionaryLabel(sample) ?? formatSampleValue(sample.value)
/** 是否有任何一行「值」与「原始值」不同：不同才值得多一列（见模板里的说明）。 */
const showRawColumn = computed(() =>
  props.rows.some((row) => formatSampleValue(row.sample.rawValue) !== valueText(row.sample))
)
</script>

<style scoped>
.sample-key,
.sample-unit {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.sample-unit {
  margin-left: 6px;
}
.sample-dict-tag {
  margin-left: 6px;
}
.sample-value {
  font-variant-numeric: tabular-nums;
  font-weight: 600;
}
</style>
