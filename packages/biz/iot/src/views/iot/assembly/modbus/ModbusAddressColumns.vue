<template>
  <el-table-column :label="t('iotAssembly.registerArea')" min-width="180">
    <template #default="{ row }"
      ><el-select
        v-if="row.address"
        v-model="row.address.area"
        :aria-label="label(row, 'registerArea')"
        @change="emit('changeArea', row)"
      >
        <el-option
          v-for="area in modbusAreas"
          :key="area.value"
          :value="area.value"
          :label="t(`iotAssembly.areas.${area.value}`)"
        />
      </el-select>
      <ProtocolAddressInput
        v-else-if="getBinding(row.property.key)"
        v-model="getBinding(row.property.key)!.readAddress"
        :connection="connection(row)"
        :property-title="row.property.title"
        :schema="row.property.schema"
        :label="t('iotAssembly.readAddress')"
      />
    </template>
  </el-table-column>
  <el-table-column :label="t('iotAssembly.registerAddress')" min-width="145">
    <template #default="{ row }"
      ><ModbusOffsetInput
        v-if="row.address"
        :address="row.address"
        :dialect="dialect"
        :label="label(row, 'registerAddress')"
        @change="setOffset(row, $event)"
      />
      <ProtocolAddressInput
        v-else-if="getBinding(row.property.key)"
        v-model="getBinding(row.property.key)!.writeAddress"
        :connection="connection(row)"
        :property-title="row.property.title"
        :schema="row.property.schema"
        :disabled="row.property.schema.readOnly"
        :label="t('iotAssembly.writeAddress')"
        writable
      />
    </template>
  </el-table-column>
  <el-table-column :label="t('iotAssembly.wireType')" min-width="135">
    <template #default="{ row }"
      ><el-select
        v-if="row.address"
        v-model="row.address.dataType"
        :disabled="row.address.bitPacked"
        :aria-label="label(row, 'wireType')"
        @change="emit('commit', row)"
      >
        <el-option v-for="type in typesFor(row)" :key="type" :value="type" :label="type" />
      </el-select>
      <el-input-number
        v-if="row.address && ['STRING', 'WSTRING'].includes(row.address.dataType)"
        v-model="row.address.stringLength"
        :min="1"
        :max="250"
        :precision="0"
        :controls="false"
        :aria-label="label(row, 'stringLength')"
        @change="emit('commit', row)"
      />
      <el-input-number
        v-if="row.address?.bitPacked"
        v-model="row.address.bit"
        :min="0"
        :max="15"
        :precision="0"
        :controls="false"
        :aria-label="label(row, 'bitIndex')"
        @change="emit('commit', row)"
      />
    </template>
  </el-table-column>
  <el-table-column :label="t('iotAssembly.accessMode')" min-width="120">
    <template #default="{ row }"
      ><el-select
        v-if="row.address"
        v-model="row.access"
        :aria-label="label(row, 'accessMode')"
        @change="emit('commit', row)"
      >
        <el-option
          value="read"
          :label="t('iotAssembly.access.read')"
          :disabled="row.property.schema.writeOnly"
        />
        <el-option
          value="write"
          :label="t('iotAssembly.access.write')"
          :disabled="!canWrite(row)"
        />
        <el-option
          value="readwrite"
          :label="t('iotAssembly.access.readwrite')"
          :disabled="!canWrite(row) || row.property.schema.writeOnly"
        /> </el-select
    ></template>
  </el-table-column>
  <el-table-column :label="t('iotAssembly.elementCount')" min-width="110">
    <template #default="{ row }"
      ><el-input-number
        v-if="row.address"
        v-model="row.address.count"
        :min="1"
        :precision="0"
        :controls="false"
        :disabled="connection(row)?.driverId === 'modbus-strict' || row.address.bitPacked"
        :aria-label="label(row, 'elementCount')"
        @change="changeCount(row)"
    /></template>
  </el-table-column>
</template>
<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ConnectionConfiguration, DriverDescriptor, PropertyConfiguration } from '../shared/types'
import type { MappingDraft } from './useModbusMapping'
import { parseModbusOffset, modbusAreas, numericTypes, type ModbusDialect } from './protocolAddress'
import ProtocolAddressInput from './ProtocolAddressInput.vue'
import ModbusOffsetInput from './ModbusOffsetInput.vue'
const props = defineProps<{
  connections: ConnectionConfiguration[]
  drivers: DriverDescriptor[]
  dialect: ModbusDialect
  getBinding: (key: string) => PropertyConfiguration | undefined
}>()
const emit = defineEmits<{ commit: [row: MappingDraft]; changeArea: [row: MappingDraft] }>()
const { t } = useI18n()
const connection = (row: MappingDraft) =>
  props.connections.find((item) => item.id === row.connectionId)
const label = (row: MappingDraft, key: string) =>
  `${row.property.title} · ${t(`iotAssembly.${key}`)}`
function changeCount(row: MappingDraft) {
  if (!row.address) return
  row.address.array = row.address.count > 1
  emit('commit', row)
}
function typesFor(row: MappingDraft) {
  if (['coil', 'discrete-input'].includes(row.address?.area || '')) return ['BOOL']
  if (connection(row)?.driverId === 'modbus-strict') return ['INT', 'UINT']
  return [...numericTypes, 'STRING', 'WSTRING']
}
function canWrite(row: MappingDraft) {
  const link = connection(row)
  return (
    !row.property.schema.readOnly &&
    ['coil', 'holding-register'].includes(row.address?.area || '') &&
    !!props.drivers
      .find((driver) => driver.driverId === link?.driverId)
      ?.operations.includes('WRITE')
  )
}
function setOffset(row: MappingDraft, value: number | undefined) {
  if (!row.address) return
  row.edited = true
  try {
    if (value === undefined) throw new Error(t('iotAssembly.addressRequired'))
    row.address.offset = parseModbusOffset(value, row.address.area, props.dialect)
    row.addressError = ''
    emit('commit', row)
  } catch (error) {
    row.addressError = error instanceof Error ? error.message : String(error)
    row.error = row.addressError
  }
}
</script>
<style scoped>
small {
  display: block;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
</style>
