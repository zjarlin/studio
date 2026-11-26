<template>
  <section class="point-template">
    <el-alert v-if="driver" type="info" :closable="false" class="hint">
      <template #title>{{ t('iotSetup.addressFormatTitle', { protocol: driver.name || driver.code }) }}</template>
      <div class="hint-body">
        <div>{{ t('iotSetup.addressFormatHint', { example: driver.addressExample || '—' }) }}</div>
        <div v-if="formatDetail" class="format-detail"><code>{{ formatDetail }}</code></div>
        <div>{{ t('iotSetup.pointHint') }}</div>
      </div>
    </el-alert>
    <el-alert
      v-if="unaddressable.length"
      type="warning"
      :closable="false"
      class="hint"
      :title="t('iotSetup.unaddressableHint', { keys: unaddressable.join('、') })"
    />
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
            :disabled="!!readDisabledReason(row)"
            :aria-label="`${row.title} · ${t('iotSetup.readAddress')}`"
            :placeholder="readDisabledReason(row) || driver?.addressExample"
            @update:model-value="set(row.key, 'readAddress', $event)"
        /></template>
      </el-table-column>
      <el-table-column :label="t('iotSetup.writeAddress')" min-width="220">
        <template #default="{ row }"
          ><el-input
            :model-value="mapping(row.key)?.writeAddress"
            :disabled="!!writeDisabledReason(row)"
            :aria-label="`${row.title} · ${t('iotSetup.writeAddress')}`"
            :placeholder="writeDisabledReason(row) || driver?.addressExample"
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
  </section>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ComponentProperty, DriverDescriptor, ModelDocument } from '../shared/types'
import type { ComponentPointRow, ComponentPointSchema } from '../assetTypes'
const props = defineProps<{
  document?: ModelDocument
  driver?: DriverDescriptor
}>()
const model = defineModel<ComponentProperty[]>({ required: true })
const { t } = useI18n()
const rows = computed<ComponentPointRow[]>(() => {
  if (!props.document) return []
  const document = JSON.parse(props.document.document) as {
    properties?: Record<string, ComponentPointSchema>
  }
  return Object.entries(document.properties || {}).map(([key, schema]) => ({
    key,
    ...schema,
    title: schema.title || key
  }))
})
const mapping = (key: string) => model.value.find((point) => point.key === key)

/** 禁用原因同时充当 placeholder，避免灰框看起来像“坏了”却没有任何说明。 */
function readDisabledReason(row: ComponentPointRow) {
  return row.writeOnly ? t('iotSetup.writeOnlyProperty') : ''
}
function writeDisabledReason(row: ComponentPointRow) {
  if (row.readOnly) return t('iotSetup.readOnlyProperty')
  if (!props.driver?.operations.includes('WRITE')) return t('iotSetup.writeUnsupported')
  return ''
}
/** 两个方向都被禁用的属性：回到物模型步骤修正，否则这一行永远填不进地址。 */
const unaddressable = computed(() =>
  rows.value
    .filter((row) => readDisabledReason(row) && writeDisabledReason(row))
    .map((row) => row.key)
)
const formatDetail = computed(() => {
  const code = props.driver?.code || ''
  if (code.startsWith('modbus')) return t('iotSetup.addressFormatModbus')
  if (code === 's7' || code.startsWith('siemens-s7')) return t('iotSetup.addressFormatS7')
  if (code.startsWith('melsec-mc-')) return t('iotSetup.addressFormatMelsec')
  if (code.startsWith('omron-fins-')) return t('iotSetup.addressFormatOmron')
  if (code === 'ge-srtp') return t('iotSetup.addressFormatGe')
  if (code === 'opcua') return t('iotSetup.addressFormatOpcua')
  if (code === 'mqtt') return t('iotSetup.addressFormatMqtt')
  return ''
})

/**
 * 保留所有编辑过的行：倍率、偏移可以单独先改，未填地址的行不在此处丢弃，
 * 由 ComponentWizard 在保存前过滤；否则改完换算值立刻被删，输入框会回弹。
 */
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
  model.value = [...model.value.filter((item) => item.key !== key), point]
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
.hint {
  margin-bottom: 12px;
}
.hint-body {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  line-height: 1.6;
}
.format-detail code {
  overflow-wrap: anywhere;
}
</style>
