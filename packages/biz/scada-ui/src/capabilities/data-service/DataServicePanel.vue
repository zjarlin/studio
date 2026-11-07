<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  DATA_SERVICES,
  SERVICE_CLASSES,
  authorizeService,
  buildRestEndpoint,
  capabilitySummary,
  describeService,
  highSpeedServices,
  selectService,
  standardServices
} from './data-service.mjs'

const { t } = useI18n()

const summary = capabilitySummary()
const standard = standardServices()
const highSpeed = highSpeedServices()

// 场景选择
const requirement = ref({ standard: false, speed: false, confidential: false })
const selection = computed(() => selectService(requirement.value))

// REST 端点构建
const resource = ref('history')
const paramsText = ref('device=9&from=t0&to=t1')
const endpoint = computed(() => {
  try {
    const params = Object.fromEntries(
      paramsText.value
        .split('&')
        .map((pair) => pair.split('='))
        .filter((pair) => pair.length === 2 && pair[0])
    )
    return { value: buildRestEndpoint(resource.value, { params }), error: '' }
  } catch (cause) {
    return { value: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
})

// 鉴权
const serviceCode = ref('REST_API')
const token = ref('secret-token-123')
const allowList = ref('')
const authResult = computed(() => {
  try {
    const allowedTokens = allowList.value ? allowList.value.split(',').map((item) => item.trim()).filter(Boolean) : undefined
    return authorizeService(serviceCode.value, { token: token.value || undefined, allowedTokens })
  } catch (cause) {
    return { allowed: false, reason: cause instanceof Error ? cause.message : String(cause) }
  }
})

const service = computed(() => describeService(serviceCode.value))
</script>

<template>
  <div class="data-service">
    <div class="panel">
      <div class="panel-head">{{ t('scada.serviceCatalog') }}</div>
      <div class="subhead">{{ t('scada.serviceStandard') }}</div>
      <el-table :data="standard" size="small">
        <el-table-column prop="label" :label="t('scada.serviceName')" width="110" />
        <el-table-column prop="protocol" :label="t('scada.serviceProtocol')" width="100" />
        <el-table-column :label="t('scada.serviceAdapted')" width="90">
          <template #default="{ row }">{{ row.adapted ? t('scada.serviceNeedAdapt') : t('scada.serviceNoAdapt') }}</template>
        </el-table-column>
      </el-table>
      <div class="subhead">{{ t('scada.serviceHighSpeed') }}</div>
      <el-table :data="highSpeed" size="small">
        <el-table-column prop="label" :label="t('scada.serviceName')" width="110" />
        <el-table-column prop="protocol" :label="t('scada.serviceProtocol')" width="100" />
        <el-table-column :label="t('scada.serviceProprietary')" width="100">
          <template #default="{ row }">{{ row.proprietary ? t('scada.addressYes') : t('scada.addressNo') }}</template>
        </el-table-column>
      </el-table>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.serviceSelect') }}</div>
      <div class="field"><span>{{ t('scada.serviceStandardNeed') }}</span><el-switch v-model="requirement.standard" size="small" /></div>
      <div class="field"><span>{{ t('scada.serviceSpeedNeed') }}</span><el-switch v-model="requirement.speed" size="small" /></div>
      <div class="field"><span>{{ t('scada.serviceConfidential') }}</span><el-switch v-model="requirement.confidential" size="small" /></div>
      <el-alert :title="`${selection.service} · ${selection.reason}`" type="success" :closable="false" show-icon />

      <div class="subhead">{{ t('scada.serviceRest') }}</div>
      <div class="field"><span>{{ t('scada.serviceResource') }}</span><el-input v-model="resource" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.serviceParams') }}</span><el-input v-model="paramsText" size="small" class="mono" /></div>
      <el-alert v-if="endpoint.error" :title="endpoint.error" type="error" :closable="false" show-icon />
      <div v-else class="mono box">{{ endpoint.value?.url }}</div>

      <div class="subhead">{{ t('scada.serviceAuth') }}</div>
      <div class="field"><span>{{ t('scada.serviceName') }}</span>
        <el-select v-model="serviceCode" size="small"><el-option v-for="item in DATA_SERVICES" :key="item.code" :value="item.code" :label="item.label" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.serviceToken') }}</span><el-input v-model="token" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.serviceAllowList') }}</span><el-input v-model="allowList" size="small" class="mono" :placeholder="t('scada.serviceAllowHint')" /></div>
      <el-alert
        :title="authResult.allowed ? t('scada.serviceAllowed') : `${t('scada.serviceDenied')}：${authResult.reason}`"
        :type="authResult.allowed ? 'success' : 'warning'"
        :closable="false"
        show-icon
      />
      <div class="hint">{{ t('scada.serviceClass') }}：{{ summary[serviceCode]?.serviceClass === SERVICE_CLASSES.STANDARD ? t('scada.serviceStandard') : t('scada.serviceHighSpeed') }} · {{ t('scada.serviceNeedToken') }}={{ service?.requiresToken ? t('scada.addressYes') : t('scada.addressNo') }}</div>
    </div>
  </div>
</template>

<style scoped>
.data-service {
  display: grid;
  grid-template-columns: 1fr 1fr;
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
.subhead {
  margin: 10px 0 6px;
  font-weight: 500;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 96px;
  color: var(--el-text-color-secondary);
}
.box {
  background: var(--el-fill-color-light);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
  word-break: break-all;
  margin-top: 8px;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-top: 8px;
}
.mono {
  font-family: monospace;
}
</style>
