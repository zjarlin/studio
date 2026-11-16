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
  <el-row v-if="endpoint && variant === 'endpoint'" :gutter="16">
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
import { changeTransport, networkEndpoint, setNetworkEndpoint } from './connectionEndpoint'
import { connectionTransport } from './connectionParameters'
const props = withDefaults(
  defineProps<{ driver?: DriverDescriptor; variant?: 'transport' | 'endpoint' }>(),
  { variant: 'endpoint' }
)
const model = defineModel<string>({ required: true })
const { t } = useI18n()
const endpoint = computed(() => networkEndpoint(model.value))
const transports = computed(() => props.driver?.transports?.filter((item) => item !== 'test') || [])
const transport = computed(() => connectionTransport(model.value) || props.driver?.defaultTransport)
</script>
<style scoped>
.el-input-number,
.el-select {
  width: 100%;
}
</style>
