<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  IOT_BROKERS,
  SOCKET_ROLES,
  buildJson,
  buildXml,
  decodeXmlValue,
  parseJson,
  parseXml,
  validateEndpoint
} from './iot-message.mjs'

const { t } = useI18n()

const protocol = ref('MQTT')
const role = ref('PUBLISH')
const host = ref('broker.local')
const port = ref<number | undefined>(1883)
const tls = ref(false)
const topic = ref('iot/P101')

const endpoint = computed(() => {
  try {
    return { value: validateEndpoint({ protocol: protocol.value, role: role.value, host: host.value, port: port.value, tls: tls.value, topic: topic.value }), error: '' }
  } catch (cause) {
    return { value: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const payloadText = ref('{"deviceKey":"P101","temp":"25.3","level":"80"}')

const reports = computed(() => {
  try {
    const value = parseJson(payloadText.value) as Record<string, unknown>
    const json = buildJson(value)
    const xml = buildXml('telemetry', value)
    const back = decodeXmlValue(parseXml(xml))
    return { json, xml, back: JSON.stringify(back, null, 1), error: '' }
  } catch (cause) {
    return { json: '', xml: '', back: '', error: cause instanceof Error ? cause.message : String(cause) }
  }
})

function pickProtocol(code: string) {
  protocol.value = code
  port.value = undefined
  if (['MQTT', 'RABBITMQ', 'ACTIVEMQ', 'KAFKA'].includes(code)) {
    role.value = code === 'KAFKA' ? 'PRODUCE' : 'PUBLISH'
    topic.value = code === 'MQTT' ? 'iot/P101' : ''
  } else {
    role.value = code.endsWith('SERVER') ? 'server' : 'client'
    topic.value = ''
  }
}
</script>

<template>
  <div class="iot-message">
    <div class="panel">
      <div class="panel-head">{{ t('scada.iotProtocols') }}</div>
      <div class="catalog">
        <div v-for="item in IOT_BROKERS" :key="item.code" class="chip" @click="pickProtocol(item.code)">
          <b>{{ item.label }}</b>
          <span class="hint">{{ t('scada.iotDefaultPort') }} {{ item.defaultPort }} / TLS {{ item.tlsPort }}</span>
        </div>
        <div v-for="item in SOCKET_ROLES" :key="item.code" class="chip" @click="pickProtocol(item.code)">
          <b>{{ item.code }}</b>
          <span class="hint">{{ item.transport }} · {{ item.role }}</span>
        </div>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.iotEndpoint') }}</div>
      <div class="field"><span>{{ t('scada.iotProtocol') }}</span><el-input v-model="protocol" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.iotRole') }}</span><el-input v-model="role" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.iotHost') }}</span><el-input v-model="host" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.iotPort') }}</span><el-input-number v-model="port" :min="0" :max="65535" size="small" :placeholder="t('scada.iotDefault')" /></div>
      <div class="field"><span>{{ t('scada.iotTls') }}</span><el-switch v-model="tls" size="small" /></div>
      <div class="field"><span>{{ t('scada.iotTopic') }}</span><el-input v-model="topic" size="small" class="mono" /></div>
      <el-alert v-if="endpoint.error" :title="endpoint.error" type="error" :closable="false" show-icon />
      <el-descriptions v-else :column="1" border size="small">
        <el-descriptions-item :label="t('scada.iotNormalized')">
          {{ endpoint.value?.protocol }} · {{ endpoint.value?.role }} · {{ endpoint.value?.host }}:{{ endpoint.value?.port }} · TLS {{ endpoint.value?.tls ? 'on' : 'off' }}
          <span v-if="endpoint.value?.transport"> · {{ endpoint.value?.transport }}</span>
        </el-descriptions-item>
      </el-descriptions>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.iotMessage') }}</div>
      <el-input v-model="payloadText" type="textarea" :rows="4" class="mono" spellcheck="false" />
      <el-alert v-if="reports.error" :title="reports.error" type="error" :closable="false" show-icon />
      <template v-else>
        <div class="subhead">{{ t('scada.iotJson') }}</div>
        <div class="mono box">{{ reports.json }}</div>
        <div class="subhead">{{ t('scada.iotXml') }}</div>
        <div class="mono box">{{ reports.xml }}</div>
        <div class="subhead">{{ t('scada.iotXmlBack') }}</div>
        <pre class="mono box">{{ reports.back }}</pre>
      </template>
    </div>
  </div>
</template>

<style scoped>
.iot-message {
  display: grid;
  grid-template-columns: 1fr 1fr 1.2fr;
  gap: 16px;
}
.panel {
  border: 1px solid var(--el-border-color);
  border-radius: 8px;
  padding: 12px;
}
.panel-head {
  font-weight: 600;
  margin-bottom: 8px;
}
.catalog {
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.chip {
  border: 1px solid var(--el-border-color);
  border-radius: 6px;
  padding: 6px 8px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
}
.chip:hover {
  border-color: var(--el-color-primary);
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 72px;
  color: var(--el-text-color-secondary);
}
.subhead {
  margin: 10px 0 4px;
  font-weight: 500;
}
.box {
  background: var(--el-fill-color-light);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
  word-break: break-all;
  white-space: pre-wrap;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.mono {
  font-family: monospace;
}
</style>
