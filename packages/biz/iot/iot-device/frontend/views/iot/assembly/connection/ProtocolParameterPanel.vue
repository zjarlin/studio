<template>
    <div class="protocol-panel">
        <div v-for="row in rows" :key="row.title ?? rowKey(row)" class="panel-row">
            <!-- 摆放给的是 i18n 词条键：上报的那行文字由界面语言决定，数据层不带文案。 -->
            <div v-if="row.title" class="panel-row__title">{{ t(row.title) }}</div>
            <div class="panel-grid">
                <!-- 端点：主机 + 端口。传输能力由驱动声明决定（串口驱动不出现）。 -->
                <template v-if="row.endpoint">
                    <UiFormItem :label="t('iotAssembly.host')">
                        <UiInput :model-value="endpoint?.host" :aria-label="t('iotAssembly.host')"
                            @update:model-value="setEndpoint($event, endpoint?.port)" />
                    </UiFormItem>
                    <UiFormItem :label="t('iotAssembly.port')">
                        <!-- 端口没有「点一下加一」的用法：加减按钮只会把输入区挤到一半宽，
                             而端口是固定 502 / 102 / 6000 这类值，直接键入最快。
                             与其它数值参数（`ParameterField`）一致关掉步进器。 -->
                        <UiInputNumber :model-value="endpoint?.port" :min="1" :max="65535" :precision="0"
                            :controls="false" :aria-label="t('iotAssembly.port')"
                            @update:model-value="setEndpoint(endpoint?.host ?? '', $event)" />
                    </UiFormItem>
                </template>
                <!-- 串口链路：设备名 + 该串口的传输参数（波特率 / 数据位 / 停止位 / 校验位）。
                     它们回答的是同一个问题「这条线怎么接」，所以同在一格里；分成两个组件会让
                     「串口链路」这一行只剩一个框，旁边的框属于谁看不出来。
                     设备名的有无由 `isSerialConnection` 唯一判定，串口参数的取值域由契约给。 -->
                <template v-if="row.serial">
                    <UiFormItem :label="t('iotAssembly.serialPort')">
                        <UiInput :model-value="serialPort(model)" placeholder="/dev/ttyUSB0 / COM3"
                            :aria-label="t('iotAssembly.serialPort')"
                            @update:model-value="model = updateSerialPort(model, $event)" />
                    </UiFormItem>
                    <ParameterField v-for="option in serialOptions" :key="option.name" :option="option"
                        :driver-id="driver?.driverId" :raw="connectionOption(model, option.name) ?? undefined"
                        @change="set(option.name, $event)" />
                </template>
                <ParameterField v-for="option in row.options" :key="option.name" :option="option"
                    :driver-id="driver?.driverId" :raw="connectionOption(model, option.name) ?? undefined"
                    @change="set(option.name, $event)" />
            </div>
        </div>
    </div>
</template>
<script setup lang="ts">
import { UiFormItem, UiInput, UiInputNumber } from '@zjarlin/ui-overlay'
/**
 * 一种协议的连接表单：**该协议的上下文**（Modbus 的主机/端口/从站，
 * S7 的机架/槽位/PDU，三菱的帧头四项，FINS 的节点号），而不是一张通用参数表。
 *
 * 摆放来自 `protocolPanels.ts`，字段与取值域来自驱动契约 —— 哪一边缺了都不会
 * 造出「填了不生效」的输入框：摆过的字段若库没声明就不渲染，库声明的字段
 * 若没摆过就收在「其他协议参数」里。
 */
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import type { DriverDescriptor } from '../../../../../shared/assembly.ts'
import ParameterField from './ParameterField.vue'
import {
    connectionOption,
    isSerialConnection,
    serialPort,
    updateConnectionOption,
    updateSerialPort
} from './connectionParameters.ts'
import { networkEndpoint, setNetworkEndpoint } from './connectionEndpoint.ts'
import {
    renderPanel,
    scopedOptions,
    serialLinkOptions,
    type ProtocolPanel,
    type RenderedRow
} from './protocolPanels.ts'

const props = defineProps<{
    driver?: DriverDescriptor
    panel: ProtocolPanel
    /** 这条连接的传输（`tcp` / `udp` / `serial`），由 `connectionTransport()` 给出。 */
    transport: string | undefined
}>()
const model = defineModel<string>({ required: true })
const { t } = useI18n()
const endpoint = computed(() => networkEndpoint(model.value))
const serial = computed(() => isSerialConnection(model.value))
/**
 * 这一块要摆的参数。
 *
 * 传输过滤已经在 `scopedOptions()` 里做了（与通用表同一口径），这里不再过滤第二遍：
 * 两处各判一次，改了一处另一处就分叉 —— 症状是「驱动声明了 `transport: 'serial'`，
 * 协议面板却漏了它」，而声明本身没有任何问题。
 */
const rows = computed<readonly RenderedRow[]>(() =>
    renderPanel(props.panel, scopedOptions(props.driver?.options ?? [], 'protocol', props.transport), serial.value)
)
/**
 * 串口链路的传输参数：波特率 → 数据位 → 停止位 → 校验位。
 *
 * 顺序跟契约声明走（现场阅读顺序与库的声明顺序本来就该是同一个），页面不重排。
 * 没有串口地址时这一组不渲染 —— 在 TCP 连接上出现「波特率」等于给了个填了没用的框。
 */
const serialOptions = computed(() =>
    serial.value ? serialLinkOptions(props.driver?.options ?? []) : []
)
const rowKey = (row: RenderedRow) => row.options.map((option) => option.name).join('|')
/**
 * 换主机/端口时端口可以留空：`undefined` 表示「用驱动默认端口」（502 / 102 / 6000）。
 * 早先这里写死 `?? 502`，于是「S7 没填端口」会被悄悄填成 Modbus 的 502。
 */
function setEndpoint(host: string, port: number | undefined) {
    model.value = setNetworkEndpoint(model.value, host, port ?? undefined)
}
function set(key: string, value: string | undefined) {
    model.value = updateConnectionOption(model.value, key, value)
}
</script>
<style scoped>
.protocol-panel {
    display: grid;
    gap: 4px;
    margin-bottom: 8px;
}

.panel-row {
    display: grid;
    gap: 4px;
}

.panel-row__title {
    font-size: 12px;
    color: var(--el-text-color-secondary);
}

/**
 * `auto-fill` 而不是 `auto-fit`：两者在「格子数 ≥ 容器能放下的数」时一样，
 * 但当这一行只剩一两个格子时，`auto-fit` 会把它们拉满整行 —— 串口连接的
 * 「目标」行只有「从站地址」一项，于是那个数字框宽 1400px，看起来像整行输入框，
 * 而旁边的「串口链路」却是六个窄格子。`auto-fill` 保留空轨道，格子就还有格子样。
 */
.panel-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(min(200px, 100%), 1fr));
    gap: 12px 20px;
    align-items: start;
}

.el-input-number,
.el-select {
    width: 100%;
}
</style>
