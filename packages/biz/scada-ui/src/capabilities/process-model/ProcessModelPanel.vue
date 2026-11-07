<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from '../../host/i18n'
import { PROCESS_KINDS, PROCESS_STATES, createProcessModel } from './process-model.mjs'

const { t } = useI18n()

const model = createProcessModel({ maxRestarts: 3 })
const rows = ref(model.status())
const log = ref<string[]>([])

for (const [kind, threads] of [
  [PROCESS_KINDS.IDE, 1],
  [PROCESS_KINDS.DATABASE, 4],
  [PROCESS_KINDS.COLLECTION, 2],
  [PROCESS_KINDS.CLIENT, 2],
  [PROCESS_KINDS.NETWORK, 2],
  [PROCESS_KINDS.EXTERNAL, 2]
]) {
  model.start(kind, threads)
}

function refresh() {
  rows.value = model.status()
}

function fault(kind: string) {
  const result = model.processFault(kind)
  log.value.unshift(`${t('scada.processFaultLog')} ${kind}，${result.isolated ? t('scada.processIsolated') : t('scada.processNotIsolated')}；${t('scada.processAvailable')} ${model.available().join('、')}`)
  refresh()
}

function threadFault(kind: string) {
  const process = rows.value.find((item) => item.kind === kind)
  const target = process?.threads.find((thread) => !thread.failed)
  if (!target) return
  const result = model.threadFault(kind, target.id)
  log.value.unshift(`${t('scada.processThreadFault')} ${target.id} → ${result.process.state}`)
  refresh()
}

function supervise(kind: string) {
  const result = model.supervise(kind)
  log.value.unshift(result.restarted ? `${t('scada.processRestarted')} ${kind} (#${result.process.restarts})` : `${t('scada.processGiveUp')} ${kind}：${result.reason}`)
  refresh()
}

function dispatch(kind: string) {
  const result = model.dispatch(kind, 'task')
  log.value.unshift(result.accepted ? `${t('scada.processDispatch')} ${kind} → ${result.threadId}` : `${t('scada.processDispatchRejected')} ${kind}：${result.reason}`)
  refresh()
}

function stop(kind: string) {
  model.stop(kind)
  log.value.unshift(`${t('scada.processStopped')} ${kind}`)
  refresh()
}

const available = computed(() => model.available())

function stateType(state: string) {
  if (state === PROCESS_STATES.RUNNING) return 'success'
  if (state === PROCESS_STATES.DEGRADED) return 'warning'
  if (state === PROCESS_STATES.CRASHED) return 'danger'
  return 'info'
}
</script>

<template>
  <div class="process-model">
    <div class="panel">
      <div class="panel-head">{{ t('scada.processTopology') }}</div>
      <div class="row">
        <span class="hint">{{ t('scada.processAvailable') }}：{{ available.length }}/6</span>
        <el-tag v-for="kind in available" :key="kind" size="small" type="success">{{ kind }}</el-tag>
      </div>
      <el-table :data="rows" size="small">
        <el-table-column prop="kind" :label="t('scada.processKind')" width="110" />
        <el-table-column prop="addressSpace" :label="t('scada.processAddressSpace')" width="130" />
        <el-table-column :label="t('scada.processState')" width="110">
          <template #default="{ row }"><el-tag size="small" :type="stateType(row.state)">{{ row.state }}</el-tag></template>
        </el-table-column>
        <el-table-column :label="t('scada.processThreads')" width="150">
          <template #default="{ row }">
            <span v-for="thread in row.threads" :key="thread.id" class="thread" :class="{ failed: thread.failed, busy: thread.busy }" />
            <span class="hint">{{ row.threads.length }}</span>
          </template>
        </el-table-column>
        <el-table-column prop="restarts" :label="t('scada.processRestarts')" width="80" />
        <el-table-column :label="t('scada.processActions')" width="330">
          <template #default="{ row }">
            <el-button size="small" text @click="dispatch(row.kind)">{{ t('scada.processDispatchBtn') }}</el-button>
            <el-button size="small" text @click="threadFault(row.kind)">{{ t('scada.processThreadFaultBtn') }}</el-button>
            <el-button size="small" text type="warning" @click="fault(row.kind)">{{ t('scada.processFaultBtn') }}</el-button>
            <el-button size="small" text type="success" @click="supervise(row.kind)">{{ t('scada.processSuperviseBtn') }}</el-button>
            <el-button size="small" text @click="stop(row.kind)">{{ t('scada.processStopBtn') }}</el-button>
          </template>
        </el-table-column>
      </el-table>
    </div>

    <div class="panel">
      <div class="panel-head">{{ t('scada.processEvents') }}</div>
      <div class="list mono">
        <div v-for="(item, index) in log" :key="index">{{ item }}</div>
      </div>
      <div class="subhead">{{ t('scada.processEventStream') }}</div>
      <div class="list mono">
        <div v-for="(event, index) in model.events()" :key="'e' + index">[{{ event.type }}] {{ event.kind }}</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.process-model {
  display: grid;
  grid-template-columns: 1.4fr 1fr;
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
  flex-wrap: wrap;
  margin-bottom: 8px;
}
.subhead {
  margin: 12px 0 6px;
  font-weight: 500;
}
.thread {
  display: inline-block;
  width: 10px;
  height: 10px;
  border-radius: 50%;
  background: var(--el-color-success);
  margin-right: 3px;
}
.thread.busy {
  background: var(--el-color-primary);
}
.thread.failed {
  background: var(--el-color-danger);
}
.list {
  max-height: 200px;
  overflow: auto;
  font-size: 12px;
}
.hint {
  color: var(--el-text-color-secondary);
  font-size: 12px;
}
.mono {
  font-family: monospace;
}
</style>
