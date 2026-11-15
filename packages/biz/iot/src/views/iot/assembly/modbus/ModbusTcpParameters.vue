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
          :min="0"
          :max="255"
          :precision="0"
          :aria-label="t('iotAssembly.unitId')"
          @update:model-value="setUnit($event)"
        />
      </el-form-item>
    </el-col>
  </el-row>
  <el-alert
    v-if="!validTcpEndpoint(model)"
    :title="t('iotAssembly.invalidEndpoint')"
    type="error"
    :closable="false"
  />
</template>
<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  connectionOption,
  tcpEndpoint,
  updateTcpEndpoint,
  updateConnectionOption,
  validTcpEndpoint
} from '../connection/connectionParameters'
const props = defineProps<{ driverId: string }>()
const model = defineModel<string>({ required: true })
const { t } = useI18n()
const endpoint = computed(() => tcpEndpoint(model.value))
const unitKey = computed(() =>
  props.driverId === 'modbus-strict' ? 'unit-id' : 'default-unit-identifier'
)
const unitId = computed(() => Number(connectionOption(model.value, unitKey.value) ?? 1))
function setEndpoint(host: string, port: number) {
  model.value = updateTcpEndpoint(model.value, host, port)
}
function setUnit(value: number | undefined) {
  model.value = updateConnectionOption(model.value, unitKey.value, value)
}
</script>
<style scoped>
.el-input-number {
  width: 100%;
}
</style>
