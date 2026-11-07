<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import { CONNECTION_METHODS, planConnection, validatePlan } from './cross-network.mjs'

const { t } = useI18n()

const provider = ref({ id: 'provider', fixedIp: true, behindNat: false, isolated: false })
const consumer = ref({ id: 'consumer', fixedIp: false, behindNat: true, isolated: false })
const relay = ref({ id: 'gateway' })
const rendezvous = ref({ id: 'rendezvous' })
const withRelay = ref(true)
const withRendezvous = ref(true)

const options = computed(() => ({
  relay: withRelay.value ? relay.value : undefined,
  rendezvous: withRendezvous.value ? rendezvous.value : undefined
}))

const plan = computed(() => {
  try {
    const value = planConnection(provider.value, consumer.value, options.value)
    validatePlan(value)
    return { plan: value, error: '' }
  } catch (cause) {
    return { plan: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const methodLabel = computed(() => {
  const method = plan.value.plan?.method
  if (method === CONNECTION_METHODS.DIRECT) return t('scada.crossDirect')
  if (method === CONNECTION_METHODS.REVERSE) return t('scada.crossReverse')
  if (method === CONNECTION_METHODS.PASSTHROUGH) return t('scada.crossPassthrough')
  return '—'
})

const roles = computed(() => {
  const value = plan.value.plan
  if (!value) return []
  const dialers = new Set(value.dialer)
  const rows: { id: string; role: string }[] = []
  if (value.listener) rows.push({ id: value.listener, role: 'LISTEN' })
  for (const id of value.dialer) rows.push({ id, role: 'DIAL' })
  if (value.relay && !dialers.has(value.relay) && value.listener !== value.relay) {
    rows.push({ id: value.relay, role: 'RELAY' })
  }
  return rows
})
</script>

<template>
  <div class="cross-network">
    <div class="panel">
      <div class="panel-head">{{ t('scada.crossEndpoints') }}</div>
      <el-table :data="[provider, consumer, relay, rendezvous]" size="small">
        <el-table-column prop="id" :label="t('scada.crossEndpoint')" width="140">
          <template #default="{ row }"><el-input v-model="row.id" size="small" /></template>
        </el-table-column>
        <el-table-column :label="t('scada.crossFixedIp')" width="100">
          <template #default="{ row }"><el-switch v-model="row.fixedIp" size="small" /></template>
        </el-table-column>
        <el-table-column :label="t('scada.crossBehindNat')" width="110">
          <template #default="{ row }"><el-switch v-model="row.behindNat" size="small" /></template>
        </el-table-column>
        <el-table-column :label="t('scada.crossIsolated')" width="100">
          <template #default="{ row }"><el-switch v-model="row.isolated" size="small" /></template>
        </el-table-column>
      </el-table>
      <div class="row">
        <el-checkbox v-model="withRelay">{{ t('scada.crossHasRelay') }}</el-checkbox>
        <el-checkbox v-model="withRendezvous">{{ t('scada.crossHasRendezvous') }}</el-checkbox>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.crossPlan') }}</div>
      <el-alert v-if="plan.error" :title="plan.error" type="error" :closable="false" show-icon />
      <template v-else-if="plan.plan">
        <div class="row">
          <el-tag size="small" type="primary">{{ methodLabel }}</el-tag>
          <span class="hint">{{ plan.plan.reason }}</span>
        </div>
        <el-descriptions :column="1" border size="small">
          <el-descriptions-item :label="t('scada.crossChannel')">{{ plan.plan.channel }}</el-descriptions-item>
          <el-descriptions-item :label="t('scada.crossListener')">{{ plan.plan.listener ?? t('scada.crossNone') }}</el-descriptions-item>
          <el-descriptions-item :label="t('scada.crossDialer')">{{ plan.plan.dialer.join('、') }}</el-descriptions-item>
          <el-descriptions-item :label="t('scada.crossRelay')">{{ plan.plan.relay ?? t('scada.crossNone') }}</el-descriptions-item>
        </el-descriptions>
        <div class="subhead">{{ t('scada.crossRoles') }}</div>
        <div class="roles">
          <el-tag v-for="item in roles" :key="item.id + item.role" :type="item.role === 'LISTEN' ? 'success' : item.role === 'DIAL' ? 'warning' : 'info'" size="small">
            {{ item.id }} · {{ item.role }}
          </el-tag>
        </div>
      </template>
    </div>
  </div>
</template>

<style scoped>
.cross-network {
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
.row {
  display: flex;
  align-items: center;
  gap: 12px;
  margin-top: 8px;
  flex-wrap: wrap;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.subhead {
  margin: 12px 0 6px;
  font-weight: 500;
}
.roles {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}
</style>
