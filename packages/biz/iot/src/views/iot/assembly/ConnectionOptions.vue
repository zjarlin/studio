<template>
  <el-form-item v-if="options.length" label="连接参数">
    <div class="options-grid">
      <div v-for="option in options" :key="option.name" class="option-field">
        <el-tooltip :content="option.description || option.name" placement="top">
          <label :for="`${id}-${option.name}`">{{ labels[option.name] || option.name }}<span v-if="option.required" class="required"> *</span></label>
        </el-tooltip>
        <el-switch v-if="option.type === 'BOOLEAN'" :id="`${id}-${option.name}`" :model-value="value(option) === 'true'" @update:model-value="set(option.name, $event)" />
        <el-input-number v-else-if="integerTypes.includes(option.type)" :id="`${id}-${option.name}`" :model-value="numericValue(option)" :min="option.name === 'default-unit-identifier' ? (protocolCode === 'modbus-tcp' ? 0 : 1) : undefined" :max="option.name === 'default-unit-identifier' ? (protocolCode === 'modbus-tcp' ? 255 : 247) : undefined" :precision="0" :controls="false" :placeholder="option.defaultValue" @update:model-value="set(option.name, $event)" />
        <el-select v-else-if="choices[option.name]" :id="`${id}-${option.name}`" :model-value="value(option)" clearable @update:model-value="set(option.name, $event)"><el-option v-for="choice in choices[option.name]" :key="choice" :label="choice" :value="choice" /></el-select>
        <el-input v-else :id="`${id}-${option.name}`" :model-value="connectionOption(model, option.name) || ''" :type="option.secret ? 'password' : 'text'" :show-password="option.secret" :placeholder="option.defaultValue" clearable @update:model-value="set(option.name, $event)" />
      </div>
    </div>
  </el-form-item>
</template>
<script setup lang="ts">
import { computed, useId } from 'vue'
import type { DriverDescriptor } from './types'
import { connectionOption, connectionTransport, isSerialConnection, serialDefaults, updateConnectionOption } from './connectionParameters'

const props = defineProps<{ driver?: DriverDescriptor; protocolCode: string; exclude?: string[] }>()
const model = defineModel<string>({ required: true })
const id = useId()
const integerTypes = ['INT', 'INTEGER', 'LONG', 'SHORT']
// 超时由运行时统一写入，串口常用字段由专属表单编辑，避免重复配置。
const runtimeOptions = new Set(['request-timeout-ms', 'tcp.connect-timeout-ms'])
const options = computed(() => {
  const transport = connectionTransport(model.value) || props.driver?.defaultTransport
  const hasSerialForm = ['modbus-rtu', 'modbus-ascii'].includes(props.protocolCode) && isSerialConnection(model.value)
  return props.driver?.options.filter((option) =>
    !runtimeOptions.has(option.name) &&
    !props.exclude?.includes(option.name) &&
    (!option.transport || option.transport === transport) &&
    !(hasSerialForm && option.name in serialDefaults)
  ) || []
})
const labels: Record<string, string> = {
  'default-unit-identifier': '默认从站地址', 'default-payload-byte-order': '默认字节序', 'ping-address': '探测地址',
  'cotp.remote-rack': '远端机架', 'cotp.remote-slot': '远端插槽', 'cotp.local-rack': '本地机架', 'cotp.local-slot': '本地插槽',
  'controller-type': '控制器型号', 'security-policy': '安全策略', 'security-mode': '安全模式', username: '用户名', password: '密码',
  'serial.flow-control': '流控', 'serial.read-timeout-ms': '串口读取超时（毫秒）', 'serial.write-timeout-ms': '串口写入超时（毫秒）',
  qos: 'QoS', 'max-age-ms': '数据有效期（毫秒）', 'keep-alive': '心跳（秒）'
}
const choices: Record<string, string[]> = {
  'default-payload-byte-order': ['BIG_ENDIAN', 'LITTLE_ENDIAN', 'BIG_ENDIAN_BYTE_SWAP', 'LITTLE_ENDIAN_BYTE_SWAP'],
  'serial.flow-control': ['none', 'rts-cts', 'xon-xoff']
}
type Option = DriverDescriptor['options'][number]
const value = (option: Option) => connectionOption(model.value, option.name) ?? option.defaultValue
const numericValue = (option: Option) => {
  const text = value(option)
  return text === undefined || text === '' ? undefined : Number(text)
}
function set(key: string, value: string | number | boolean | undefined) {
  model.value = updateConnectionOption(model.value, key, value)
}
</script>
<style scoped>
.options-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(220px, 100%), 1fr)); gap: 12px 20px; width: 100%; }
.option-field { display: grid; gap: 4px; min-width: 0; }.option-field label { overflow-wrap: anywhere; line-height: 1.5; }
.el-input-number, .el-select { width: 100%; }.required { color: var(--el-color-danger); }
</style>
