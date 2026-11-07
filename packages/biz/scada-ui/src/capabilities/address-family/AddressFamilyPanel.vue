<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  ADDRESS_FAMILIES,
  dualStackPlan,
  familyOf,
  formatHostPort,
  isLoopback,
  normalizeAddress,
  parseHostPort,
  scopeOf
} from './address-family.mjs'

const { t } = useI18n()

const input = ref('::ffff:192.168.0.1')
const port = ref(8883)
const v6Only = ref(false)

const analysis = computed(() => {
  try {
    return {
      family: familyOf(input.value),
      normalized: normalizeAddress(input.value),
      scope: scopeOf(input.value),
      loopback: isLoopback(input.value),
      hostPort: formatHostPort(input.value, port.value),
      error: ''
    }
  } catch (cause) {
    return { family: '', normalized: '', scope: '', loopback: false, hostPort: '', error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const plan = computed(() => {
  try {
    return { plan: dualStackPlan({ port: port.value, v6Only: v6Only.value }), error: '' }
  } catch (cause) {
    return { plan: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const roundTrip = ref('')
const parsedRoundTrip = computed(() => {
  try {
    const parsed = parseHostPort(roundTrip.value)
    return `${parsed.host} : ${parsed.port}`
  } catch (cause) {
    return cause instanceof Error ? cause.message : String(cause)
  }
})

const samples = ['192.168.0.1', '127.0.0.1', '10.0.0.1', '2001:db8::1', '::1', 'fe80::1', 'fc00::1', '::ffff:192.168.0.1']
</script>

<template>
  <div class="address-family">
    <div class="panel">
      <div class="panel-head">{{ t('scada.addressAnalyze') }}</div>
      <el-input v-model="input" size="small" spellcheck="false" class="mono" />
      <div class="samples">
        <el-tag v-for="item in samples" :key="item" size="small" class="sample" @click="input = item">{{ item }}</el-tag>
      </div>
      <el-alert v-if="analysis.error" :title="analysis.error" type="error" :closable="false" show-icon />
      <el-descriptions v-else :column="1" border size="small">
        <el-descriptions-item :label="t('scada.addressFamily')">
          <el-tag size="small" :type="analysis.family === ADDRESS_FAMILIES.IPV4 ? 'info' : ADDRESS_FAMILIES.IPV6 ? 'primary' : 'warning'">{{ analysis.family }}</el-tag>
        </el-descriptions-item>
        <el-descriptions-item :label="t('scada.addressNormalized')"><span class="mono">{{ analysis.normalized }}</span></el-descriptions-item>
        <el-descriptions-item :label="t('scada.addressScope')">{{ analysis.scope }}</el-descriptions-item>
        <el-descriptions-item :label="t('scada.addressLoopback')">{{ analysis.loopback ? t('scada.addressYes') : t('scada.addressNo') }}</el-descriptions-item>
        <el-descriptions-item :label="t('scada.addressHostPort')"><span class="mono">{{ analysis.hostPort }}</span></el-descriptions-item>
      </el-descriptions>
      <div class="subhead">{{ t('scada.addressRoundTrip') }}</div>
      <el-input v-model="roundTrip" size="small" :placeholder="t('scada.addressRoundTripHint')" class="mono" />
      <div class="mono">{{ parsedRoundTrip }}</div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.addressDualStack') }}</div>
      <div class="field"><span>{{ t('scada.addressPort') }}</span><el-input-number v-model="port" :min="0" :max="65535" size="small" /></div>
      <div class="field"><span>{{ t('scada.addressV6Only') }}</span><el-switch v-model="v6Only" size="small" /></div>
      <el-alert v-if="plan.error" :title="plan.error" type="error" :closable="false" show-icon />
      <el-table v-else :data="plan.plan?.listeners ?? []" size="small">
        <el-table-column prop="host" :label="t('scada.addressListenHost')" />
        <el-table-column prop="family" :label="t('scada.addressFamily')" width="110" />
        <el-table-column :label="t('scada.addressAccepts')">
          <template #default="{ row }">{{ row.accepts.join('、') }}</template>
        </el-table-column>
      </el-table>
      <p class="hint">{{ t('scada.addressDualStackHint') }}</p>
    </div>
  </div>
</template>

<style scoped>
.address-family {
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
.samples {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin: 8px 0;
}
.sample {
  cursor: pointer;
}
.subhead {
  margin: 12px 0 6px;
  font-weight: 500;
}
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.field > span {
  min-width: 84px;
  color: var(--el-text-color-secondary);
}
.mono {
  font-family: monospace;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
  margin-top: 8px;
}
</style>
