<template>
  <el-form inline label-width="100px" :disabled="disabled">
    <el-form-item label="串口模式"><el-select v-model="model.mode"><el-option label="虚拟串口对" value="virtual" /><el-option label="物理串口" value="physical" /></el-select></el-form-item>
    <el-form-item v-if="model.mode === 'physical'" label="服务端串口"><el-input v-model="model.port" placeholder="/dev/ttyUSB0" /></el-form-item>
    <el-form-item v-if="model.mode === 'physical'" label="客户端串口"><el-input v-model="model.clientPort" placeholder="/dev/ttyUSB1" /></el-form-item>
    <el-form-item label="波特率"><el-input-number v-model="model.baudRate" :min="50" :max="4000000" :step="1200" /></el-form-item>
    <el-form-item label="数据位"><el-select v-model="model.dataBits"><el-option v-for="bits in (protocol === 'modbus-rtu' ? [8] : [7, 8])" :key="bits" :label="String(bits)" :value="bits" /></el-select></el-form-item>
    <el-form-item label="校验位"><el-select v-model="model.parity"><el-option v-for="item in parity" :key="item.value" :label="item.label" :value="item.value" /></el-select></el-form-item>
    <el-form-item label="停止位"><el-select v-model="model.stopBits"><el-option v-for="bits in [1, 2]" :key="bits" :label="String(bits)" :value="bits" /></el-select></el-form-item>
  </el-form>
  <el-alert :closable="false" :title="model.mode === 'virtual' ? '启动后自动创建一对虚拟串口：模拟器使用服务端端口，采集与调试使用返回的客户端连接地址。' : '服务端占用所选串口；外部客户端使用线缆另一端的串口，并保持波特率、数据位、校验位和停止位一致。'" />
</template>
<script setup lang="ts">
import type { SerialConfiguration } from './types'
defineProps<{ protocol: string; disabled: boolean }>()
const model = defineModel<SerialConfiguration>({ required: true })
const parity = [{ value: 'none', label: '无校验 (N)' }, { value: 'even', label: '偶校验 (E)' }, { value: 'odd', label: '奇校验 (O)' }, { value: 'mark', label: '标记 (M)' }, { value: 'space', label: '空格 (S)' }]
</script>
<style scoped>
.el-form--inline :deep(.el-select) { width: 180px; }
</style>
