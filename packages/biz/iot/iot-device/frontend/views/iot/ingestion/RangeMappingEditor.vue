<template>
  <div class="range-editor">
    <div class="range-grid range-head">
      <span>{{ label('indexMin') }}</span>
      <span>{{ label('indexMax') }}</span>
      <span>{{ label('indexSubtract') }}</span>
      <span>{{ label('sourceNodeKey') }}</span>
      <span>{{ label('identifierPrefix') }}</span>
      <span>{{ label('identifierWidth') }}</span>
      <span>{{ label('valuePath') }}</span>
      <span></span>
    </div>
    <div v-for="(row, index) in rows" :key="index" class="range-grid">
      <UiInputNumber
        :model-value="numberValue(row, 'indexMin')"
        :controls="false"
        :aria-label="label('indexMin')"
        @update:model-value="updateRow(index, 'indexMin', $event)"
      />
      <UiInputNumber
        :model-value="numberValue(row, 'indexMax')"
        :controls="false"
        :aria-label="label('indexMax')"
        @update:model-value="updateRow(index, 'indexMax', $event)"
      />
      <UiInputNumber
        :model-value="numberValue(row, 'indexSubtract')"
        :controls="false"
        :aria-label="label('indexSubtract')"
        @update:model-value="updateRow(index, 'indexSubtract', $event)"
      />
      <UiInput
        :model-value="textValue(row, 'sourceNodeKey')"
        :aria-label="label('sourceNodeKey')"
        @update:model-value="updateRow(index, 'sourceNodeKey', $event)"
      />
      <UiInput
        :model-value="textValue(row, 'identifierPrefix')"
        :aria-label="label('identifierPrefix')"
        @update:model-value="updateRow(index, 'identifierPrefix', $event)"
      />
      <UiInputNumber
        :model-value="numberValue(row, 'identifierWidth')"
        :controls="false"
        :aria-label="label('identifierWidth')"
        @update:model-value="updateRow(index, 'identifierWidth', $event)"
      />
      <UiInput
        :model-value="textValue(row, 'valuePath')"
        :aria-label="label('valuePath')"
        @update:model-value="updateRow(index, 'valuePath', $event)"
      />
      <UiButton type="danger" text @click="removeRow(index)">{{ t('iotIngestion.remove') }}</UiButton>
    </div>
    <UiButton size="small" plain @click="addRow">{{ t('iotIngestion.addRow') }}</UiButton>
    <div v-if="bounds" class="range-track" :aria-label="t('iotIngestion.mapping')">
      <div
        v-for="segment in segments"
        :key="segment.index"
        class="range-segment"
        :class="{ 'range-segment--invalid': segment.invalid }"
        :style="{ left: `${segment.left}%`, width: `${segment.width}%` }"
        :title="segment.label"
      >
        {{ segment.index + 1 }}
      </div>
    </div>
    <div class="range-notes">
      <span v-if="invalidCount" class="range-note range-note--warn">{{ t('iotIngestion.rangeInvalid') }}</span>
      <span v-if="hasOverlap" class="range-note range-note--warn">{{ t('iotIngestion.rangeOverlap') }}</span>
      <span v-if="hasGap" class="range-note">{{ t('iotIngestion.rangeGap') }}</span>
    </div>
  </div>
</template>
<script setup lang="ts">
import { UiInputNumber, UiInput, UiButton } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { isRecord } from './schema'
import type { SchemaValue } from './schema'

const props = defineProps<{
  modelValue?: unknown
  titles?: Record<string, string>
}>()
const emit = defineEmits<{ 'update:modelValue': [value: SchemaValue[]]; draft: [] }>()
const { t } = useI18n()
const label = (key: string) => props.titles?.[key] || key

const rows = computed<SchemaValue[]>(() =>
  Array.isArray(props.modelValue) ? props.modelValue.filter(isRecord) : []
)
const textValue = (row: SchemaValue, key: string) => String(row[key] ?? '')
const numberValue = (row: SchemaValue, key: string) =>
  typeof row[key] === 'number' ? (row[key] as number) : undefined
function updateRow(index: number, key: string, value: unknown) {
  const next = rows.value.map((row) => ({ ...row }))
  if (value === undefined || value === null) delete next[index][key]
  else next[index][key] = value
  emit('draft')
  emit('update:modelValue', next)
}
function addRow() {
  emit('draft')
  emit('update:modelValue', [
    ...rows.value,
    { indexMin: 1, indexMax: 10, sourceNodeKey: '', identifierPrefix: '', identifierWidth: 2, valuePath: '' }
  ])
}
function removeRow(index: number) {
  emit('draft')
  emit('update:modelValue', rows.value.filter((_, row) => row !== index))
}

const intervals = computed(() =>
  rows.value.map((row) => ({
    min: Number(row.indexMin),
    max: Number(row.indexMax),
    valid: Number.isFinite(Number(row.indexMin)) && Number.isFinite(Number(row.indexMax)) && Number(row.indexMin) <= Number(row.indexMax)
  }))
)
const bounds = computed(() => {
  const valid = intervals.value.filter((item) => item.valid)
  if (!valid.length) return null
  return {
    min: Math.min(...valid.map((item) => item.min)),
    max: Math.max(...valid.map((item) => item.max))
  }
})
const segments = computed(() => {
  const range = bounds.value
  if (!range) return []
  const span = range.max - range.min + 1
  return intervals.value.map((item, index) => ({
    index,
    invalid: !item.valid,
    label: `${index + 1}: ${item.min}-${item.max}`,
    left: item.valid ? ((item.min - range.min) / span) * 100 : 0,
    width: item.valid ? Math.max(((item.max - item.min + 1) / span) * 100, 2) : 2
  }))
})
const invalidCount = computed(() => intervals.value.filter((item) => !item.valid).length)
const hasOverlap = computed(() => {
  const sorted = intervals.value
    .filter((item) => item.valid)
    .slice()
    .sort((a, b) => a.min - b.min)
  return sorted.some((item, index) => index > 0 && item.min <= sorted[index - 1].max)
})
const hasGap = computed(() => {
  const sorted = intervals.value
    .filter((item) => item.valid)
    .slice()
    .sort((a, b) => a.min - b.min)
  return sorted.some((item, index) => index > 0 && item.min > sorted[index - 1].max + 1)
})
</script>
<style scoped>
.range-editor {
  display: grid;
  gap: 8px;
}
.range-grid {
  display: grid;
  grid-template-columns: repeat(7, minmax(90px, 1fr)) auto;
  gap: 8px;
  align-items: center;
}
.range-head {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.range-track {
  position: relative;
  height: 28px;
  border: 1px solid var(--el-border-color-lighter);
  border-radius: 6px;
  background: var(--el-fill-color-lighter);
}
.range-segment {
  position: absolute;
  top: 3px;
  bottom: 3px;
  min-width: 18px;
  border-radius: 4px;
  background: var(--el-color-primary-light-5);
  color: var(--el-color-primary-dark-2);
  font-size: 11px;
  line-height: 20px;
  text-align: center;
  overflow: hidden;
}
.range-segment--invalid {
  background: var(--el-color-danger-light-5);
  color: var(--el-color-danger-dark-2);
}
.range-notes {
  display: flex;
  flex-wrap: wrap;
  gap: 12px;
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.range-note--warn {
  color: var(--el-color-warning);
}
</style>
