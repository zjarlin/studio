<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import { NODE_ROLES, REPLICATION_STREAMS, createHotStandby } from './hot-standby.mjs'

const { t } = useI18n()

const standby = createHotStandby({ nodeId: 'standby-1', role: NODE_ROLES.STANDBY, heartbeatTimeout: 1000 })
const primaryClock = ref(0)
const tick = ref(0)
const lastHeartbeat = ref<number | null>(null)
const elected = ref(false)
const plan = ref<ReturnType<typeof standby.catchUpPlan> | null>(null)
const lag = ref<number[]>(REPLICATION_STREAMS.map(() => 0))
const synced = ref(true)
const error = ref('')

// 故障复现：主库最后一次心跳停在某时刻，此后心跳超时。
function beat() {
  tick.value += 1
  primaryClock.value += 250
  standby.heartbeat(NODE_ROLES.PRIMARY, primaryClock.value)
  lastHeartbeat.value = primaryClock.value
  refresh()
}

// 主库宕机：心跳停止，时间推进到超时之后。
function crash() {
  primaryClock.value += 1500
  refresh()
}

function takeover() {
  error.value = ''
  const result = standby.takeover(primaryClock.value)
  elected.value = result.elected
  refresh()
  plan.value = standby.catchUpPlan(primaryClock.value + 1000)
}

// 复制一条数据到某流（热备通告并应用），模拟实时同步。
function replicate(stream: string) {
  error.value = ''
  try {
    if (standby.role() === NODE_ROLES.PRIMARY) return
    standby.notice(stream, tick.value + 1)
    standby.apply(stream, tick.value + 1)
    refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function recover() {
  error.value = ''
  try {
    standby.completeCatchUp()
    standby.heartbeat(NODE_ROLES.PRIMARY, primaryClock.value)
    refresh()
  } catch (cause) {
    error.value = cause instanceof Error ? cause.message : String(cause)
  }
}

function refresh() {
  const status = standby.status()
  lag.value = status.lag
  synced.value = standby.inSync()
}

const status = computed(() => standby.status())
</script>

<template>
  <div class="hot-standby">
    <div class="panel">
      <div class="panel-head">{{ t('scada.standbyCluster') }}</div>
      <div class="row">
        <el-tag size="small" type="primary">{{ t('scada.standbyPrimary') }} · {{ t('scada.standbyClock') }}={{ primaryClock }}</el-tag>
        <el-tag size="small" :type="elected ? 'danger' : 'info'">{{ t('scada.standbyRole') }}：{{ status.role }}</el-tag>
        <el-tag size="small" :type="synced ? 'success' : 'warning'">{{ synced ? t('scada.standbyInSync') : t('scada.standbyLagging') }}</el-tag>
      </div>
      <div class="row">
        <el-button size="small" @click="beat">{{ t('scada.standbyBeat') }}</el-button>
        <el-button size="small" type="warning" @click="crash">{{ t('scada.standbyCrash') }}</el-button>
        <el-button size="small" type="danger" @click="takeover">{{ t('scada.standbyTakeover') }}</el-button>
        <el-button size="small" @click="recover">{{ t('scada.standbyRecover') }}</el-button>
      </div>
      <div class="stat">
        <span>{{ t('scada.standbyLastBeat') }}：{{ lastHeartbeat ?? '—' }}</span>
        <span>{{ t('scada.standbyDisconnected') }}：{{ status.disconnectedSince ?? '—' }}</span>
      </div>
      <el-alert v-if="error" :title="error" type="error" :closable="false" show-icon />
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.standbyStreams') }}</div>
      <el-table :data="status.streams" size="small">
        <el-table-column prop="stream" :label="t('scada.standbyStream')" />
        <el-table-column prop="committed" :label="t('scada.standbyCommitted')" width="110" />
        <el-table-column prop="applied" :label="t('scada.standbyApplied')" width="100" />
        <el-table-column :label="t('scada.standbyLag')" width="90">
          <template #default="{ $index }">{{ lag[$index] }}</template>
        </el-table-column>
        <el-table-column :label="t('scada.standbyReplicate')" width="110">
          <template #default="{ row }">
            <el-button size="small" text :disabled="status.role === 'PRIMARY'" @click="replicate(row.stream)">{{ t('scada.standbySync') }}</el-button>
          </template>
        </el-table-column>
      </el-table>

      <div v-if="plan" class="subhead">{{ t('scada.standbyCatchUp') }} · {{ t('scada.standbyWindow') }}{{ plan.window }}ms</div>
      <div v-if="plan" class="mono">
        <div v-for="item in plan.streams" :key="item.stream">{{ item.stream }}：{{ t('scada.standbyMissing') }} {{ item.missing }}</div>
        <div v-if="plan.streams.length === 0">{{ t('scada.standbyNoGap') }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.hot-standby {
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
  gap: 8px;
  margin-bottom: 8px;
  flex-wrap: wrap;
}
.stat {
  display: flex;
  gap: 14px;
  flex-wrap: wrap;
  color: var(--el-text-color-secondary);
}
.subhead {
  margin: 10px 0 6px;
  font-weight: 500;
}
.mono {
  font-family: monospace;
  font-size: 12px;
}
</style>
