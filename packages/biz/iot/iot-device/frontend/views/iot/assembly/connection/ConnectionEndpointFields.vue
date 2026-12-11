<template>
  <el-form-item v-if="transports.length > 1" :label="t('iotSetup.transport')">
    <el-select
      :model-value="transport"
      :aria-label="t('iotSetup.transport')"
      @update:model-value="model = changeTransport(model, $event)"
    >
      <el-option v-for="item in transports" :key="item" :value="item" :label="item.toUpperCase()" />
    </el-select>
  </el-form-item>
  <el-row v-if="networkable && endpoint && variant === 'endpoint'" :gutter="16">
    <el-col :xs="24" :sm="16"
      ><el-form-item :label="t('iotAssembly.host')"
        ><el-input
          :model-value="endpoint.host"
          :aria-label="t('iotAssembly.host')"
          @update:model-value="
            model = setNetworkEndpoint(model, $event, endpoint?.port)
          " /></el-form-item
    ></el-col>
    <el-col :xs="24" :sm="8"
      ><el-form-item :label="t('iotAssembly.port')"
        ><el-input-number
          :model-value="endpoint.port"
          :min="1"
          :max="65535"
          :precision="0"
          :aria-label="t('iotAssembly.port')"
          @update:model-value="
            model = setNetworkEndpoint(model, endpoint?.host || '', $event)
          " /></el-form-item
    ></el-col>
  </el-row>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DriverDescriptor } from '../shared/types'
import { changeTransport, networkEndpoint, setNetworkEndpoint } from './connectionEndpoint.ts'
import { connectionTransport } from './connectionParameters.ts'
const props = withDefaults(
  defineProps<{ driver?: DriverDescriptor; variant?: 'transport' | 'endpoint' }>(),
  { variant: 'endpoint' }
)
const model = defineModel<string>({ required: true })
const { t } = useI18n()
const endpoint = computed(() => networkEndpoint(model.value))
/**
 * 这条连接有网络目标吗 —— **由驱动的传输能力决定，不由地址字符串决定**。
 *
 * `modbus-rtu://COM3` 与 `modbus-tcp://COM3` 在字符串上一模一样，只有驱动知道
 * 前者是串口设备名。按地址判会让 `modbus-rtu://COM3` 同时出现「主机/端口」与
 * 「串口」两组输入框，改一个另一个立刻被后端的另一种拆法否掉。
 */
const networkable = computed(() => {
  const transports = props.driver?.transports?.filter((item) => item !== 'test') ?? []
  // 驱动没声明传输（Kotlin 遗留协议）时按地址形状放行，退化成上一版的判断。
  if (transports.length === 0) return true
  return transports.some((item) => item !== 'serial')
})
/**
 * 传输下拉只在**地址里真的写了传输段**时才出现。
 *
 * 规范式 URI（`siemens-s7-200smart://h:102`）的传输由驱动决定，地址里没有那一截：
 * 下拉摆在那儿而选了不变，用户会以为控件坏了。真要换传输，在那个形态下就是换驱动
 * （目录里 `omron-fins-tcp` / `omron-fins-udp` 是两条驱动，不是一条驱动的两个选项）。
 */
const transports = computed(() => {
  if (connectionTransport(model.value) === undefined) return []
  return props.driver?.transports?.filter((item) => item !== 'test') || []
})
const transport = computed(() => connectionTransport(model.value) || props.driver?.defaultTransport)
</script>
<style scoped>
.el-input-number,
.el-select {
  width: 100%;
}
</style>
