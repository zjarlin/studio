<template>
  <el-row :gutter="16">
    <el-col :xs="24" :sm="12">
      <el-form-item :label="t('iotAssembly.host')">
        <el-input
          :model-value="endpoint?.host"
          :aria-label="t('iotAssembly.host')"
          @update:model-value="setEndpoint($event, endpoint?.port ?? 502)"
        />
      </el-form-item>
    </el-col>
    <el-col :xs="12" :sm="6">
      <el-form-item :label="t('iotAssembly.port')">
        <el-input-number
          :model-value="endpoint?.port"
          :min="1"
          :max="65535"
          :precision="0"
          :aria-label="t('iotAssembly.port')"
          @update:model-value="setEndpoint(endpoint?.host ?? '', $event ?? 502)"
        />
      </el-form-item>
    </el-col>
    <el-col :xs="12" :sm="6">
      <el-form-item :label="t('iotAssembly.unitId')">
        <el-input-number
          :model-value="unitId"
          :min="station.min"
          :max="station.max"
          :precision="0"
          :aria-label="t('iotAssembly.unitId')"
          @update:model-value="setUnit($event)"
        />
      </el-form-item>
    </el-col>
  </el-row>
  <el-alert
    v-if="!validNetworkEndpoint(model)"
    :title="t('iotAssembly.invalidEndpoint')"
    type="error"
    :closable="false"
  />
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { connectionOption, updateConnectionOption } from '../connection/connectionParameters.ts'
import { networkEndpoint, setNetworkEndpoint, validNetworkEndpoint } from '../connection/connectionEndpoint.ts'
import { stationRangeFor } from './stationRange.ts'
// `driverId` 仍保留在 props 里：调用方按驱动筛表单，改起来会牵动 `ConnectionEditor`。
// 站号键名已经统一，不再需要按驱动分支。
const props = defineProps<{ driverId: string; protocolCode: string }>()
const model = defineModel<string>({ required: true })
const { t } = useI18n()
const endpoint = computed(() => networkEndpoint(model.value))
// 库里 Modbus 驱动的站号参数规范名就是 `unit-id`（别名 `default-unit-identifier` 等）。
// 写回只用规范名：两条 Modbus 驱动（`modbus-tcp` / `modbus-strict`）共用一个键，
// 否则同一张表里会同时出现 `unit-id=1` 与 `default-unit-identifier=1`。
const UNIT_KEY = 'unit-id'
const unitId = computed(() => Number(connectionOption(model.value, UNIT_KEY) ?? 1))
/**
 * 站号区间与连接表单、点位编辑器**同一个来源**（库的 `modbusStationRange`）。
 *
 * 这张表单只服务 MBAP 帧（`modbus-tcp`），区间是 0..255；写死在这里的话，
 * 库里把区间改窄/放宽时页面不会跟，而 `modbus-rtu` 那条路径又用另一份区间。
 * 传 `protocolCode` 而不是只看 `driverId`：目录里 `modbus-strict` 也走这张表单，
 * 它是 Kotlin 遗留的严格帧驱动，协议名与库里的 `modbus-tcp` 不同。
 */
const station = computed(() => stationRangeFor(props.protocolCode || props.driverId))
function setEndpoint(host: string, port: number) {
  model.value = setNetworkEndpoint(model.value, host, port)
}
function setUnit(value: number | undefined) {
  model.value = updateConnectionOption(model.value, UNIT_KEY, value)
}
</script>
<style scoped>
.el-input-number {
  width: 100%;
}
</style>
