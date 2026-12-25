<template>
  <UiFormItem v-if="transports.length > 1" :label="t('iotSetup.transport')">
    <UiSelect
      :model-value="transport"
      :aria-label="t('iotSetup.transport')"
      @update:model-value="model = changeTransport(model, $event)"
    >
      <UiOption v-for="item in transports" :key="item" :value="item" :label="item.toUpperCase()" />
    </UiSelect>
  </UiFormItem>
  <UiRow v-if="networkable && !serial && endpoint && variant === 'endpoint'" :gutter="16">
    <UiCol :xs="24" :sm="16"
      ><UiFormItem :label="t('iotAssembly.host')"
        ><UiInput
          :model-value="endpoint.host"
          :aria-label="t('iotAssembly.host')"
          @update:model-value="
            model = setNetworkEndpoint(model, $event, endpoint?.port)
          " /></UiFormItem
    ></UiCol>
    <UiCol :xs="24" :sm="8"
      ><UiFormItem :label="t('iotAssembly.port')"
        ><UiInputNumber
          :model-value="endpoint.port"
          :min="1"
          :max="65535"
          :precision="0"
          :aria-label="t('iotAssembly.port')"
          @update:model-value="
            model = setNetworkEndpoint(model, endpoint?.host || '', $event)
          " /></UiFormItem
    ></UiCol>
  </UiRow>
  <!-- 串口设备名。没有专属面板的串口协议（DL/T 645、CJ/T 188）走到这里：
      除了 `modbus`/`s7` 那几族写了面板的协议，其余协议的端点格只有本组件这一处。
      少了它，草稿是 `dlt645://`，页面上没有任何一个能填设备名的框，
      而保存校验只会说「请填 IP / 主机名和端口」—— 那条串口连接根本不需要 IP。 -->
  <UiRow v-if="serialField" :gutter="16">
    <UiCol :xs="24" :sm="16"
      ><UiFormItem :label="t('iotAssembly.serialPort')"
        ><UiInput
          :model-value="serialName"
          placeholder="/dev/ttyUSB0 / COM3"
          :aria-label="t('iotAssembly.serialPort')"
          @update:model-value="model = updateSerialPort(model, $event)" /></UiFormItem
    ></UiCol>
  </UiRow>
</template>
<script setup lang="ts">
import { UiFormItem, UiSelect, UiOption, UiRow, UiCol, UiInput, UiInputNumber } from '@zjarlin/ui-overlay'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DriverDescriptor } from '../shared/types'
import { changeTransport, networkEndpoint, setNetworkEndpoint } from './connectionEndpoint.ts'
import {
  connectionTransport,
  isSerialConnection,
  serialPort,
  updateSerialPort
} from './connectionParameters.ts'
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
const serial = computed(() => isSerialConnection(model.value))
const serialName = computed(() => serialPort(model.value))
/**
 * 要不要画「串口设备」这一格。
 *
 * 判据是驱动的传输声明 + 地址形状，不是协议名：`dlt645` / `cjt188` / `modbus-rtu`
 * 都是纯串口驱动（`transports: ['serial']`），而 `-over-tcp` 变体是另一条驱动。
 * 纯串口驱动即使草稿还是 `dlt645://`（`isSerialConnection` 认不出两斜杠的空地址）
 * 也必须画出来，否则用户没有任何地方填设备名，永远过不了保存校验。
 */
const serialField = computed(() => {
  const declared = props.driver?.transports?.filter((item) => item !== 'test') ?? []
  if (declared.length === 0) return false
  return declared.includes('serial') && (!networkable.value || serial.value)
})
</script>
<style scoped>
.el-input-number,
.el-select {
  width: 100%;
}
</style>
