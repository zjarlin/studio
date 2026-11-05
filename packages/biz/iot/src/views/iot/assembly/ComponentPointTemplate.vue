<template>
  <el-table :data="rows" :empty-text="t('iotSetup.noModel')">
    <el-table-column :label="t('iotSetup.property')" min-width="160">
      <template #default="{ row }"
        ><strong>{{ row.title }}</strong> <div class="identifier">{{ row.key }}</div></template
      >
    </el-table-column>
    <el-table-column :label="t('iotSetup.readAddress')" min-width="220">
      <template #default="{ row }"
        ><el-input
          :model-value="mapping(row.key)?.readAddress"
          :disabled="row.writeOnly"
          :aria-label="`${row.title} · ${t('iotSetup.readAddress')}`"
          :placeholder="driver?.addressExample"
          @update:model-value="set(row.key, 'readAddress', $event)"
      /></template>
    </el-table-column>
    <el-table-column :label="t('iotSetup.writeAddress')" min-width="220">
      <template #default="{ row }"
        ><el-input
          :model-value="mapping(row.key)?.writeAddress"
          :disabled="row.readOnly || !driver?.operations.includes('WRITE')"
          :aria-label="`${row.title} · ${t('iotSetup.writeAddress')}`"
          :placeholder="driver?.addressExample"
          @update:model-value="set(row.key, 'writeAddress', $event)"
      /></template>
    </el-table-column>
    <el-table-column :label="t('iotSetup.scale')" width="120">
      <template #default="{ row }"
        ><el-input-number
          :model-value="mapping(row.key)?.scale ?? 1"
          :controls="false"
          :aria-label="`${row.title} · ${t('iotSetup.scale')}`"
          @update:model-value="set(row.key, 'scale', $event ?? 1)"
      /></template>
    </el-table-column>
    <el-table-column :label="t('iotSetup.offset')" width="120">
      <template #default="{ row }"
        ><el-input-number
          :model-value="mapping(row.key)?.offset ?? 0"
          :controls="false"
          :aria-label="`${row.title} · ${t('iotSetup.offset')}`"
          @update:model-value="set(row.key, 'offset', $event ?? 0)"
      /></template>
    </el-table-column>
  </el-table>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ComponentProperty, DriverDescriptor, ModelDocument } from './types'
const props = defineProps<{
  document?: ModelDocument
  driver?: DriverDescriptor
}>()
const model = defineModel<ComponentProperty[]>({ required: true })
const { t } = useI18n()
type Schema = { title?: string; readOnly?: boolean; writeOnly?: boolean }
const rows = computed(() => {
  if (!props.document) return []
  const document = JSON.parse(props.document.document) as {
    properties?: Record<string, Schema>
  }
  return Object.entries(document.properties || {}).map(([key, schema]) => ({
    key,
    ...schema,
    title: schema.title || key
  }))
})
const mapping = (key: string) => model.value.find((point) => point.key === key)
function set(
  key: string,
  field: 'readAddress' | 'writeAddress' | 'scale' | 'offset',
  value: string | number
) {
  const point = {
    key,
    scale: 1,
    offset: 0,
    ...mapping(key),
    [field]: typeof value === 'string' ? value.trim() : value
  }
  model.value = [...model.value.filter((item) => item.key !== key), point].filter(
    (item) => item.readAddress || item.writeAddress
  )
}
</script>
<style scoped>
.identifier {
  font-size: 12px;
  color: var(--el-text-color-secondary);
}
.el-input-number {
  width: 100%;
}
</style>
