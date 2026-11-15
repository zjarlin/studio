<template>
  <el-form label-position="top" class="connection-editor">
    <el-row :gutter="16">
      <el-col :xs="24" :sm="12"
        ><el-form-item :label="t('iotAssembly.connectionName')"
          ><el-input v-model="model.name" /></el-form-item
      ></el-col>
      <el-col :xs="24" :sm="12"
        ><el-form-item :label="t('iotAssembly.protocol')">
          <el-input
            v-if="protocolMode === 'fixed'"
            :model-value="driver?.name || model.protocolCode"
            readonly
          />
          <el-select
            v-else
            :model-value="model.driverId"
            :aria-label="t('iotAssembly.protocol')"
            @update:model-value="selectDriver"
          >
            <el-option
              v-for="item in drivers"
              :key="item.driverId"
              :value="item.driverId"
              :label="item.name"
            />
          </el-select> </el-form-item
      ></el-col>
    </el-row>
    <ConnectionEndpointFields
      v-model="model.connectionString"
      :driver="driver"
      :variant="tcp ? 'transport' : 'endpoint'"
    />
    <ModbusTcpParameters v-if="tcp" v-model="model.connectionString" :driver-id="model.driverId" />
    <ModbusConnectionParameters
      v-if="['modbus-rtu', 'modbus-ascii'].includes(model.protocolCode)"
      v-model="model.connectionString"
      :protocol-code="model.protocolCode"
    />
    <el-row :gutter="16">
      <el-col :xs="24" :sm="8"
        ><el-form-item :label="t('iotAssembly.pollInterval')"
          ><el-input-number
            v-model="model.intervalMillis"
            :min="1000"
            :max="86400000"
            :step="1000" /></el-form-item
      ></el-col>
      <el-col :xs="24" :sm="8"
        ><el-form-item :label="t('iotAssembly.timeout')"
          ><el-input-number
            v-model="model.timeoutMillis"
            :min="500"
            :max="60000"
            :step="500" /></el-form-item
      ></el-col>
      <el-col :xs="24" :sm="8"
        ><el-form-item :label="t('iotAssembly.collect')"
          ><el-switch v-model="model.enabled" /></el-form-item
      ></el-col>
    </el-row>
    <ConnectionOptions
      v-model="model.connectionString"
      :driver="driver"
      :protocol-code="model.protocolCode"
      :exclude="tcp ? ['unit-id', 'default-unit-identifier'] : []"
    />
    <details>
      <summary>{{ t('iotAssembly.advancedConnection') }}</summary>
      <el-form-item :label="t('iotAssembly.connectionAddress')">
        <el-input
          v-model="model.connectionString"
          :aria-label="t('iotAssembly.connectionAddress')"
          :placeholder="driver?.connectionExample"
        />
      </el-form-item>
      <el-form-item v-if="model.driverId === 'modbus-strict'" :label="t('iotAssembly.avoidBytes')">
        <el-input
          :model-value="connectionOption(model.connectionString, 'avoid-byte-counts') || ''"
          :aria-label="t('iotAssembly.avoidBytes')"
          @update:model-value="
            model.connectionString = updateConnectionOption(
              model.connectionString,
              'avoid-byte-counts',
              $event
            )
          "
        />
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
import type { ConnectionConfiguration, DriverDescriptor } from '../shared/types'
import {
  connectionOption,
  tcpEndpoint,
  updateTcpEndpoint,
  updateConnectionOption
} from './connectionParameters'
import ModbusTcpParameters from '../modbus/ModbusTcpParameters.vue'
import ModbusConnectionParameters from '../modbus/ModbusConnectionParameters.vue'
import ConnectionOptions from './ConnectionOptions.vue'
import SshTunnelPanel from './SshTunnelPanel.vue'
import ConnectionEndpointFields from './ConnectionEndpointFields.vue'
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
const tcp = computed(
  () =>
    ['modbus-tcp', 'modbus-strict'].includes(model.value.protocolCode) &&
    !!tcpEndpoint(model.value.connectionString)
)
function selectDriver(id: string) {
  if (id === model.value.driverId) return
  const next = props.drivers.find((item) => item.driverId === id)
  if (!next) return
  const oldEndpoint = tcp.value ? tcpEndpoint(model.value.connectionString) : undefined
  const oldUnit = connectionOption(
    model.value.connectionString,
    model.value.driverId === 'modbus-strict' ? 'unit-id' : 'default-unit-identifier'
  )
  let address = next.connectionExample || ''
  if (oldEndpoint && ['modbus-tcp', 'modbus-strict'].includes(next.code)) {
    address = updateTcpEndpoint(address, oldEndpoint.host, oldEndpoint.port)
    address = updateConnectionOption(
      address,
      next.driverId === 'modbus-strict' ? 'unit-id' : 'default-unit-identifier',
      oldUnit || 1
    )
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
