<template>
    <UiTableColumn :label="t('iotAssembly.registerArea')" min-width="180">
        <template #default="{ row }">
            <UiSelect v-if="row.address" v-model="row.address.area"
                :aria-label="label(row, 'registerArea')" @change="emit('changeArea', row)">
                <!-- 标题直接用库的 `label`：区名与标题都是协议词汇，只有这一份（与 S7 / 三族的区下拉同一处置）。 -->
                <UiOption v-for="area in modbusAreas" :key="area.value" :value="area.value"
                    :label="area.label" />
            </UiSelect>
            <!-- 已绑定但地址是高级语法（结构化编辑器表达不了）：退回原始地址编辑器，无损维护。 -->
            <ProtocolAddressInput v-else-if="getBinding(row.property.key)"
                v-model="getBinding(row.property.key)!.readAddress" :connection="connection(row)"
                :property-title="row.property.title" :schema="row.property.schema"
                :label="t('iotAssembly.readAddress')" />
            <!-- 组件不再带模板点位，新点位的第一条地址从这里开始。 -->
            <UiButton v-else-if="connection(row)" link type="primary" @click="emit('startDraft', row)">
                {{ t('iotAssembly.fillAddress') }}
            </UiButton>
        </template>
    </UiTableColumn>
    <UiTableColumn :label="t('iotAssembly.registerAddress')" min-width="145">
        <template #default="{ row }">
            <ModbusOffsetInput v-if="row.address" :address="row.address" :dialect="dialect"
                :label="label(row, 'registerAddress')" @change="setOffset(row, $event)" />
            <ProtocolAddressInput v-else-if="getBinding(row.property.key)"
                v-model="getBinding(row.property.key)!.writeAddress" :connection="connection(row)"
                :property-title="row.property.title" :schema="row.property.schema"
                :disabled="row.property.schema.readOnly" :label="t('iotAssembly.writeAddress')" writable />
        </template>
    </UiTableColumn>
    <UiTableColumn :label="t('iotAssembly.wireType')" min-width="135">
        <template #default="{ row }"><UiSelect v-if="row.address" v-model="row.address.dataType"
                :disabled="row.address.bitPacked" :aria-label="label(row, 'wireType')" @change="emit('commit', row)">
                <UiOption v-for="type in typesFor(row)" :key="type" :value="type" :label="type" />
            </UiSelect>
            <UiInputNumber v-if="row.address && isTextType(row.address.dataType)"
                v-model="row.address.stringLength" :min="1" :max="250" :precision="0" :controls="false"
                :aria-label="label(row, 'stringLength')" @change="emit('commit', row)" />
            <UiInputNumber v-if="row.address?.bitPacked" v-model="row.address.bit" :min="0" :max="PLC_WORD_MAX_BIT"
                :precision="0"
                :controls="false" :aria-label="label(row, 'bitIndex')" @change="emit('commit', row)" />
        </template>
    </UiTableColumn>
    <UiTableColumn :label="t('iotAssembly.accessMode')" min-width="120">
        <template #default="{ row }"><UiSelect v-if="row.address" v-model="row.access"
                :aria-label="label(row, 'accessMode')" @change="emit('commit', row)">
                <UiOption value="read" :label="t('iotAssembly.access.read')"
                    :disabled="row.property.schema.writeOnly" />
                <UiOption value="write" :label="t('iotAssembly.access.write')" :disabled="!canWrite(row)" />
                <UiOption value="readwrite" :label="t('iotAssembly.access.readwrite')"
                    :disabled="!canWrite(row) || row.property.schema.writeOnly" /> </UiSelect></template>
    </UiTableColumn>
    <UiTableColumn :label="t('iotAssembly.elementCount')" min-width="110">
        <template #default="{ row }"><UiInputNumber v-if="row.address" v-model="row.address.count" :min="1"
                :precision="0" :controls="false"
                :disabled="connection(row)?.driverId === 'modbus-strict' || row.address.bitPacked"
                :aria-label="label(row, 'elementCount')" @change="changeCount(row)" /></template>
    </UiTableColumn>
</template>
<script setup lang="ts">
import { UiTableColumn, UiSelect, UiOption, UiButton, UiInputNumber } from '@zjarlin/ui-overlay'
import { useI18n } from 'vue-i18n'
import type { ConnectionConfiguration, DriverDescriptor, PropertyConfiguration } from '../shared/types.ts'
import ModbusOffsetInput from './ModbusOffsetInput.vue'
import {
  isTextType,
  modbusAreas,
  numericTypes,
  parseModbusOffset,
  stringTypes,
  type ModbusDialect
} from './protocolAddress.ts'
import {
    PLC_WORD_MAX_BIT,
    isModbusBitArea,
    isModbusWritableArea,
    plcDataTypeSpec
} from '@zjarlin/plc4x-ts/shared'
import ProtocolAddressInput from './ProtocolAddressInput.vue'
import type { MappingDraft } from './useModbusMapping.ts'
const props = defineProps<{
    connections: ConnectionConfiguration[]
    drivers: DriverDescriptor[]
    dialect: ModbusDialect
    getBinding: (key: string) => PropertyConfiguration | undefined
}>()
const emit = defineEmits<{
    commit: [row: MappingDraft]
    changeArea: [row: MappingDraft]
    startDraft: [row: MappingDraft]
}>()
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
/**
 * 可选类型：位区只有 BOOL、严格校验驱动只有 16 位无符号、其余按库的类型表。
 *
 * `modbus-strict` 的 `['INT', 'UINT']` 是**平台专属驱动**的限制（它只读单点 16 位），
 * 不是 Modbus 协议事实，所以留在业务侧；类型名本身仍取库里的那批。
 */
function typesFor(row: MappingDraft) {
    if (isModbusBitArea(row.address?.area || '')) return ['BOOL']
    if (connection(row)?.driverId === 'modbus-strict') return ['INT', 'UINT']
    return [...numericTypes, ...stringTypes]
}
function canWrite(row: MappingDraft) {
    const link = connection(row)
    return (
        !row.property.schema.readOnly &&
        isModbusWritableArea(row.address?.area || '') &&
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
