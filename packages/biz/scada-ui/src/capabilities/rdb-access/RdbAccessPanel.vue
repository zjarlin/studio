<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import {
  COMM_TYPES,
  CONNECTIONS,
  SCRIPT_SCOPES,
  TRIGGER_KINDS,
  buildConnection,
  buildQuery,
  evaluateTrigger
} from './rdb-access.mjs'

const { t } = useI18n()

const connection = ref('POSTGRESQL')
const host = ref('localhost')
const port = ref<number | undefined>(undefined)
const database = ref('monitor')
const optionsText = ref('{}')
const sql = ref('SELECT * FROM iot_aggregate_latest WHERE identifier = ?')
const commType = ref(COMM_TYPES.SYNC)
const scope = ref(SCRIPT_SCOPES.DATABASE)

function parseOptions() {
  try {
    return JSON.parse(optionsText.value || '{}')
  } catch {
    return {}
  }
}

const description = computed(() => {
  try {
    return { value: buildConnection({ connection: connection.value, host: host.value, port: port.value, database: database.value, options: parseOptions() }), error: '' }
  } catch (cause) {
    return { value: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
})

const request = computed(() => {
  if (!description.value.value) return { value: null, error: description.value.error }
  try {
    return { value: buildQuery({ sql: sql.value, commType: commType.value, scope: scope.value }, { connection: connection.value, host: host.value, port: port.value, database: database.value, options: parseOptions() }), error: '' }
  } catch (cause) {
    return { value: null, error: cause instanceof Error ? cause.message : String(cause) }
  }
})

// 作用时机交互：演示 once/periodic/conditional/scheduled。
const triggerKind = ref(TRIGGER_KINDS.ONCE)
const intervalMillis = ref(1000)
const atMillis = ref(1000)
const condition = ref(true)
let now = 0
let state: Record<string, unknown> = {}
const triggerLog = ref<string[]>([])

function evaluate() {
  try {
    const trigger =
      triggerKind.value === TRIGGER_KINDS.PERIODIC
        ? { kind: triggerKind.value, intervalMillis: intervalMillis.value }
        : triggerKind.value === TRIGGER_KINDS.SCHEDULED
          ? { kind: triggerKind.value, atMillis: atMillis.value }
          : { kind: triggerKind.value }
    const outcome = evaluateTrigger(trigger, state, { now, conditionResult: condition.value })
    state = outcome.state
    triggerLog.value.unshift(`${t('scada.rdbAt')} ${now}ms · ${triggerKind.value} → ${outcome.fire ? t('scada.rdbFire') : t('scada.rdbHold')}`)
    now += 500
  } catch (cause) {
    triggerLog.value.unshift(`${t('scada.rdbTriggerError')}：${cause instanceof Error ? cause.message : String(cause)}`)
  }
}

function resetTrigger() {
  state = {}
  now = 0
  triggerLog.value = []
}
</script>

<template>
  <div class="rdb-access">
    <div class="panel">
      <div class="panel-head">{{ t('scada.rdbConnection') }}</div>
      <el-select v-model="connection" size="small" @change="port = undefined" class="full">
        <el-option v-for="item in CONNECTIONS" :key="item.code" :value="item.code" :label="`${item.label}${item.defaultPort ? ' · ' + item.defaultPort : ''}`" />
      </el-select>
      <div class="field"><span>{{ t('scada.rdbHost') }}</span><el-input v-model="host" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.rdbPort') }}</span><el-input-number v-model="port" :min="0" :max="65535" size="small" :placeholder="t('scada.iotDefault')" /></div>
      <div class="field"><span>{{ t('scada.rdbDatabase') }}</span><el-input v-model="database" size="small" class="mono" /></div>
      <div class="field"><span>{{ t('scada.rdbOptions') }}</span><el-input v-model="optionsText" size="small" class="mono" /></div>
      <el-alert v-if="description.error" :title="description.error" type="error" :closable="false" show-icon />
      <div v-else class="mono box">{{ description.value?.url }}</div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.rdbQuery') }}</div>
      <el-input v-model="sql" type="textarea" :rows="3" class="mono" spellcheck="false" />
      <div class="field"><span>{{ t('scada.rdbCommType') }}</span>
        <el-select v-model="commType" size="small"><el-option :value="COMM_TYPES.SYNC" :label="t('scada.rdbSync')" /><el-option :value="COMM_TYPES.ASYNC" :label="t('scada.rdbAsync')" /></el-select>
      </div>
      <div class="field"><span>{{ t('scada.rdbScope') }}</span>
        <el-select v-model="scope" size="small"><el-option v-for="value in Object.values(SCRIPT_SCOPES)" :key="value" :value="value" :label="value" /></el-select>
      </div>
      <el-alert v-if="request.error" :title="request.error" type="error" :closable="false" show-icon />
      <div v-else class="stat">
        <span>{{ request.value?.commType }}</span>
        <span>{{ request.value?.scope }}</span>
      </div>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.rdbTrigger') }}</div>
      <div class="field"><span>{{ t('scada.rdbTriggerKind') }}</span>
        <el-select v-model="triggerKind" size="small">
          <el-option :value="TRIGGER_KINDS.ONCE" :label="TRIGGER_KINDS.ONCE" />
          <el-option :value="TRIGGER_KINDS.PERIODIC" :label="TRIGGER_KINDS.PERIODIC" />
          <el-option :value="TRIGGER_KINDS.CONDITIONAL" :label="TRIGGER_KINDS.CONDITIONAL" />
          <el-option :value="TRIGGER_KINDS.SCHEDULED" :label="TRIGGER_KINDS.SCHEDULED" />
        </el-select>
      </div>
      <div v-if="triggerKind === TRIGGER_KINDS.PERIODIC" class="field"><span>{{ t('scada.rdbInterval') }}</span><el-input-number v-model="intervalMillis" :min="1" size="small" /></div>
      <div v-if="triggerKind === TRIGGER_KINDS.SCHEDULED" class="field"><span>{{ t('scada.rdbAtMillis') }}</span><el-input-number v-model="atMillis" :min="0" size="small" /></div>
      <div v-if="triggerKind === TRIGGER_KINDS.CONDITIONAL" class="field"><span>{{ t('scada.rdbCondition') }}</span><el-switch v-model="condition" size="small" /></div>
      <div class="row">
        <el-button size="small" type="primary" @click="evaluate">{{ t('scada.rdbEvaluate') }}</el-button>
        <el-button size="small" @click="resetTrigger">{{ t('scada.resumeReset') }}</el-button>
      </div>
      <div class="list mono">
        <div v-for="(item, index) in triggerLog" :key="index">{{ item }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rdb-access {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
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
.field {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 6px;
}
.field > span {
  min-width: 84px;
  color: var(--el-text-color-secondary);
}
.full {
  width: 100%;
  margin-bottom: 8px;
}
.row {
  display: flex;
  gap: 8px;
  margin: 8px 0;
}
.stat {
  display: flex;
  gap: 12px;
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.box {
  background: var(--el-fill-color-light);
  border-radius: 6px;
  padding: 6px 8px;
  font-size: 12px;
  word-break: break-all;
  margin-top: 8px;
}
.list {
  max-height: 160px;
  overflow: auto;
  font-size: 12px;
  margin-top: 8px;
}
.mono {
  font-family: monospace;
}
</style>
