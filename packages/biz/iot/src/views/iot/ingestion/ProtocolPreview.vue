<template>
  <el-collapse>
    <el-collapse-item :title="t('iotIngestion.preview')" name="preview">
      <el-form label-position="top" class="preview-form">
        <el-form-item :label="t('iotIngestion.channel')"
          ><el-input v-model="channel"
        /></el-form-item>
        <el-form-item :label="t('iotIngestion.encoding')"
          ><el-segmented v-model="encoding" :options="['TEXT', 'HEX', 'BASE64']"
        /></el-form-item>
        <el-form-item :label="t('iotIngestion.payload')" class="wide"
          ><el-input v-model="payload" type="textarea" :rows="4"
        /></el-form-item>
        <el-button :loading="busy" @click="preview('decode')">{{
          t('iotIngestion.decode')
        }}</el-button>
        <el-divider class="wide" />
        <el-form-item :label="t('iotIngestion.identifier')"
          ><el-input v-model="identifier"
        /></el-form-item>
        <el-form-item :label="t('iotIngestion.parameters')"
          ><el-input v-model="parameters" type="textarea" :rows="3"
        /></el-form-item>
        <el-button :loading="busy" @click="preview('encode')">{{
          t('iotIngestion.encode')
        }}</el-button>
        <el-alert v-if="error" :title="error" type="error" :closable="false" class="wide" />
        <pre
          v-else-if="result"
          class="wide preview-result"
          :aria-label="t('iotIngestion.result')"
          >{{ result }}</pre
        >
      </el-form>
    </el-collapse-item>
  </el-collapse>
</template>
<script setup lang="ts">
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import request from '@/config/axios'
import type { ConnectionDraft } from './types'
import { parseJsonObject } from './schema'
const props = defineProps<{
  connection: ConnectionDraft
  record?: Record<string, unknown>
}>()
const { t } = useI18n()
const channel = ref(''),
  payload = ref(''),
  encoding = ref('TEXT'),
  identifier = ref(''),
  parameters = ref('{}')
const busy = ref(false),
  error = ref(''),
  result = ref('')
let sequence = 0
watch(
  () => JSON.stringify(props.connection),
  () => {
    sequence++
    result.value = ''
    error.value = ''
  }
)
async function preview(mode: 'decode' | 'encode') {
  const current = ++sequence
  busy.value = true
  error.value = ''
  result.value = ''
  try {
    const key = props.record?.gatewayDeviceKey || props.record?.deviceKey
    const data = {
      capabilityKey: props.connection.capabilityKey || null,
      config: props.connection.configuration,
      attributes: key ? { gatewayDeviceKey: String(key) } : {},
      ...(mode === 'decode'
        ? {
            channel: channel.value,
            payload: payload.value,
            payloadEncoding: encoding.value
          }
        : {
            thingIdentifier: identifier.value,
            parameters: parseJsonObject(parameters.value, t('iotIngestion.parameters'))
          })
    }
    const response = await request.post<unknown>({
      url: `/iot/ingestion/${mode}-preview`,
      data
    })
    if (current === sequence) result.value = JSON.stringify(response, null, 2)
  } catch (cause) {
    if (current === sequence) error.value = cause instanceof Error ? cause.message : String(cause)
  } finally {
    busy.value = false
  }
}
</script>
<style scoped>
.preview-form {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(min(240px, 100%), 1fr));
  gap: 8px 20px;
}
.wide {
  grid-column: 1 / -1;
}
.preview-form > .el-button {
  justify-self: start;
  margin: 0;
}
.preview-result {
  white-space: pre-wrap;
  overflow-wrap: anywhere;
  max-height: 320px;
  overflow: auto;
}
</style>
