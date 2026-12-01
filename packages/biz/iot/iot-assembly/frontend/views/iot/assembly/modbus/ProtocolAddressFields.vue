<template>
  <template v-if="model.kind === 'modbus'">
    <el-form-item label="存储区"><el-select v-model="model.area" @change="changeArea"><el-option v-for="area in modbusAreas" :key="area.value" :value="area.value" :label="area.label" :disabled="writable && ['discrete-input', 'input-register'].includes(area.value)" /></el-select></el-form-item>
    <el-form-item label="地址基准"><el-segmented v-model="addressBase" :options="[{ label: '协议偏移（0 起）', value: 0 }, { label: '寄存器编号（1 起）', value: 1 }]" /></el-form-item>
    <el-form-item :label="addressBase === 0 ? '协议偏移' : '寄存器编号'"><el-input-number :model-value="model.offset + addressBase" :min="addressBase" :max="65534 + addressBase" :precision="0" @update:model-value="setOffset" /></el-form-item>
    <el-form-item label="寄存器取位">
      <el-switch v-model="model.bitPacked" :disabled="!registerArea" />
      <span class="bit-hint">{{ registerArea ? '一个寄存器打包多路数字量（DI 网关）' : '仅保持/输入寄存器支持取位' }}</span>
    </el-form-item>
    <el-form-item v-if="model.bitPacked" label="位号"><el-input-number v-model="model.bit" :min="0" :max="15" :precision="0" /></el-form-item>
    <template v-else>
      <el-form-item label="数据类型"><el-select v-model="model.dataType"><el-option v-for="type in modbusTypes" :key="type" :value="type" :label="type" /></el-select></el-form-item>
      <el-form-item v-if="['STRING', 'WSTRING'].includes(model.dataType)" label="字符串长度"><el-input-number v-model="model.stringLength" :min="1" :max="250" :precision="0" /></el-form-item>
    </template>
    <el-form-item label="从站地址"><el-input-number v-model="model.unitId" :min="station.min" :max="station.max" :precision="0" :controls="false" :placeholder="`继承连接：${unitId}`" /></el-form-item>
    <el-form-item label="字节序"><el-select v-model="model.byteOrder" clearable :placeholder="`继承连接：${byteOrder}`"><el-option v-for="order in byteOrders" :key="order" :value="order" :label="order" /></el-select></el-form-item>
    <el-descriptions :column="1" size="small" class="context"><el-descriptions-item label="实际从站">{{ model.unitId ?? unitId }}</el-descriptions-item><el-descriptions-item label="实际字节序">{{ model.byteOrder || byteOrder }}</el-descriptions-item></el-descriptions>
  </template>
  <template v-else-if="model.kind === 's7'">
    <el-form-item label="存储区"><el-select v-model="model.area"><el-option v-for="area in s7Areas" :key="area.value" :value="area.value" :label="area.label" /></el-select></el-form-item>
    <el-form-item v-if="model.area === 'DB'" label="DB 编号"><el-input-number v-model="model.block" :min="1" :max="64000" :precision="0" /></el-form-item>
    <el-form-item label="字节偏移"><el-input-number v-model="model.offset" :min="0" :max="2097151" :precision="0" /></el-form-item>
    <el-form-item label="数据类型"><el-select v-model="model.dataType"><el-option v-for="type in numericTypes" :key="type" :value="type" :label="type" /></el-select></el-form-item>
    <el-form-item v-if="model.dataType === 'BOOL'" label="位偏移"><el-input-number v-model="model.bit" :min="0" :max="7" :precision="0" /></el-form-item>
  </template>
  <template v-else-if="model.kind === 'plc-device'">
    <el-form-item label="设备/区域"><el-select v-model="model.area"><el-option v-for="area in plcDeviceAreas[model.family]" :key="area.value" :value="area.value" :label="area.label" /></el-select></el-form-item>
    <el-form-item :label="model.family === 'ge' ? '编号（1 起）' : model.family === 'omron' ? '字地址' : '设备号'">
      <el-input-number v-model="model.offset" :min="model.family === 'ge' ? 1 : 0" :max="model.family === 'ge' ? 65536 : model.family === 'omron' ? 65535 : 16777215" :precision="0" />
    </el-form-item>
    <el-form-item label="数据类型"><el-select v-model="model.dataType"><el-option v-for="type in plcTypes" :key="type" :value="type" :label="type" /></el-select></el-form-item>
    <el-form-item v-if="model.family === 'omron' && model.dataType === 'BOOL'" label="位号"><el-input-number v-model="model.bit" :min="0" :max="15" :precision="0" /></el-form-item>
    <el-form-item v-if="model.family === 'melsec'" label="站号"><el-input-number v-model="model.station" :min="0" :max="255" :controls="false" placeholder="继承连接：0" /></el-form-item>
  </template>
  <template v-else-if="model.kind === 'mqtt'">
    <el-form-item label="主题"><el-input v-model="model.topic" placeholder="device/state" /></el-form-item>
    <el-form-item label="JSON Pointer"><el-input v-model="model.pointer" placeholder="/temperature，留空表示整个报文" /></el-form-item>
    <el-alert type="info" :closable="false" show-icon>
      <template #title>对象路径使用 RFC 6901，例如 <code>/values~1current</code> 对应字段 <code>values/current</code>。</template>
    </el-alert>
  </template>
  <template v-else>
    <el-form-item label="命名空间"><el-input-number v-model="model.namespace" :min="0" :max="65535" :precision="0" /></el-form-item>
    <el-form-item label="标识类型"><el-select v-model="model.identifierType"><el-option v-for="item in identifiers" :key="item.value" :value="item.value" :label="item.label" /></el-select></el-form-item>
    <el-form-item label="节点标识"><el-input v-model="model.identifier" /></el-form-item>
    <template v-if="connection.driverId !== 'opcua'">
      <el-form-item label="属性"><el-input v-model="model.attribute" placeholder="Value（13）" clearable /></el-form-item>
      <el-form-item label="数据类型"><el-select v-model="model.dataType" clearable placeholder="由服务端返回值确定"><el-option v-for="type in numericTypes" :key="type" :value="type" :label="type" /></el-select></el-form-item>
    </template>
  </template>
  <template v-if="model.kind === 'modbus' || model.kind === 's7' || model.kind === 'plc-device'">
    <el-form-item label="数组"><el-switch v-model="model.array" /></el-form-item>
    <el-form-item v-if="model.array" label="元素数量"><el-input-number v-model="model.count" :min="1" :max="65535" :precision="0" /></el-form-item>
  </template>
</template>
<script setup lang="ts">
import { computed, ref } from 'vue'
import type { ConnectionConfiguration } from '../shared/types'
import type { ProtocolAddress } from './protocolAddress'
import { byteOrders, modbusAreas, numericTypes, plcBitAreas, plcDeviceAreas, plcWordOnlyAreas, s7Areas } from './protocolAddress'
import { connectionOption } from '../connection/connectionParameters.ts'
import { stationRangeFor } from './stationRange.ts'

const props = defineProps<{ connection: ConnectionConfiguration; writable: boolean }>()
const model = defineModel<ProtocolAddress>({ required: true })
const addressBase = ref(0)
/** 取位只对寄存器区有意义；线圈/离散输入本身就是位。 */
const registerArea = computed(() =>
  model.value.kind === 'modbus' && ['holding-register', 'input-register'].includes(model.value.area)
)
const unitId = computed(() => connectionOption(props.connection.connectionString, 'unit-id') || '1')
/**
 * 点位级站号区间与连接级**同一个来源**（库的 `modbusStationRange`）。
 *
 * 早先这里按 `protocolCode === 'modbus-tcp'` 二分：`modbus-udp`（MBAP 帧，0..255）
 * 被当成串口限到 247，`modbus-rtu-over-tcp` / `modbus-ascii-over-tcp`（串行帧）
 * 被当成 MBAP 放行到 255。判据是帧格式，不是传输。
 */
const station = computed(() => stationRangeFor(props.connection.protocolCode))
const byteOrder = computed(() => connectionOption(props.connection.connectionString, 'byte-order') || 'BIG_ENDIAN')
const modbusTypes = computed(() => model.value.kind === 'modbus' && ['coil', 'discrete-input'].includes(model.value.area) ? ['BOOL'] : [...numericTypes, 'STRING', 'WSTRING'])
const plcTypes = computed(() => {
  if (model.value.kind !== 'plc-device') return numericTypes
  const { family, area } = model.value
  if (plcBitAreas[family].includes(area)) return ['BOOL']
  if (plcWordOnlyAreas[family].includes(area)) return numericTypes.filter((type) => type !== 'BOOL')
  return numericTypes
})
const identifiers = [{ value: 's', label: '字符串（s）' }, { value: 'i', label: '数字（i）' }, { value: 'g', label: 'GUID（g）' }, { value: 'b', label: '二进制（b）' }]
function setOffset(value: number | undefined) {
  if (value !== undefined && model.value.kind === 'modbus') {
    model.value.offset = value - addressBase.value
  }
}
function changeArea() {
  if (model.value.kind !== 'modbus') return
  if (['coil', 'discrete-input'].includes(model.value.area)) {
    model.value.dataType = 'BOOL'
    // 线圈/离散输入本身就是位，取位写法在这里没有意义，显式关掉。
    model.value.bitPacked = false
    model.value.bit = undefined
  }
}
</script>
<style scoped>
.bit-hint {
  margin-left: 8px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.context { margin: 0 0 18px 120px; }
</style>
