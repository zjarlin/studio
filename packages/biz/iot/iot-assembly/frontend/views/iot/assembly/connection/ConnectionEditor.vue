<template>
    <el-form label-position="top" class="connection-editor">
        <el-row :gutter="16">
            <el-col :xs="24" :sm="12"><el-form-item :label="t('iotAssembly.connectionName')"><el-input
                        v-model="model.name" /></el-form-item></el-col>
            <el-col :xs="24" :sm="12"><el-form-item :label="t('iotAssembly.protocol')">
                    <el-input v-if="protocolMode === 'fixed'" :model-value="driver?.name || model.protocolCode"
                        readonly />
                    <el-select v-else :model-value="model.driverId" :aria-label="t('iotAssembly.protocol')"
                        @update:model-value="selectDriver">
                        <el-option v-for="item in drivers" :key="item.driverId" :value="item.driverId"
                            :label="item.name" />
                    </el-select> </el-form-item></el-col>
        </el-row>
        <ConnectionEndpointFields v-model="model.connectionString" :driver="driver"
            :variant="tcp ? 'transport' : 'endpoint'" />
        <ModbusTcpParameters v-if="tcp" v-model="model.connectionString" :driver-id="model.driverId"
            :protocol-code="model.protocolCode" />
        <ModbusConnectionParameters v-if="['modbus-rtu', 'modbus-ascii'].includes(model.protocolCode)"
            v-model="model.connectionString" :protocol-code="model.protocolCode" />
        <el-row :gutter="16">
            <el-col :xs="24" :sm="8"><el-form-item :label="t('iotAssembly.pollInterval')"><el-input-number
                        v-model="model.intervalMillis" :min="1000" :max="86400000"
                        :step="1000" /></el-form-item></el-col>
            <el-col :xs="24" :sm="8"><el-form-item :label="t('iotAssembly.timeout')"><el-input-number
                        v-model="model.timeoutMillis" :min="500" :max="60000" :step="500" /></el-form-item></el-col>
            <el-col :xs="24" :sm="8"><el-form-item :label="t('iotAssembly.collect')"><el-switch
                        v-model="model.enabled" /></el-form-item></el-col>
        </el-row>
        <ConnectionOptions v-model="model.connectionString" :driver="driver" :protocol-code="model.protocolCode"
            :exclude="tcp ? ['unit-id', 'default-unit-identifier'] : []" />
        <details>
            <summary>{{ t('iotAssembly.advancedConnection') }}</summary>
            <el-form-item :label="t('iotAssembly.connectionAddress')">
                <el-input v-model="model.connectionString" :aria-label="t('iotAssembly.connectionAddress')"
                    :placeholder="driver?.connectionExample" />
            </el-form-item>
            <SshTunnelPanel v-model="model.connectionString" />
        </details>
        <el-button v-if="variant === 'existing'" type="danger" plain @click="emit('remove')">{{
            t('iotAssembly.removeConnection')
            }}</el-button>
    </el-form>
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import ModbusConnectionParameters from '../modbus/ModbusConnectionParameters.vue'
import ModbusTcpParameters from '../modbus/ModbusTcpParameters.vue'
import type { ConnectionConfiguration, DriverDescriptor } from '../shared/types.ts'
import ConnectionEndpointFields from './ConnectionEndpointFields.vue'
import ConnectionOptions from './ConnectionOptions.vue'
import { connectionOption, updateConnectionOption } from './connectionParameters.ts'
import { networkEndpoint, setNetworkEndpoint } from './connectionEndpoint.ts'
import SshTunnelPanel from './SshTunnelPanel.vue'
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
/**
 * 是否显示「主机 / 端口 / 从站地址」这张 Modbus TCP 专用表单。
 *
 * 判据刻意保留「协议码白名单 + 地址里有网络端点」两条：这张表单里除了主机与端口，
 * 还有 Modbus 专属的 `unit-id`，别的 TCP 协议（S7 / MC / FINS）不该看到它 ——
 * 它们的站号/机架在通用连接参数里（由驱动声明生成）。
 *
 * 规范式地址（`modbus-tcp://10.0.0.5:502`）现在也能拆出端点，所以新库示例一进来
 * 这张表单就出现，用户不用去「高级」里手写。
 */
const tcp = computed(
    () =>
        ['modbus-tcp', 'modbus-strict'].includes(model.value.protocolCode) &&
        !!networkEndpoint(model.value.connectionString)
)
function selectDriver(id: string) {
    if (id === model.value.driverId) return
    const next = props.drivers.find((item) => item.driverId === id)
    if (!next) return
    const oldEndpoint = tcp.value ? networkEndpoint(model.value.connectionString) : undefined
    // 两条 Modbus 驱动的站号参数在库里都叫 `unit-id`（别的写法是别名）。切驱动时按
    // 规范名读写：`connectionOption()` 会同时认 `default-unit-identifier` 这类旧键，
    // 所以从老连接切过来也能把站号带走。
    const oldUnit = connectionOption(model.value.connectionString, 'unit-id')
    // 回避字节数是现场实测值，来回切驱动时不能丢。
    const avoidBytes = connectionOption(model.value.connectionString, 'avoid-byte-counts')
    let address = next.connectionExample || ''
    if (oldEndpoint && ['modbus-tcp', 'modbus-strict'].includes(next.code)) {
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
</script>
<style scoped>
.connection-editor {
    padding: 12px 0;
}

.el-select,
.el-input-number {
    width: 100%;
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
