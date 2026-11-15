<template>
  <el-row v-if="serial" :gutter="20">
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="串口"><el-input :model-value="serialPort(model)" placeholder="/dev/ttyUSB0 / COM3" @update:model-value="model = updateSerialPort(model, $event)" /></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="波特率"><el-input-number :model-value="numberValue('serial.baud-rate')" :min="50" :max="4000000" :step="1200" :precision="0" @update:model-value="setParameter('serial.baud-rate', $event)" /></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="数据位"><el-select :model-value="numberValue('serial.data-bits')" @update:model-value="setParameter('serial.data-bits', $event)"><el-option v-for="bits in (protocolCode === 'modbus-rtu' ? [8] : [7, 8])" :key="bits" :label="String(bits)" :value="bits" /></el-select></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="停止位"><el-select :model-value="numberValue('serial.stop-bits')" @update:model-value="setParameter('serial.stop-bits', $event)"><el-option v-for="bits in [1, 2]" :key="bits" :label="String(bits)" :value="bits" /></el-select></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="校验位"><el-select :model-value="String(connectionParameter(model, 'serial.parity')).toLowerCase()" @update:model-value="setParameter('serial.parity', $event)"><el-option v-for="item in parity" :key="item.value" :label="item.label" :value="item.value" /></el-select></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8"><el-form-item label="从站地址"><el-input-number :model-value="numberValue('default-unit-identifier')" :min="1" :max="247" :precision="0" @update:model-value="setParameter('default-unit-identifier', $event)" /></el-form-item></el-col>
  </el-row>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { connectionParameter, isSerialConnection, serialPort, updateConnectionParameter, updateSerialPort } from '../connection/connectionParameters'
import type { ConnectionParameter } from '../connection/connectionParameters'

defineProps<{ protocolCode: string }>()
const model = defineModel<string>({ required: true })
const serial = computed(() => isSerialConnection(model.value))
const parity = [
  { value: 'none', label: '无校验 (N)' },
  { value: 'even', label: '偶校验 (E)' },
  { value: 'odd', label: '奇校验 (O)' },
  { value: 'mark', label: '标记 (M)' },
  { value: 'space', label: '空格 (S)' }
]
const numberValue = (key: ConnectionParameter) => Number(connectionParameter(model.value, key))
function setParameter(key: ConnectionParameter, value: string | number | undefined) {
  if (value === undefined || value === '') {
    return
  }
  model.value = updateConnectionParameter(model.value, key, value)
}
</script>
<style scoped>
.el-select, .el-input-number { width: 100%; }
</style>
