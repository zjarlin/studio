<template>
  <el-row v-if="serial" :gutter="20">
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="串口"><el-input :model-value="serialPort(model)" placeholder="/dev/ttyUSB0 / COM3" @update:model-value="model = updateSerialPort(model, $event)" /></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="波特率"><el-input-number :model-value="numberValue('baud-rate')" :min="baudRate.min" :max="baudRate.max" :step="1200" :precision="0" @update:model-value="setParameter('baud-rate', $event)" /></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="数据位"><el-select :model-value="numberValue('data-bits')" @update:model-value="setParameter('data-bits', $event)"><el-option v-for="bits in dataBits" :key="bits" :label="String(bits)" :value="bits" /></el-select></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="停止位"><el-select :model-value="numberValue('stop-bits')" @update:model-value="setParameter('stop-bits', $event)"><el-option v-for="bits in [1, 2]" :key="bits" :label="String(bits)" :value="bits" /></el-select></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8">
      <el-form-item label="校验位"><el-select :model-value="String(connectionParameter(model, 'parity')).toLowerCase()" @update:model-value="setParameter('parity', $event)"><el-option v-for="item in parity" :key="item.value" :label="item.label" :value="item.value" /></el-select></el-form-item>
    </el-col>
    <el-col :xs="24" :sm="12" :lg="8"><el-form-item label="从站地址"><el-input-number :model-value="numberValue('unit-id')" :min="station.min" :max="station.max" :precision="0" @update:model-value="setParameter('unit-id', $event)" /></el-form-item></el-col>
  </el-row>
</template>
<script setup lang="ts">
/**
 * Modbus 的串口表单（`modbus-rtu` / `modbus-ascii`）。
 *
 * 键名用库里的规范名（`baud-rate` / `data-bits` / `stop-bits` / `parity` / `unit-id`），
 * 与驱动 `connectionParameters` 声明、`parsePlcUri()` 接受的名字是同一套。
 * 存量连接串里的 `serial.baud-rate` / `default-unit-identifier` 仍能读到（别名表在
 * `connectionParameters.ts`），但写回**只写规范名**。
 */
import { computed } from 'vue'
import { transportParametersOf } from '@zjarlin/plc4x-ts/shared'
import { connectionParameter, isSerialConnection, serialPort, updateConnectionParameter, updateSerialPort } from '../connection/connectionParameters.ts'
import type { ConnectionParameter } from '../connection/connectionParameters.ts'
import { stationRangeFor } from './stationRange.ts'

const props = defineProps<{ protocolCode: string }>()
const model = defineModel<string>({ required: true })
const serial = computed(() => isSerialConnection(model.value))
/**
 * 串口三项的**取值域全部来自库**（`transportParametersOf("serial")`），
 * 这里只留显示文案。
 *
 * 取值集合一旦在页面再抄一份，库加减一档页面就不会跟，而「界面里没有的取值」
 * 等价于「现场配不出来」。早先这张表写死 `none/even/odd` 并注明「mark/space
 * 驱动不支持」—— 判断是对的，但那条判据属于库声明，不属于页面。
 */
const serialSpecs = new Map(transportParametersOf('serial').map((spec) => [spec.name, spec]))
const parityLabels: Record<string, string> = { none: '无校验 (N)', even: '偶校验 (E)', odd: '奇校验 (O)' }
const parity = (serialSpecs.get('parity')?.values ?? []).map((value) => ({
  value,
  label: parityLabels[value] ?? value
}))
/**
 * 站号区间来自库（`modbusStationRange`）：串行帧 0..247。
 *
 * 早先这里写死 `1..247`，两个方向都错：`0` 是广播地址，现场用它做「只写不读」的
 * 批量下发；而 `248..255` 是保留段，写进去只会等超时。上界由帧格式决定，
 * 协议名 → 帧格式的对照表只在 `plc4x-ts` 里有一份。
 */
const station = computed(() => stationRangeFor(props.protocolCode))
/**
 * 波特率的界面区间。
 *
 * 库里的 `baud-rate` 只声明了 `min: 1`（不做设备能力假设），但 1 波特没有设备会用，
 * 允许它等于让笔误（少打两个零）在保存后变成「连不上」。这里收成 50..4000000
 * 是**界面**的收窄，不是协议约束：`parsePlcUri()` 仍按 `min: 1` 放行，
 * 存量连接里写 38（某些老仪表的非标波特）也不会被后端拒掉。
 */
const baudRate = { min: 50, max: 4000000 }
/**
 * 数据位：取值域来自库，**按帧格式收窄**。
 *
 * 库声明 `5/6/7/8` 四档（串口层都能打开），但 Modbus 的字符结构是
 * 「1 起始 + 7 或 8 数据 + 校验 + 停止」：RTU 帧按 8 位定长，ASCII 帧允许 7 位。
 * 5/6 位在任何一种 Modbus 帧上都没有意义 —— 界面不列，库里仍然接受
 * （存量连接里写了也不会被拒）。
 */
const dataBits = computed(() => {
  const declared = (serialSpecs.get('data-bits')?.values ?? []).map(Number).filter((value) => value >= 7)
  return props.protocolCode === 'modbus-ascii' ? declared : declared.filter((value) => value === 8)
})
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
