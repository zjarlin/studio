<template>
    <UiForm label-position="top" class="connection-editor">
        <UiRow :gutter="16">
            <UiCol :xs="24" :sm="12"><UiFormItem :label="t('iotAssembly.connectionName')"><UiInput
                        v-model="model.name" /></UiFormItem></UiCol>
            <UiCol :xs="24" :sm="12"><UiFormItem :label="t('iotAssembly.protocol')">
                    <UiInput v-if="protocolMode === 'fixed'" :model-value="driver?.name || model.protocolCode"
                        readonly />
                    <!-- 可换协议时与组件向导共用同一个控件：族 → 系列两级级联。
                         同一份「选哪条协议」的目录在两处各写一张平铺下拉，迟早出现
                         「向导按族分好了、连接页还是一长串」的分叉。 -->
                    <ProtocolSelect v-else :model-value="model.driverId" :drivers="drivers" :show-details="false"
                        @update:model-value="selectDriver" />
                </UiFormItem></UiCol>
        </UiRow>
        <!-- 一种协议一块表单：Modbus 看主机/端口/从站（串口连接换成设备名 + 串口参数），
             S7 看机架/槽位/PDU，三菱看帧头四项，FINS 看节点号。
             字段与取值域全部来自驱动契约（见 ProtocolParameterPanel），页面只决定摆哪儿。 -->
        <ProtocolParameterPanel v-if="panel" v-model="model.connectionString" :driver="driver" :panel="panel"
            :transport="transport" />
        <ConnectionEndpointFields v-else v-model="model.connectionString" :driver="driver"
            :variant="'endpoint'" />
        <!-- 采集节拍：与上面那些协议参数同一套格子（`auto-fill`，见
             `ProtocolParameterPanel.vue`），而不是另起一套 `el-row/el-col` 栅格 ——
             两套栅格叠在一起时列宽对不上，看过去像三张不同表单拼的。
             这几个是「怎么采」，不是「怎么连」，所以单独一块、放在连接参数之后。 -->
        <div class="timing-grid">
            <UiFormItem :label="t('iotAssembly.pollInterval')"><UiInputNumber v-model="model.intervalMillis"
                    :min="1000" :max="86400000" :step="1000" :controls="false" /></UiFormItem>
            <UiFormItem :label="t('iotAssembly.timeout')"><UiInputNumber v-model="model.timeoutMillis" :min="500"
                    :max="60000" :step="500" :controls="false" /></UiFormItem>
            <UiFormItem :label="t('iotAssembly.collect')"><UiSwitch v-model="model.enabled" /></UiFormItem>
        </div>
        <ConnectionOptions v-model="model.connectionString" :driver="driver" :exclude="handledByPanel" />
        <details>
            <summary>{{ t('iotAssembly.advancedConnection') }}</summary>
            <!-- URI 是**计算结果**：上面每个控件写回同一份 `connectionString`，这里只把它
                 显示给懂协议的人核对（复制拿去 plc4x 命令行、贴进工单）。
                 让人手改这串等于允许绕过所有字段校验，而字段与串不一致时后端的见地
                 只体现在「保存后采不到数」—— 所以这里只读。 -->
            <UiFormItem :label="t('iotAssembly.connectionUri')">
                <UiInput :model-value="model.connectionString" readonly :aria-label="t('iotAssembly.connectionUri')"
                    :placeholder="driver?.connectionExample" />
                <div class="uri-hint">{{ t('iotAssembly.connectionUriHint') }}
                    <UiButton link type="primary" @click="copyUri">{{ t('iotAssembly.copyUri') }}</UiButton>
                </div>
            </UiFormItem>
            <SshTunnelPanel v-model="model.connectionString" />
        </details>
        <UiButton v-if="variant === 'existing'" type="danger" plain @click="emit('remove')">{{
            t('iotAssembly.removeConnection')
            }}</UiButton>
    </UiForm>
</template>
<script setup lang="ts">
import { UiForm, UiRow, UiCol, UiFormItem, UiInput, UiInputNumber, UiSwitch, UiButton } from '@zjarlin/ui-overlay'
import { useMessage } from '@zjarlin/ui-ports/host/message'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ConnectionConfiguration, DriverDescriptor } from '../shared/types.ts'
import ConnectionEndpointFields from './ConnectionEndpointFields.vue'
import ConnectionOptions from './ConnectionOptions.vue'
import ProtocolParameterPanel from './ProtocolParameterPanel.vue'
import {
    connectionOption,
    connectionTransport,
    isSerialConnection,
    updateConnectionOption
} from './connectionParameters.ts'
import { networkEndpoint, setNetworkEndpoint } from './connectionEndpoint.ts'
import { laidOutNames, panelOf, serialLinkOptions } from './protocolPanels.ts'
import SshTunnelPanel from './SshTunnelPanel.vue'
import ProtocolSelect from '../authoring/ProtocolSelect.vue'
const props = withDefaults(
    defineProps<{
        drivers: DriverDescriptor[]
        variant?: 'setup' | 'existing'
        protocolMode?: 'fixed' | 'selectable'
    }>(),
    {
        variant: 'existing',
        protocolMode: 'selectable'
    }
)
const model = defineModel<ConnectionConfiguration>({ required: true })
const emit = defineEmits<{ remove: [] }>()
const { t } = useI18n()
const driver = computed(() => props.drivers.find((item) => item.driverId === model.value.driverId))
const transport = computed(
    () => connectionTransport(model.value.connectionString) || driver.value?.defaultTransport
)
/**
 * 这条协议有没有自己的表单。
 *
 * 判据是 `panelOf(protocolCode)`：它归一协议名（库那一份）再查摆放表。
 * 没有摆放的协议（MQTT / OPC UA / Kotlin 遗留）回落到通用端点 + 参数表，
 * 不会因为「没为它写面板」而少一个能配的字段。
 */
const panel = computed(() => panelOf(model.value.protocolCode || driver.value?.code))
/**
 * 已经由专属表单编辑的参数名：通用表要去掉它们，否则同一个参数出现两个控件、
 * 改一处另一处不生效（以最后一次改动为准，这最难查）。
 *
 * 两个来源都从**面板本身**推导（摆了哪些格子、有没有串口链路那格），
 * 不在这里另列协议名：早先有一份 `['modbus-rtu', 'modbus-ascii']` 的清单，
 * 漏一个变体（`modbus-strict`、新加的协议）就会出现两个「从站地址」框。
 */
const handledByPanel = computed(() => {
  if (panel.value === undefined) return []
  const names = [...laidOutNames(panel.value)]
  // 串口链路那格渲染的是传输参数（波特率 / 数据位 / 停止位 / 校验位），
  // 它们不在 `laidOutNames` 里 —— 那是「协议参数」的名字清单。
  if (panel.value.rows.some((row) => row.fields.some((field) => field.kind === 'serial'))) {
    if (isSerialConnection(model.value.connectionString)) {
      for (const option of serialLinkOptions(driver.value?.options ?? [])) names.push(option.name)
    }
  }
  return names
})
function selectDriver(id: string) {
    if (id === model.value.driverId) return
    const next = props.drivers.find((item) => item.driverId === id)
    if (!next) return
    const oldEndpoint = networkEndpoint(model.value.connectionString)
    // 两条 Modbus 驱动的站号参数在库里都叫 `unit-id`（别的写法是别名）。切驱动时按
    // 规范名读写：`connectionOption()` 会同时认 `default-unit-identifier` 这类旧键，
    // 所以从老连接切过来也能把站号带走。
    const oldUnit = connectionOption(model.value.connectionString, 'unit-id')
    // 回避字节数是现场实测值，来回切驱动时不能丢。
    const avoidBytes = connectionOption(model.value.connectionString, 'avoid-byte-counts')
    let address = next.connectionExample || ''
    if (oldEndpoint && next.code.startsWith('modbus-')) {
        address = setNetworkEndpoint(address, oldEndpoint.host, oldEndpoint.port ?? undefined)
        address = updateConnectionOption(address, 'unit-id', oldUnit || 1)
    }
    if (avoidBytes && next.driverId === 'modbus-strict') {
        address = updateConnectionOption(address, 'avoid-byte-counts', avoidBytes)
    }
    model.value = {
        ...model.value,
        driverId: id,
        protocolCode: next.code,
        connectionString: address
    }
}
/**
 * 复制 URI。非安全上下文（http + 非 localhost）里 `navigator.clipboard` 不存在，
 * 失败要说清楚而不是静默 —— 否则用户点了「复制」、粘贴出来还是旧内容。
 */
async function copyUri() {
    try {
        await navigator.clipboard.writeText(model.value.connectionString)
        useMessage().success(t('iotAssembly.copyUriSuccess'))
    } catch {
        useMessage().error(t('iotAssembly.copyUriFailure'))
    }
}
</script>
<style scoped>
.connection-editor {
    padding: 12px 0;
}
/**
 * 与协议面板同一套格子（`auto-fill` + 同一个最小宽度）：
 * `auto-fit` 会在只剩一两格时把它们拉满整行，「参与采集」那一格就会比
 * 上面的协议参数宽出一倍。
 */
.timing-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
    gap: 12px 20px;
    align-items: start;
    margin-bottom: 18px;
}
.el-select,
.el-input-number {
    width: 100%;
}
.uri-hint {
    display: flex;
    gap: 8px;
    align-items: center;
    font-size: 12px;
    color: var(--el-text-color-secondary);
}
summary {
    cursor: pointer;
    margin-bottom: 16px;
    color: var(--el-text-color-secondary);
}
details {
    margin-bottom: 16px;
}
</style>
